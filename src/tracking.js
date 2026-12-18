// Webcam + MediaPipe Face Landmarker -> raw head pose & expression values.
import { FaceLandmarker, PoseLandmarker, HandLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { LoadPause } from './load-pause.js';
import * as THREE from 'three';
import { OneEuro, stabilityToMinCutoff, responseToBeta } from './filters.js';
import { BodyOwner } from './body-owner.js';
import { BlinkDetector } from './blink.js';
import { eyeReadings, GazeGate } from './gaze.js';
import { effectiveThreshold } from './blink.js';

const WASM = '/node_modules/@mediapipe/tasks-vision/wasm';
const LOCAL_MODEL = '/models/face_landmarker.task';
const REMOTE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const POSE_LOCAL = (q) => `/models/pose_landmarker_${q}.task`;
const POSE_REMOTE = (q) => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${q}/float16/1/pose_landmarker_${q}.task`;
const HAND_LOCAL = '/models/hand_landmarker.task';
const HAND_REMOTE = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const exists = (url) => fetch(url, { method: 'HEAD' }).then((r) => r.ok).catch(() => false);

/**
 * The tracking engine (~10 MB of WebAssembly), downloaded once per page and shared. Without this
 * every tracker (face, body, a CPU fallback, each change of body-tracker quality) fetches it
 * again, and private windows and phones often don't cache a file this big, so each fetch
 * is a full download.
 */
async function shareWasm(fileset) {
  if (typeof fileset?.wasmBinaryPath !== 'string' || fileset.wasmBinaryPath.startsWith('blob:')) return fileset;
  try {
    const res = await fetch(fileset.wasmBinaryPath);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = new Blob([await res.arrayBuffer()], { type: 'application/wasm' });
    return { ...fileset, wasmBinaryPath: URL.createObjectURL(blob) };
  } catch (e) {
    console.warn('Could not preload the tracking engine; each tracker will load it', e);
    return fileset;
  }
}

export class FaceTracker {
  constructor(video) {
    this.video = video;
    this.landmarker = null;   // main-thread fallback only
    this.pose = null;         // main-thread fallback only: body pose landmarker
    this.worker = null;       // MediaPipe runs here when available
    this.mode = 'main';       // 'worker' | 'main'
    this.stream = null;
    this.lastVideoTime = -1;
    this.raw = null;          // latest measurement
    this.landmarks = null;    // latest face landmarks (normalised image coords)
    this.lastLandmarks = null;
    this.seq = 0;             // increments for every processed video frame
    this._bodyEvery = 1;      // run the body tracker every Nth frame
    this.faceMs = 0; this.poseMs = 0; this.handsMs = 0;   // smoothed cost of each tracker, milliseconds
    this.poseQuality = null;
    this.owner = new BodyOwner();   // picks your body, by your face
    this.onlyMine = true;           // false: follow any body
    this._bodies = 1;               // how many bodies the tracker looks for now
    this.poseImage = null;    // latest pose landmarks, normalised image coords (+ visibility)
    this.poseWorld = null;    // latest pose landmarks, metres, hip-centred
    this.handsWanted = false; // a hand item is chosen, so open/closed hands matter
    this.handsOn = false;     // the hand detector is loaded and running
    this.handsImage = null;   // latest hands: [{ landmarks (21, image coords), score }], [] = none in view
    this.hands = null;        // main-thread fallback only: hand landmarker
    this._handsGen = 0;       // latest setHands call; older ones give up
    this._handTick = 0;
    this.lastSeen = 0;
    this.fps = 0;
    this.dropped = 0;         // webcam frames skipped per second because the worker was busy
    this._frames = 0; this._drops = 0; this._fpsT = performance.now();
    this._busy = false; this._pending = false; this._busySince = 0; this._result = null; this._gen = 0;
    this.loadPause = new LoadPause();   // model loads in the worker pause the watchdog
    this._strikes = 0;        // worker frames lost or failed in a row; 3 means the worker is gone
    this.onWorkerLost = null; // called after falling back to the main thread mid-stream
    this._m = new THREE.Matrix4();
    this._e = new THREE.Euler();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
  }

  get bodyEvery() { return this._bodyEvery; }
  set bodyEvery(n) {
    this._bodyEvery = Math.max(1, n | 0);
    this.worker?.postMessage({ type: 'bodyEvery', n: this._bodyEvery });
  }

  /** Look for as many bodies as the owner check wants. */
  syncBodies() {
    if (this.owner.wanted === this._bodies) return;
    this._bodies = this.owner.wanted;
    if (this.mode === 'worker') this.worker?.postMessage({ type: 'bodies', n: this._bodies });
    else this.pose?.setOptions({ numPoses: this._bodies }).catch((e) => console.warn(e));
  }

  /** Width / height of the webcam picture. */
  get aspect() { return this.video.videoWidth / this.video.videoHeight; }

  /** Is body (arm) tracking switched on? */
  get bodyOn() { return this.mode === 'worker' ? !!this.poseQuality : !!this.pose; }

  async init() {
    const face = (this._faceModel = (await exists(LOCAL_MODEL)) ? LOCAL_MODEL : REMOTE_MODEL);
    const q = new URLSearchParams(location.search);
    const noWorker = (this._noWorker = q.has('noworker'));   // test hook: force the fallback
    this.delegatePref = q.get('delegate') || this.delegatePref || 'auto';
    if (!noWorker && await this.startWorker(new URL(face, location.href).href)) return;
    await this.initMain(face);
  }

  /** Try to run MediaPipe in a worker. Resolves false (and cleans up) if it can't start. */
  startWorker(faceModel) {
    let w;
    try { w = new Worker('/src/tracker-worker.js', { type: 'module' }); }
    catch (e) { console.warn('Tracking worker unavailable, using the main thread', e); return Promise.resolve(false); }
    return new Promise((resolve) => {
      const fail = (why) => { console.warn('Tracking worker failed, using the main thread:', why); w.terminate(); resolve(false); };
      const timer = setTimeout(() => fail('timeout'), 15000);
      w.onerror = (e) => { clearTimeout(timer); fail(e.message || 'error'); };
      w.onmessage = ({ data }) => {
        if (data.type === 'ready') {
          clearTimeout(timer);
          this.worker = w; this.mode = 'worker'; this._answered = false; this._firstSentAt = 0; this.delegate = data.delegate;
          w.onerror = (e) => { console.error('Tracking worker error', e); this.workerStrike(); };
          w.onmessage = ({ data: m }) => this.onWorker(m);
          resolve(true);
        } else if (data.type === 'error') { clearTimeout(timer); fail(data.message); }
      };
      w.postMessage({ type: 'init', wasm: new URL(WASM, location.href).href, faceModel, poseModel: null, bodyEvery: this._bodyEvery, delegate: this.delegatePref });
    });
  }

  async initMain(model) {
    const fileset = (this.fileset = await shareWasm(await FilesetResolver.forVisionTasks(WASM)));
    const opts = (path, delegate) => ({
      baseOptions: { modelAssetPath: path, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.4,   // a bit lower than default: keeps tracking at wider angles
      minTrackingConfidence: 0.4,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
    try {
      if (this.delegatePref === 'CPU') throw new Error('CPU chosen');
      this.landmarker = await FaceLandmarker.createFromOptions(fileset, opts(model, 'GPU'));
      this.delegate = 'GPU';
    } catch (e) {
      console.warn('GPU delegate failed, using CPU', e);
      this.landmarker = await FaceLandmarker.createFromOptions(fileset, opts(model, 'CPU'));
      this.delegate = 'CPU';
    }
    this.mode = 'main';
  }

  /** Turn body/arm tracking on (quality: 'lite' | 'full') or off (null). */
  async setPose(quality) {
    // Mid-switch: just note the wish; the switch applies the latest one when the new models are up.
    if (this.mode === 'switching') { this._wantPose = quality; return; }
    if (quality === this.poseQuality) return;
    this.poseQuality = quality;
    this.poseImage = this.poseWorld = null;
    this.owner.reset();
    this.syncBodies();
    const model = !quality ? null : (await exists(POSE_LOCAL(quality))) ? POSE_LOCAL(quality) : POSE_REMOTE(quality);
    if (this.mode === 'worker') {
      this.loadPause.begin('pose', performance.now());   // ended by 'poseReady'
      this.worker.postMessage({ type: 'pose', model: model && new URL(model, location.href).href });
      return;
    }
    this.pose?.close();
    this.pose = null;
    if (!quality) return;
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: model, delegate },
      runningMode: 'VIDEO',
      numPoses: this._bodies,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    let pose;
    try { if (this.delegatePref === 'CPU') throw new Error('CPU chosen'); pose = await PoseLandmarker.createFromOptions(this.fileset, opts('GPU')); }
    catch (e) { console.warn('Pose GPU delegate failed, using CPU', e); pose = await PoseLandmarker.createFromOptions(this.fileset, opts('CPU')); }
    if (this.poseQuality === quality) this.pose = pose; else pose.close();   // switched again while loading
  }

  /** Turn the hand detector on or off (it only runs while a hand item is chosen). */
  async setHands(on) {
    on = !!on;
    if (this.mode === 'switching') { this._wantHands = on; return; }   // applied when the switch ends
    if (on === this.handsWanted) return;
    this.handsWanted = on;
    this.handsImage = null;
    // Calls can overlap (on, then off while 'on' still looks for the model): only the latest counts.
    const gen = ++this._handsGen;
    const model = !on ? null : (await exists(HAND_LOCAL)) ? HAND_LOCAL : HAND_REMOTE;
    if (gen !== this._handsGen) return;
    if (this.mode === 'worker') {
      // Loading a model stalls the worker for a few seconds: don't count that as a dead worker.
      this.loadPause.begin('hands', performance.now());   // ended by 'handsReady'
      this.worker.postMessage({ type: 'hands', model: model && new URL(model, location.href).href });
      return;   // handsOn follows the worker's 'handsReady'
    }
    this.hands?.close();
    this.hands = null;
    this.handsOn = false;
    if (!on || this.mode !== 'main') return;
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', numHands: 2,
      minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    });
    let h;
    try {
      try { if (this.delegatePref === 'CPU') throw new Error('CPU chosen'); h = await HandLandmarker.createFromOptions(this.fileset, opts('GPU')); }
      catch (e) { console.warn('Hand GPU delegate failed, using CPU', e); h = await HandLandmarker.createFromOptions(this.fileset, opts('CPU')); }
    } catch (e) {
      console.warn('Hand tracking failed to load; the hand item stays off', e);   // optional: never stops face tracking
      return;
    }
    if (gen === this._handsGen && this.handsWanted && this.mode === 'main') { this.hands?.close(); this.hands = h; this.handsOn = true; } else h.close();
  }

  /** opts: { fps: 30 | 60, res: '480p' | '720p' } */
  async start(deviceId, opts = {}) {
    this.stop();
    const [w, h] = opts.res === '720p' ? [1280, 720] : [640, 480];
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { deviceId: deviceId ? { exact: deviceId } : undefined, width: { ideal: w }, height: { ideal: h }, frameRate: { ideal: opts.fps || 30 } },
      audio: false,
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    // Windows (or another app) can switch the camera off under us, e.g. when a fullscreen
    // game takes over. Report it so the app can reconnect. (Our own stop() doesn't fire this.)
    const stream = this.stream;
    stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (this.stream === stream) this.onEnded?.(); });
    // Browsers may pause a video nobody can see; the tracker still needs its frames.
    this.video.onpause = () => { if (this.stream === stream) this.video.play().catch(() => {}); };
    // A live video's currentTime keeps advancing between frames, so it can't tell us
    // when a *new* webcam frame arrived. requestVideoFrameCallback can.
    this.newFrame = false;
    if ('requestVideoFrameCallback' in this.video) {
      const onFrame = () => {
        if (this.stream !== stream) return;           // camera restarted/stopped
        this.newFrame = true;
        this._camFrames++;
        this.video.requestVideoFrameCallback(onFrame);
      };
      this.video.requestVideoFrameCallback(onFrame);
    }
    this._frames = 0; this._drops = 0; this._camFrames = 0; this._fpsT = performance.now();
  }

  stop() {
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    this.video.srcObject = null;
    this.raw = null;
    this.landmarks = this.lastLandmarks = null;
    this.poseImage = this.poseWorld = null;
    this.owner.reset();
    this.syncBodies();
    this.handsImage = null;
    this._gen++;               // results still in flight belong to the old stream
    this._busy = false; this._pending = false; this._result = null;
    this._firstSentAt = 0;     // the 15 s "never answered" limit restarts with the next camera
  }

  get running() { return !!this.stream; }

  /** What the webcam actually delivers (it may ignore what we asked for). */
  get cameraInfo() {
    const s = this.stream?.getVideoTracks()[0]?.getSettings();
    return s ? { fps: s.frameRate, width: s.width, height: s.height } : null;
  }

  static async cameras() {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput');
  }

  /** True when the webcam has delivered a frame we haven't looked at yet. */
  takeNewFrame() {
    const v = this.video;
    if ('requestVideoFrameCallback' in v && !document.hidden) {   // frame callbacks pause while hidden
      if (!this.newFrame) return false;
      this.newFrame = false;
      return true;
    }
    if (v.currentTime === this.lastVideoTime) return false;
    this.lastVideoTime = v.currentTime;
    return true;
  }

  /**
   * Call every animation frame (or tick). Returns true when a new measurement arrived.
   * Worker mode: hands new webcam frames to the worker (one in flight at most, extra
   * frames are dropped so latency never builds up) and applies the latest result.
   */
  poll() {
    const v = this.video;
    if (this.mode === 'worker') {
      if (!this.worker || !this.stream) return false;
      const now = performance.now();
      // Watchdog: a frame lost in the worker (camera unplugged mid-frame, GPU hiccup) must not stall tracking.
      // The first frames are slow while the GPU compiles shaders: only count lost frames once the
      // worker has answered, but give up if it never answers at all within 15 s.
      const loading = this.loadPause.active(now);
      if (!this._answered && this._firstSentAt && !loading && now - this._firstSentAt > 15000) { this._strikes = 2; this.workerStrike(); return false; }
      if (this._busy && now - this._busySince > 1000) { this._busy = false; this._drops++; if (this._answered && !loading) this.workerStrike(); if (this.mode !== 'worker') return false; }
      if (v.readyState >= 2 && this.takeNewFrame()) {
        // Busy: remember that a newer frame is waiting (it's sent as soon as the worker is
        // free). A frame that was already waiting is superseded, i.e. dropped.
        if (this._busy) { if (this._pending) this._drops++; this._pending = true; }
        else this.sendFrame(now);
      }
      this.countFps(now, false);
      const r = this._result;
      if (!r) return false;
      this._result = null;
      this.applyResult(r);
      return true;
    }
    if (!this.landmarker || !this.stream || v.readyState < 2) return false;
    if (!this.takeNewFrame()) return false;
    const ts = performance.now();
    const res = this.landmarker.detectForVideo(v, ts);
    const tFace = performance.now();
    this._poseTick = (this._poseTick || 0) + 1;
    let pose = null, poseRan = false, poseMs = 0;
    if (this.pose && this._poseTick >= this._bodyEvery) {
      this._poseTick = 0;
      const pr = this.pose.detectForVideo(v, ts);
      pose = (pr.landmarks || []).map((image, i) => ({ image, world: pr.worldLandmarks?.[i] ?? null }));
      poseRan = true;
      poseMs = performance.now() - tFace;
    }
    let hands = null, handsRan = false, handsMs = 0;
    if (this.hands && ++this._handTick >= Math.max(3, this._bodyEvery)   /* same rule as the worker */) {
      this._handTick = 0;
      const th = performance.now();
      const hr = this.hands.detectForVideo(v, ts);
      handsMs = performance.now() - th;
      hands = (hr.landmarks || []).map((landmarks, i) => ({ landmarks, score: hr.handedness?.[i]?.[0]?.score ?? 0 }));
      handsRan = true;
    }
    const m = res.facialTransformationMatrixes?.[0];
    const blendshapes = {};
    for (const c of res.faceBlendshapes?.[0]?.categories ?? []) blendshapes[c.categoryName] = c.score;
    this.applyResult({
      face: res.faceLandmarks?.[0] || m ? { matrix: m ? m.data : null, blendshapes, landmarks: res.faceLandmarks?.[0] ?? null } : null,
      pose, poseRan, faceMs: tFace - ts, poseMs, hands, handsRan, handsMs, ts,
    });
    return true;
  }

  sendFrame(now) {
    const gen = this._gen, seq = this.seq + 1;
    this._busy = true; this._busySince = now;
    if (!this._firstSentAt) this._firstSentAt = now;   // the 15 s 'never answered' limit counts from here
    createImageBitmap(this.video).then((bitmap) => {
      if (gen !== this._gen || !this.worker) { bitmap.close(); this._busy = false; return; }
      this.worker.postMessage({ type: 'frame', seq, ts: now, bitmap, gen }, [bitmap]);
    }).catch(() => { this._busy = false; });
  }

  onWorker(m) {
    if (m.type === 'poseReady') { this.loadPause.end('pose'); this._busySince = performance.now(); return; }
    if (m.type === 'handsReady') { this.handsOn = m.on && this.handsWanted; this.loadPause.end('hands'); this._busySince = performance.now(); return; }
    if (m.type !== 'result') return;
    this._busy = false;
    if (m.error) { console.warn('Tracking worker:', m.error); this.workerStrike(); if (this.mode !== 'worker') return; }
    else { this._strikes = 0; this._answered = true; }
    if (!this.stream) return;
    this._result = m;          // applied on the next poll(), on the main loop's schedule
    // Keep the worker busy: if a newer webcam frame came in meanwhile, send it right away.
    if (this._pending && this.video.readyState >= 2) { this._pending = false; this.sendFrame(performance.now()); }
  }

  /** A frame was lost or failed in the worker. After 3 in a row, give up on it and use the main thread. */
  workerStrike() {
    if (this.mode !== 'worker' || ++this._strikes < 3) return;
    console.warn('Tracking worker stopped answering, switching to the main thread');
    this.worker?.terminate();
    this.worker = null;
    this.mode = 'falling-back';   // poll() does nothing until the main-thread models load
    this._gen++; this._busy = false; this._pending = false; this._result = null; this._strikes = 0;
    this.raw = null;              // don't keep showing a stale face as "tracking"
    const quality = this.poseQuality;
    this.poseQuality = null;
    this.handsOn = false;
    this._fallback = this.initMain(this._faceModel)
      .then(() => this.setPose(quality))
      // Read the wish now: a hand item may have been chosen while the main thread was loading.
      .then(() => { const want = this.handsWanted; this.handsWanted = false; return this.setHands(want); })
      .then(() => this.onWorkerLost?.())
      .catch((e) => console.error('Main-thread tracking failed too', e));
  }

  /**
   * Restart MediaPipe on another processor ('auto' | 'GPU' | 'CPU') while the camera keeps running.
   * The body and hand detectors that were on come back on. Resolves once face tracking runs again.
   */
  switchDelegate(pref) {
    // One switch at a time: a worker still starting must not land after a newer one.
    this._switching = (this._switching || Promise.resolve()).catch(() => {}).then(() => this._switchNow(pref));
    return this._switching;
  }

  async _switchNow(pref) {
    await this._fallback;           // a main-thread fallback still loading must land before, not on top
    this.delegatePref = pref;
    this._wantPose = this.poseQuality; this._wantHands = this.handsWanted;
    this.worker?.terminate(); this.worker = null;
    this.landmarker?.close(); this.landmarker = null;
    this.pose?.close(); this.pose = null;
    this.hands?.close(); this.hands = null;
    this.mode = 'switching';      // poll() does nothing until the new models load
    this._gen++; this._busy = false; this._pending = false; this._result = null; this._strikes = 0;
    this._answered = false; this._firstSentAt = 0;
    this.loadPause.clear();
    this.raw = null; this.poseQuality = null; this.handsWanted = false; this.handsOn = false;
    this._handsGen++;
    const face = new URL(this._faceModel, location.href).href;
    try {
      if (this._noWorker || !(await this.startWorker(face))) await this.initMain(this._faceModel);
    } catch (e) {
      if (this.delegatePref === 'CPU') throw e;
      console.error(`Tracking failed to start (${pref}); trying the CPU`, e);
      this.delegatePref = 'CPU';    // last try: the CPU is always there
      await this.initMain(this._faceModel);
    }
    await this.setPose(this._wantPose);
    await this.setHands(this._wantHands);
  }

  countFps(now, frame) {
    if (frame) this._frames++;
    if (now - this._fpsT > 1000) {
      const s = (now - this._fpsT) / 1000;
      this.fps = this._frames / s; this.dropped = this._drops / s;
      // Frames the webcam really sent (it may send fewer than asked, e.g. 15 in dim light). null: can't tell.
      this.cameraFps = 'requestVideoFrameCallback' in (this.video || {}) && !document.hidden ? (this._camFrames || 0) / s : null;
      this._frames = 0; this._drops = 0; this._camFrames = 0; this._fpsT = now;
    }
  }

  /** Shared by both modes: turn one tracker result into raw/landmarks/pose fields. */
  applyResult(r) {
    const { face, pose, poseRan, faceMs, poseMs, hands, handsRan, handsMs } = r;
    this.onSample?.(r);   // raw costs, for measuring the processors
    if (handsRan) { this.handsImage = hands ?? []; this.handsMs += ((handsMs || 0) - this.handsMs) * 0.1; }
    const now = performance.now();
    // When the webcam frame was taken (same clock as performance.now): filters time their samples by it,
    // not by when the result happened to arrive, so uneven tracker delays don't shake the avatar.
    this.sampleT = Number.isFinite(r.ts) ? r.ts : now;
    this.faceMs += (faceMs - this.faceMs) * 0.1;
    if (poseRan) {
      this.poseT = this.sampleT;
      const mine = this.owner.pick(pose, face?.landmarks, this.sampleT, this.onlyMine);   // same frame as the face
      this.poseImage = mine?.image ?? null;
      this.poseWorld = mine?.world ?? null;
      this.syncBodies();
      this.poseMs += (poseMs - this.poseMs) * 0.1;
    }
    this.countFps(now, true);
    this.seq++;
    this.landmarks = face?.landmarks ?? null;
    if (this.landmarks) this.lastLandmarks = this.landmarks;
    if (!face?.matrix) { this.raw = null; return; }
    this._m.fromArray(face.matrix);
    this._m.decompose(this._p, this._q, this._s);
    this._e.setFromQuaternion(this._q, 'YXZ');
    const bs = face.blendshapes;
    // Both eyes' irises against their corners, in square image units (the camera's aspect), read once.
    const eyes = eyeReadings(face.landmarks, this.video?.videoWidth ? this.aspect : 1);
    const lookY = (down, up) => (bs[down] ?? 0) - (bs[up] ?? 0);
    const bsYL = lookY('eyeLookDownLeft', 'eyeLookUpLeft'), bsYR = lookY('eyeLookDownRight', 'eyeLookUpRight');
    this.raw = {
      t: this.sampleT,                                      // capture time, ms
      yaw: this._e.y, pitch: this._e.x, roll: this._e.z,
      x: this._p.x, y: this._p.y, z: this._p.z,            // centimetres-ish, camera space
      blinkL: bs.eyeBlinkLeft ?? 0, blinkR: bs.eyeBlinkRight ?? 0,  // subject's own left/right
      jaw: bs.jawOpen ?? 0,
      // Irises in their eyes, image-right positive, the less foreshortened eye counting more (null: no iris points).
      gaze: eyes ? weigh(eyes, 'x') : null,
      // Up/down, down positive: the look blendshapes and where the irises sit below their corner lines,
      // half each. Either alone is weak (the irises move little up and down, and the lids follow them),
      // together they hold steadier.
      gazeY: fuseY((bsYL + bsYR) / 2, eyes && weigh(eyes, 'y')),
      // Each eye alone, for one-eye tracking (accessibility).
      gazeL: eyes?.[1].x ?? null, gazeR: eyes?.[0].x ?? null,
      gazeYL: fuseY(bsYL, eyes?.[1].y), gazeYR: fuseY(bsYR, eyes?.[0].y),
      // For the designed face (facerig.js): eyebrows (+ raised) and smile (+) / frown (-), the subject's own sides.
      ...expressionValues(bs),
    };
    this.lastSeen = now;
  }
}

/** Both eyes' readings (gaze.js) together, the wider (less foreshortened) eye counting more. */
function weigh(eyes, key) {
  const wR = eyes[0].w ** 2, wL = eyes[1].w ** 2;
  return (eyes[0][key] * wR + eyes[1][key] * wL) / (wR + wL);
}
/** Up/down gaze: the look blendshapes, and where the iris sits below its corner line when it can be seen. */
const fuseY = (bs, drop) => (Number.isFinite(drop) ? (bs + drop * IRIS_Y_GAIN) / 2 : bs);

/**
 * Eyebrows and smile from the face blendshapes (the subject's own sides), split the way Live2D models
 * split them (ParamBrowY / ParamBrowAngle): how high each brow is (+ raised, - lowered) and how it
 * tilts (+ inner end up: worried, surprised; - inner end down: angry, focused). browDown is mostly the
 * inner end pulled down and in, so it lowers the brow and tilts it. Smile (+) / frown (-).
 */
export function expressionValues(bs) {
  const b = (k) => bs?.[k] ?? 0;
  return {
    browL: (b('browInnerUp') + b('browOuterUpLeft')) / 2 - b('browDownLeft'),
    browR: (b('browInnerUp') + b('browOuterUpRight')) / 2 - b('browDownRight'),
    browTiltL: b('browInnerUp') - b('browOuterUpLeft') - b('browDownLeft'),
    browTiltR: b('browInnerUp') - b('browOuterUpRight') - b('browDownRight'),
    smile: (b('mouthSmileLeft') + b('mouthSmileRight') - b('mouthFrownLeft') - b('mouthFrownRight')) / 2,
  };
}

/**
 * For someone with one eye: v (a measurement or the calibrated neutral) with both eyes read from
 * that one. eye: 'left' | 'right' (your own) | '' for both. The other eye is ignored.
 */
export function eyeValues(v, eye) {
  if (!v || (eye !== 'left' && eye !== 'right')) return v;
  const e = eye === 'left' ? 'L' : 'R';
  // ?? : a calibration saved before one-eye tracking only has the two-eye values.
  return { ...v, blinkL: v[`blink${e}`], blinkR: v[`blink${e}`], gaze: v[`gaze${e}`] ?? v.gaze, gazeY: v[`gazeY${e}`] ?? v.gazeY,
    ...(v[`brow${e}`] !== undefined ? { browL: v[`brow${e}`], browR: v[`brow${e}`] } : {}),
    ...(v[`browTilt${e}`] !== undefined ? { browTiltL: v[`browTilt${e}`], browTiltR: v[`browTilt${e}`] } : {}) };
}

/** Turns raw tracker output into a smoothed avatar pose. */
const GAZE_THRESHOLD = 0.25;     // iris offset (after sensitivity) that counts as looking aside
const GAZE_RANGE = 0.3;          // iris offset that moves a floating iris all the way across
const IRIS_Y_GAIN = 6;           // iris drop (fraction of the eye's width) to the look-blendshape scale
const BLINK_HOLD = 0.3;          // blink score over the open-eye base where the iris points stop being trusted
const GAZE_RANGE_Y = 0.4;        // look-down minus look-up score that moves it all the way down
const LID_DEAD = 0.08;           // blink score above the open-eye base before an eyelid starts to drop
const PREDICT_MAX_S = 0.15;      // lead at predict = 1, seconds
const PREDICT_DEADZONE = 0.3;    // rad/s: nothing projected below this, all of it from twice this
const PREDICT_MAX_RAD = 0.25;    // never aim further ahead than this
const OCCLUSION_ROLLBACK_MS = 200;   // a hand is noticed this late at most: hold the pose from before
const BRIDGE_MAX_S = 0.1;        // carry the head along its speed for at most this long after a sample
const SPRING = 2;                // easing spring stiffness relative to the old easing rate
const EXPR_GAIN = { brow: 3, tilt: 2.5, smile: 2 };   // a clear expression, over the calibrated face, reaches about 1 (at expressiveness 1)
const EXPR_RATE = 18;            // 1/s: how fast the drawn eyebrows and smile follow (a soft follow, no lag you notice)

export class PoseFilter {
  constructor() {
    this.pose = { headYaw: 0, headPitch: 0, headRoll: 0, lean: 0, blinkL: false, blinkR: false, mouthLevel: 0, talk: 0, gaze: 0, gazeX: 0, gazeY: 0, lidL: 0, lidR: 0, eyesTracked: false, browL: 0, browR: 0, browTiltL: 0, browTiltR: 0, smile: 0, t: 0, lost: false };
    this.reset();
  }

  /** Forget the held pose (e.g. when the webcam is switched off). */
  reset() {
    this.held = null;       // last good target pose, kept while the face is lost
    this.history = [];      // recent held poses, ~0.6 s, to step back to when a hand covers the face
    this.wasOccluded = false;
    this.lostSince = 0;
    this.lastRaw = null; this.lastRawT = 0; this.suspect = 0; this.rejected = false; this.lastSeq = -1;
    // One Euro on each new measurement (not on every render frame): steady at rest, quick when moving.
    this.euro = { yaw: new OneEuro(), pitch: new OneEuro(), roll: new OneEuro(), x: new OneEuro() };
    this.measured = null;   // latest filtered measurement
    this.vel = { yaw: 0, pitch: 0, roll: 0 };   // speed of the filtered head, rad/s (for prediction)
    this.velT = null;
    this.sampleT = null;    // capture time of the latest accepted sample, ms
    this.speed = { headYaw: 0, headPitch: 0, headRoll: 0, lean: 0 };   // of the drawn pose (easing spring)
    this.blink = { L: new BlinkDetector(), R: new BlinkDetector(), both: new BlinkDetector() };
    // Gaze: a quick filter on the iris offset (eyes move fast), then left/ahead/right with hysteresis.
    this.gazeEuro = new OneEuro({ minCutoff: 2.5, beta: 1 });
    this.gazeGate = new GazeGate();
    this.gazeVal = null;
    this.gazeYEuro = new OneEuro({ minCutoff: 2.5, beta: 1 });
    this.lidEuro = { L: new OneEuro({ minCutoff: 3, beta: 2 }), R: new OneEuro({ minCutoff: 3, beta: 2 }) };
    this.gazeYVal = 0; this.lidVal = { L: 0, R: 0 };
  }

  /** occluded: a hand covers the face (see occlusion.js): its measurements are made up, so hold. */
  update(raw, settings, dt, now, seq = 0, occluded = false) {
    const tr = settings.tracking;
    const p = this.pose;
    p.t += dt;
    // One eye (accessibility): that eye drives blinks, lids and gaze for both of the avatar's eyes.
    const eye = settings.accessibility?.oneEye;
    raw = eyeValues(raw, eye);

    // At extreme angles MediaPipe sometimes returns one or two wildly wrong poses
    // just before losing the face. Ignore sudden jumps unless they persist.
    // A hand just came over the face. The frames right before it was noticed are already twisted:
    // hold the head where it was a moment earlier, and start the filters afresh when the face is back.
    if (occluded && !this.wasOccluded) {
      const back = this.history.filter((h) => h.t <= now - OCCLUSION_ROLLBACK_MS).at(-1) ?? this.history[0];
      if (back) this.held = back.pose;
      for (const e of Object.values(this.euro)) e.reset();
      this.measured = null; this.velT = null; this.vel = { yaw: 0, pitch: 0, roll: 0 };
    }
    this.wasOccluded = occluded;
    p.occluded = occluded;
    if (occluded && raw) this.lastSeq = seq;
    if (raw && seq !== this.lastSeq) {
      this.lastSeq = seq;
      const prev = this.lastRaw;
      const jump = prev && now - this.lastRawT < 400 &&
        Math.max(Math.abs(raw.yaw - prev.yaw), Math.abs(raw.pitch - prev.pitch), Math.abs(raw.roll - prev.roll)) > 0.6;
      if (jump && this.suspect < 3) { this.suspect++; this.rejected = true; }
      else {
        this.suspect = 0; this.rejected = false; this.lastRaw = raw; this.lastRawT = now;
        const params = { minCutoff: stabilityToMinCutoff(tr.stability), beta: responseToBeta(tr.response) };
        const t = (Number.isFinite(raw.t) ? raw.t : now) / 1000, e = this.euro;
        this.sampleT = t * 1000;
        for (const f of Object.values(e)) f.set(params);
        const prev = this.measured;
        // While the eyes close the iris points slide with the lids and "look down" fires: hold the gaze
        // from before the blink instead of letting the irises dip and jump back each time.
        const bb = tr.blinkBase || { L: 0, R: 0 };
        const closing = Math.max((raw.blinkL ?? 0) - (bb.L || 0), (raw.blinkR ?? 0) - (bb.R || 0)) > BLINK_HOLD;
        if (!(closing && this.gazeVal !== null)) {
          this.gazeVal = Number.isFinite(raw.gaze) ? this.gazeEuro.filter(raw.gaze, t) : null;
          this.gazeYVal = Number.isFinite(raw.gazeY) ? this.gazeYEuro.filter(raw.gazeY, t) : 0;
        }
        this.lidVal = { L: this.lidEuro.L.filter(raw.blinkL ?? 0, t), R: this.lidEuro.R.filter(raw.blinkR ?? 0, t) };
        this.measured = {
          ...raw,
          yaw: e.yaw.filter(raw.yaw, t), pitch: e.pitch.filter(raw.pitch, t),
          roll: e.roll.filter(raw.roll, t), x: e.x.filter(raw.x, t),
        };
        // Speed of the filtered head, lightly low-passed (cutoff ~6 Hz): what prediction follows.
        const dtm = this.velT === null ? 0 : t - this.velT;
        this.velT = t;
        if (prev && dtm > 0 && dtm < 0.25) {
          const k = 1 - Math.exp(-dtm * 2 * Math.PI * 6);
          for (const a of ['yaw', 'pitch', 'roll']) this.vel[a] += k * ((this.measured[a] - prev[a]) / dtm - this.vel[a]);
        } else this.vel = { yaw: 0, pitch: 0, roll: 0 };
      }
    }
    const good = raw && !this.rejected && !occluded && this.measured ? this.measured : null;
    // Eyebrows and smile for the designed face, relative to the calibrated face; back to rest without a face.
    {
      const n = eyeValues(tr.neutral, eye) || {}, c = (v) => Math.max(-1, Math.min(1, Number.isFinite(v) ? v : 0));
      let browL = 0, browR = 0, tiltL = 0, tiltR = 0, smile = 0;
      if (good) {
        const amt = settings.face?.browAmount ?? 1, gb = EXPR_GAIN.brow * amt, gt = EXPR_GAIN.tilt * amt;
        browL = c((good.browL - (n.browL || 0)) * gb); browR = c((good.browR - (n.browR || 0)) * gb);
        tiltL = c(((good.browTiltL ?? 0) - (n.browTiltL || 0)) * gt); tiltR = c(((good.browTiltR ?? 0) - (n.browTiltR || 0)) * gt);
        smile = c((good.smile - (n.smile || 0)) * EXPR_GAIN.smile);
        if (tr.mirror) { [browL, browR] = [browR, browL]; [tiltL, tiltR] = [tiltR, tiltL]; }
      }
      const k = 1 - Math.exp(-Math.max(0, dt) * EXPR_RATE);
      p.browL += (browL - p.browL) * k; p.browR += (browR - p.browR) * k; p.smile += (smile - p.smile) * k;
      p.browTiltL += (tiltL - p.browTiltL) * k; p.browTiltR += (tiltR - p.browTiltR) * k;
    }

    let target, returning = false;
    if (good) {
      const n = eyeValues(tr.neutral, eye), k = tr.headSensitivity, m = tr.mirror ? -1 : 1;
      const clamp = (v, a) => Math.max(-a, Math.min(a, v));
      // Prediction: the filters below make the head lag (~0.1 s); aim ahead along its speed. Slow
      // drifts (under 0.3 rad/s, i.e. noise and tiny moves) are not projected, so a still head stays still.
      const lead = Math.max(0, Math.min(1, +tr.predict || 0)) * PREDICT_MAX_S;
      const ahead = (a) => {
        const v = this.vel[a], ramp = Math.max(0, Math.min(1, Math.abs(v) / PREDICT_DEADZONE - 1));
        return clamp(v * ramp * lead, PREDICT_MAX_RAD);
      };
      const aim = (lead) => ({
        headYaw: clamp((good.yaw + lead('yaw') - n.yaw) * k * m, 1.3),
        headPitch: clamp((good.pitch + lead('pitch') - n.pitch) * k * (tr.pitchInvert ? -1 : 1), 0.9),
        headRoll: clamp((good.roll + lead('roll') - n.roll) * k * m, 0.8),
        lean: clamp(-(good.x - n.x) * 0.012 * tr.lean * m, 0.35),
      });
      // Between camera frames, carry on along the head's speed for the time since this frame was taken,
      // so the target glides instead of standing still and then jumping when the next frame lands.
      const since = Math.max(0, Math.min(BRIDGE_MAX_S, (now - (this.sampleT ?? now)) / 1000));
      target = aim((a) => ahead(a) + clamp(this.vel[a] * since, PREDICT_MAX_RAD));
      this.held = aim(() => 0);   // if the face is lost now, hold where it was, not where it was heading
      this.history.push({ t: now, pose: this.held });
      while (this.history.length && this.history[0].t < now - 600) this.history.shift();
      this.lostSince = 0;
      p.lost = false;
      // Blinks: snap, no smoothing, with hysteresis and the calibrated open-eye base.
      // Positive raw pitch is looking down, which inflates the blink score (see blink.js).
      // Mirror swaps which avatar eye responds.
      const b0 = tr.blinkBase || { L: 0, R: 0 };
      const base = eye === 'left' ? { L: b0.L, R: b0.L } : eye === 'right' ? { L: b0.R, R: b0.R } : b0;
      const opts = (b) => ({ threshold: tr.blinkThreshold, base: b, pitchDelta: -(raw.pitch - n.pitch) });
      let L, R;
      if (tr.winks) { L = this.blink.L.update(raw.blinkL, opts(base.L)); R = this.blink.R.update(raw.blinkR, opts(base.R)); }
      else L = R = this.blink.both.update((raw.blinkL + raw.blinkR) / 2, opts((base.L + base.R) / 2));
      // How far each eyelid is down, for floating eyes: 0 at the open-eye base, 1 where it counts as shut.
      const lid = (score, b, shut) => {
        if (shut) return 1;
        if (tr.eyelids === false) return 0;
        const th = effectiveThreshold(opts(b));
        return Math.max(0, Math.min(1, (score - b - LID_DEAD) / Math.max(0.05, th - b - LID_DEAD)));
      };
      let lidL, lidR;
      if (tr.winks) { lidL = lid(this.lidVal.L, base.L, L); lidR = lid(this.lidVal.R, base.R, R); }
      else lidL = lidR = lid((this.lidVal.L + this.lidVal.R) / 2, (base.L + base.R) / 2, L);
      if (tr.detectBlinks === false) { L = R = false; lidL = lidR = 0; }   // only auto-blink and poses close the eyes
      if (tr.mirror) { [L, R] = [R, L]; [lidL, lidR] = [lidR, lidL]; }
      p.blinkL = L; p.blinkR = R; p.lidL = lidL; p.lidR = lidR;
      // Gaze. While an eye is shut its iris points jump around: keep looking where it was.
      if (tr.eyes === false || this.gazeVal === null) { this.gazeGate.reset(); p.gaze = 0; p.gazeX = 0; p.gazeY = 0; p.eyesTracked = false; }
      else {
        p.eyesTracked = true;
        if (!L && !R) {
          const v = (this.gazeVal - (n.gaze || 0)) * (tr.gazeSensitivity ?? 1) * (tr.mirror ? -1 : 1) * (tr.gazeInvert ? -1 : 1);
          p.gaze = this.gazeGate.update(v, GAZE_THRESHOLD);    // left / ahead / right, for the pixel faces
          p.gazeX = Math.max(-1, Math.min(1, v / GAZE_RANGE));  // smooth, for floating irises
          const vy = (this.gazeYVal - (n.gazeY || 0)) * (tr.gazeSensitivity ?? 1);
          p.gazeY = Math.max(-1, Math.min(1, vy / GAZE_RANGE_Y));
        }
      }
    } else {
      // Face lost: stay where we were (optionally drift back to centre after a while).
      if (!this.lostSince) this.lostSince = now;
      p.lost = !!this.held && !occluded;
      p.blinkL = p.blinkR = false; p.lidL = p.lidR = 0;
      p.gaze = 0; p.gazeX = 0; p.gazeY = 0; p.eyesTracked = false; this.gazeGate.reset();
      for (const d of Object.values(this.blink)) d.reset();
      const ret = tr.returnAfter;
      if (this.held && (occluded || ret <= 0 || now - this.lostSince < ret * 1000)) target = this.held;
      else { target = { headYaw: 0, headPitch: 0, headRoll: 0, lean: 0 }; returning = !!this.held; }
    }

    // Easing: a critically damped spring, so the drawn head's speed changes smoothly (a plain
    // exponential jumps in speed each time the target moves). The turn-speed limit still applies.
    const sm = Math.min(0.97, Math.max(0.01, tr.smoothing));
    let w = -Math.log(sm) * 30 * SPRING;   // rad/s; smoothing 0.6 -> ~31
    if (returning) w *= 0.45;
    const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
    for (const key of ['headYaw', 'headPitch', 'headRoll', 'lean']) {
      const lim = key === 'lean' ? tr.maxSpeed * 0.5 : tr.maxSpeed;
      let x = p[key], v = this.speed[key];
      for (let i = 0; i < n; i++) {
        v += (w * w * (target[key] - x) - 2 * w * v) * h;
        v = Math.max(-lim, Math.min(lim, v));
        x += v * h;
      }
      p[key] = x; this.speed[key] = v;
    }
    return p;
  }
}

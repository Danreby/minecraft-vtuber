// Runs MediaPipe face + body tracking off the main thread, so drawing never waits for it.
// The page sends webcam frames as ImageBitmaps (transferred, one at a time) and gets the
// raw results back. See FaceTracker in tracking.js for the other side.
//
//   -> { type: 'init', wasm, faceModel, poseModel, bodyEvery, delegate }   <- { type: 'ready', delegate } | { type: 'error', message }
//   -> { type: 'pose', model }   (null switches body tracking off)   <- { type: 'poseReady' }
//   -> { type: 'bodyEvery', n }
//   -> { type: 'bodies', n }     (how many bodies to look for)
//   -> { type: 'hands', model }  (null switches hand tracking off)   <- { type: 'handsReady', on }
//   -> { type: 'frame', seq, ts, bitmap }
//   <- { type: 'result', seq, ts, face, pose, poseRan, faceMs, poseMs, hands, handsRan }
//
// Workers don't see the page's import map, so the bundle is imported by path.
import { FaceLandmarker, PoseLandmarker, HandLandmarker, FilesetResolver } from '/node_modules/@mediapipe/tasks-vision/vision_bundle.mjs';

let fileset = null, face = null, pose = null, poseModel = null, bodyEvery = 1, tick = 0, delegate = 'GPU';
let prefer = 'auto';   // 'auto' (GPU, CPU if that fails) | 'GPU' | 'CPU'
let bodies = 1;
let poseLoading = Promise.resolve();
let hands = null, handsModel = null, handTick = 0, handsLoading = Promise.resolve();

const faceOpts = (path, d) => ({
  baseOptions: { modelAssetPath: path, delegate: d },
  runningMode: 'VIDEO',
  numFaces: 1,
  minFaceDetectionConfidence: 0.5,
  minFacePresenceConfidence: 0.4,   // a bit lower than default: keeps tracking at wider angles
  minTrackingConfidence: 0.4,
  outputFaceBlendshapes: true,
  outputFacialTransformationMatrixes: true,
});
const poseOpts = (path, d) => ({
  baseOptions: { modelAssetPath: path, delegate: d },
  runningMode: 'VIDEO',
  numPoses: bodies,
  minPoseDetectionConfidence: 0.5,
  minPosePresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
});

const handOpts = (path, d) => ({
  baseOptions: { modelAssetPath: path, delegate: d },
  runningMode: 'VIDEO',
  numHands: 2,
  minHandDetectionConfidence: 0.5,
  minHandPresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
});
// Hands run every Nth frame, never more often than every 3rd (measured: every 2nd cost 17% of the
// tracking rate on CPU). At 30 fps that is 10 checks a second; the 400 ms hold covers the gaps.
const HAND_EVERY_MIN = 3;
const handEvery = () => Math.max(HAND_EVERY_MIN, bodyEvery);

// The ES-module wasm loader sets self.ModuleFactory once, and MediaPipe clears it after
// creating a task. A second task would re-import the (cached) module, which doesn't run
// again, and fail with "ModuleFactory not set". So keep the factory and put it back.
let moduleFactory = null;
async function create(Task, opts, path) {
  const make = (d) => { self.ModuleFactory = moduleFactory; return Task.createFromOptions(fileset, opts(path, d)); };
  if (prefer === 'CPU') return [await make('CPU'), 'CPU'];
  try { return [await make('GPU'), 'GPU']; }
  catch (e) { console.warn('GPU delegate failed in worker, using CPU', e); return [await make('CPU'), 'CPU']; }
}

async function setPose(model) {
  poseModel = model;
  pose?.close();
  pose = null;
  if (!model) return;
  const [p] = await create(PoseLandmarker, poseOpts, model);
  if (poseModel !== model) { p.close(); return; }   // switched again while loading
  pose = p;
  await pose.setOptions({ numPoses: bodies });      // asked for more or fewer meanwhile
}

async function setHands(model) {
  handsModel = model;
  hands?.close();
  hands = null;
  if (model) {
    const [h] = await create(HandLandmarker, handOpts, model);
    if (handsModel === model) hands = h; else h.close();
  }
  postMessage({ type: 'handsReady', on: !!hands });
}

function detect({ seq, ts, bitmap }) {
  const t0 = performance.now();
  let out = null, poseOut = null, poseRan = false, poseMs = 0, handsOut = null, handsRan = false, handsMs = 0;
  try {
    const r = face.detectForVideo(bitmap, ts);
    const m = r.facialTransformationMatrixes?.[0];
    if (m) {
      const blendshapes = {};
      for (const c of r.faceBlendshapes?.[0]?.categories ?? []) blendshapes[c.categoryName] = c.score;
      out = { matrix: Array.from(m.data), blendshapes, landmarks: r.faceLandmarks?.[0] ?? null };
    } else if (r.faceLandmarks?.[0]) out = { matrix: null, blendshapes: {}, landmarks: r.faceLandmarks[0] };
    const t1 = performance.now();
    if (pose && ++tick >= bodyEvery) {
      tick = 0;
      const pr = pose.detectForVideo(bitmap, ts);
      poseOut = (pr.landmarks || []).map((image, i) => ({ image, world: pr.worldLandmarks?.[i] ?? null }));
      poseRan = true;
      poseMs = performance.now() - t1;
    }
    if (hands && ++handTick >= handEvery()) {
      handTick = 0;
      const th = performance.now();
      const hr = hands.detectForVideo(bitmap, ts);
      handsMs = performance.now() - th;
      handsOut = (hr.landmarks || []).map((landmarks, i) => ({ landmarks, score: hr.handedness?.[i]?.[0]?.score ?? 0 }));
      handsRan = true;
    }
    postMessage({ type: 'result', seq, ts, face: out, pose: poseOut, poseRan, faceMs: t1 - t0, poseMs, hands: handsOut, handsRan, handsMs });
  } catch (e) {
    postMessage({ type: 'result', seq, ts, face: null, pose: null, poseRan: false, faceMs: 0, poseMs: 0, error: String(e) });
  } finally {
    bitmap.close();
  }
}

onmessage = async ({ data: msg }) => {
  switch (msg.type) {
    case 'init':
      try {
        prefer = msg.delegate || 'auto';
        fileset = await FilesetResolver.forVisionTasks(msg.wasm, true);   // true: the ES-module build of the wasm loader
        await import(fileset.wasmLoaderPath);
        moduleFactory = self.ModuleFactory;
        if (!moduleFactory) throw new Error('MediaPipe wasm loader did not set ModuleFactory');
        [face, delegate] = await create(FaceLandmarker, faceOpts, msg.faceModel);
        bodyEvery = msg.bodyEvery || 1;
        poseLoading = setPose(msg.poseModel || null);
        await poseLoading;
        postMessage({ type: 'ready', delegate });
      } catch (e) {
        postMessage({ type: 'error', message: String(e?.message || e) });
      }
      break;
    case 'pose':
      poseLoading = poseLoading.then(() => setPose(msg.model)).catch((e) => console.warn(e)).finally(() => postMessage({ type: 'poseReady' }));
      break;
    case 'hands':
      handsLoading = handsLoading.then(() => setHands(msg.model)).catch((e) => { console.warn(e); postMessage({ type: 'handsReady', on: false }); });
      break;
    case 'bodyEvery':
      bodyEvery = Math.max(1, msg.n | 0);
      break;
    case 'bodies':
      bodies = Math.max(1, msg.n | 0);
      pose?.setOptions({ numPoses: bodies }).catch((e) => console.warn(e));
      break;
    case 'frame':
      if (!face) { msg.bitmap.close(); postMessage({ type: 'result', seq: msg.seq, ts: msg.ts, face: null, pose: null, poseRan: false, faceMs: 0, poseMs: 0 }); break; }
      detect(msg);
      break;
  }
};

import * as THREE from 'three';
import { Stage, CAMERA_PRESETS, linkView, headTurn, anchorView, placeView } from './scene.js';
import { Avatar } from './model.js';
import { BodyPacer } from './body-pacer.js';
import { handOverFace, OcclusionGate } from './occlusion.js';
import { FaceTracker, PoseFilter } from './tracking.js';
import { defaultSkin, skinFromFile, skinFromUsername, skinFromDataURL, storeSkin, storedSkin, clearStoredSkin } from './skin.js';
import { loadSettings, saveSettings, mergeImported, DEFAULTS } from './settings.js';
import { buildGui } from './ui.js';
import { buildHome } from './home.js';
import { ItemRig } from './items/rig.js';
import { HandTracker } from './hands.js';
import { LegFilter } from './legs.js';
import { TorsoFilter } from './torso.js';
import { capFrame } from './frame-cap.js';
import { PoseBuffer } from './pose-buffer.js';
import { Mic, MouthGate, FaceMouthGate } from './audio.js';
import { FaceEditor } from './editor.js';
import { autoPatches, facesOutdated, AUTO_FACES_VERSION, faceFeatures } from './faces.js';
import { FaceStudio } from './studio.js';
import { isDefaultRig, rigEdits } from './facerig.js';
import { fitRig } from './face-fit.js';
import { drawOverlay, drawBody } from './overlay.js';
import { ArmFilter } from './arms.js';
import { PosePlayer, POSES, AWAY } from './poses.js';
import { Reactions } from './reactions.js';
import { ChatCommands, actionId } from './chat.js';
import { AwayWatch } from './away.js';
import { SpeechBubble } from './bubble.js';
import { Background, loadBackgroundFile, saveBackgroundFile } from './background.js';
import { fetchState, fetchBackground, uploadBackground, deleteBackground, Link, packPose } from './sync.js';
import { capeFromFile, capeFromHash, capeFromDataURL, storeCape, storedCape } from './cape.js';
import { CapePicker } from './capepicker.js';
import { pickDelegate, costOf } from './delegate.js';

const $ = (id) => document.getElementById(id);
// /overlay = the OBS Browser Source: no UI, no webcam, just the model driven by the control page.
const OVERLAY = location.pathname.startsWith('/overlay') || new URLSearchParams(location.search).has('overlay');
// ?perfprobe records how long each frame() takes into window.__perf (last 600), for performance checks.
const NO_HANDS = { left: { closed: false, seen: false }, right: { closed: false, seen: false } };
const PERF_PROBE = new URLSearchParams(location.search).has('perfprobe');
if (PERF_PROBE) window.__perf = [];

class App {
  async init() {
    this.overlay = OVERLAY;
    if (OVERLAY) document.body.classList.add('overlay-mode');
    // The server holds the shared state so the OBS overlay sees the same setup.
    // After an import/reset the local copy is newer, so it wins once.
    const preferLocal = sessionStorage.getItem('mcvt.preferLocal') === '1';
    sessionStorage.removeItem('mcvt.preferLocal');
    const server = preferLocal ? null : await fetchState();
    this.settings = server?.settings ? mergeImported(server.settings) : (OVERLAY ? DEFAULTS() : loadSettings());
    if (server?.settings && !OVERLAY) saveSettings(this.settings);

    this.stage = new Stage($('stage'));
    this.avatar = new Avatar();
    this.stage.scene.add(this.avatar.root);
    this.stage.scene.add(this.avatar.nametag.group);
    this.rig = new ItemRig(this.avatar);
    this.poseBuffer = new PoseBuffer();   // overlay only: received poses, for interpolation
    this.handTracker = new HandTracker();
    this.forcedHand = { left: null, right: null };   // test hook: { closed, until }
    if (new URLSearchParams(location.search).has('testhooks')) {
      window.__mcvt = { rig: this.rig, setHand: (side, closed) => { this.forcedHand[side] = { closed, until: performance.now() + 2000 }; this.rig.setHand(side, closed); } };
    }
    this.tracker = new FaceTracker($('video'));
    this.tracker.onEnded = () => this.reconnectCamera();
    this.filter = new PoseFilter();
    this.armFilter = new ArmFilter();
    this.poses = new PosePlayer();   // preset poses (keys 1-9, 0, -, =), blended over tracking
    this.reactions = new Reactions(this.poses);   // to Streamlabs alerts
    this.chat = new ChatCommands({ onPose: (id) => this.chatPose(id), onStatus: () => this.home?.refresh() });
    this.awayWatch = new AwayWatch();
    this.bubble = new SpeechBubble();
    this.streamlabs = 'off';             // alerts connection: off | connecting | on | bad-token
    this.overlayStats = new Map();       // overlay id -> { fps, live, at }
    this.fixedView = OVERLAY ? linkView(location.search) : null;   // this link's own camera
    this.bodyPacer = new BodyPacer();
    this.occlusion = new OcclusionGate();
    this.legFilter = new LegFilter();
    this.torsoFilter = new TorsoFilter();
    this.mic = new Mic();
    this.gate = new MouthGate();
    this.faceGate = new FaceMouthGate();
    this.overlays = 0;

    // Background: server copy first; otherwise the browser's own copy (and share it).
    this.bg = new Background($('bg'));
    const serverBg = preferLocal ? null : await fetchBackground();
    if (serverBg) await this.bg.setFile(serverBg, !OVERLAY).catch(() => {});
    else if (!OVERLAY) {
      const local = await loadBackgroundFile();
      if (local) { await this.bg.setFile(local, false).catch(() => {}); uploadBackground(local).catch(() => {}); }
    }
    // Skin: same idea.
    if (server?.skin) {
      try { this.skin = await skinFromDataURL(server.skin); if (!OVERLAY) storeSkin(server.skin); } catch { this.skin = null; }
    }
    this.skin ||= (OVERLAY ? null : await storedSkin()) || defaultSkin();
    // Cape: same idea (null = no cape).
    this.cape = server && 'cape' in server ? (server.cape && await capeFromDataURL(server.cape))
      : (OVERLAY ? null : await storedCape());
    if (!OVERLAY && server && 'cape' in server) storeCape(this.cape?.dataURL ?? null);
    if (facesOutdated(this.settings.face)) this.regenerateFaces(true);
    if (!OVERLAY) { this.editor = new FaceEditor(this); this.studio = new FaceStudio(this); this.capePicker = new CapePicker(this); }
    this.rebuildModel();
    // The animated eyes are fitted to the skin the app starts with (a no-op once fitted, or made by hand).
    this.fitDesignedFace();
    await this.applyItems();
    this.applyLighting();
    this.applyScene();
    this.stage.setCamera(this.fixedView || this.settings.scene.camera || CAMERA_PRESETS.upper);

    this.link = new Link(OVERLAY ? 'overlay' : 'control', (m) => this.onLink(m));
    this.last = this.lastRender = this.lastPoseSent = performance.now();
    this.renderCount = 0; this.renderFps = 0; this.fpsT = this.last;
    this.applyPerf();
    this.stage.renderer.setAnimationLoop(PERF_PROBE ? () => {
      const t0 = performance.now();
      this.frame();
      window.__perf.push(performance.now() - t0);
      if (window.__perf.length > 600) window.__perf.shift();
    } : () => this.frame());
    if (OVERLAY) this.reportOverlay();
    if (OVERLAY) return;   // the overlay only draws what the control page sends

    this.stage.controls.addEventListener('start', () => {   // dragging the camera takes it back from follow mode
      if (this.settings.scene.follow) { this.settings.scene.follow = false; this.followCtrl?.updateDisplay(); }
    });
    this.stage.controls.addEventListener('end', () => { this.settings.scene.camera = this.stage.getCamera(); this.save(); });
    this.stage.controls.addEventListener('change', () => {
      if (this.settings.scene.follow) return;   // overlays follow the head themselves
      const now = performance.now();
      if (this.overlays && now - (this._camSent || 0) > 40) { this._camSent = now; this.link.send({ type: 'camera', camera: this.stage.getCamera() }); }
    });
    this.gui = buildGui(this);
    this.gui.domElement.id = 'advanced-panel';
    this.home = buildHome(this);
    this.showAdvanced(false);   // the home screen covers the basics; everything else is behind "Avançado"
    this.setupInput();
    this.syncHotkeys();
    this.syncChat();
    window.desktop?.onHotkey?.((id) => this.hotkey(id));
    this.setupBackgroundTicks();
    // Desktop app: it says when the window is minimised, in the tray or behind a game.
    window.desktop?.onRenderMode?.((m) => this.setRenderMode(m));
    this.status('Pronto. Ligue a câmera na tela Início.', 'warn');
    if (preferLocal) this.pushState();

    // Load the tracking model in the background so the page appears immediately.
    this.tracker.delegatePref = this.processorChoice();
    this.tracker.onWorkerLost = () => this.toast('O rastreamento travou e foi reiniciado no modo principal', true);
    this.trackerReady = this.tracker.init().then(() => this.applyArms()).catch((e) => { console.error(e); this.status(`Face tracking failed to load: ${e.message}`, 'err'); throw e; });
    // A saved hand item loads its detector once tracking is up, off the trackerReady chain: the hand
    // model is optional and must never stop the camera if it fails to load.
    this.trackerReady.then(() => this.tracker.setHands(!!this.settings.items.hand)).catch(() => {});
    // Turn the webcam/mic back on if they were on last time.
    if (this.settings.tracking.autoStart || new URLSearchParams(location.search).has('autostart')) this.startCamera();
    if (this.settings.audio.autoStart) this.startMic();
  }

  // ---------------------------------------------------------------- OBS link
  onLink(m) {
    if (!this.overlay) {
      if (m.type === 'open') this.pushState(true);              // (re)connected: make sure the server is current
      if (m.type === 'overlays') { this.overlays = m.count; this.obsStatus?.(); this.home?.refresh(); }
      if (m.type === 'closed') { this.overlays = 0; this.overlayStats.clear(); this.obsStatus?.(); this.home?.refresh(); }
      if (m.type === 'streamlabs') { this.streamlabs = m.status; this.home?.refresh(); }
      if (m.type === 'action') this.hotkey(actionId(m.name));
      if (m.type === 'alert') this.reactions.push(m.alert, this.settings);
      if (m.type === 'overlay-status') this.overlayStats.set(m.id, { fps: m.fps, live: m.live, at: performance.now() });
      return;
    }
    switch (m.type) {
      case 'open':
        // Catch up on anything that changed while disconnected.
        this.queue(async () => { const st = await fetchState(); if (st) await this.applyRemoteState(st); await this.refreshRemoteBackground(); });
        break;
      case 'state': this.queue(() => this.applyRemoteState(m.state)); break;
      case 'background': this.queue(() => this.refreshRemoteBackground()); break;
      case 'camera': if (!this.fixedView) this.stage.setCamera(m.camera); break;
      case 'pose': this.remotePose = m; this.poseBuffer.push(m, performance.now()); break;
    }
  }
  /** Overlay: tell the app every 2 s how fast this is drawing and whether the stream is on (null: it can't tell). */
  reportOverlay() {
    let live = null;
    // window.obsstudio is there in OBS and Streamlabs' browser sources.
    window.obsstudio?.getStatus?.((s) => { if (typeof s?.streaming === 'boolean') live = s.streaming; });
    window.addEventListener('obsStreamingStarted', () => { live = true; });
    window.addEventListener('obsStreamingStopped', () => { live = false; });
    let last = performance.now();
    this.drawn = 0;
    setInterval(() => {
      const now = performance.now();
      this.link.send({ type: 'overlay-status', fps: this.drawn * 1000 / (now - last), live });
      this.drawn = 0; last = now;
    }, 2000);
  }
  /** Control page: what the overlays last said. { fps: the fastest one's, live }. */
  overlayReport() {
    const now = performance.now();
    let fps = 0, live = null;
    for (const [id, s] of this.overlayStats) {
      if (now - s.at > 6000) { this.overlayStats.delete(id); continue; }
      fps = Math.max(fps, s.fps);
      if (s.live !== null) live = live || s.live;
    }
    return { fps, live };
  }
  queue(fn) { this._q = (this._q || Promise.resolve()).then(fn).catch((e) => console.warn(e)); }

  async applyRemoteState(state) {
    if (!state?.settings) return;
    const next = mergeImported(state.settings);
    let skinChanged = false, capeChanged = false;
    if (state.skin && state.skin !== this.skin?.dataURL) {
      try { this.skin = await skinFromDataURL(state.skin); skinChanged = true; } catch (e) { console.warn('Ignored a skin that is not a PNG skin', e); }
    }
    if ('cape' in state && (state.cape || null) !== (this.cape?.dataURL ?? null)) {
      this.cape = state.cape ? await capeFromDataURL(state.cape) : null;
      capeChanged = true;
    }
    const key = (s) => JSON.stringify([s.model, s.face, s.skin.arms]);
    const rebuild = skinChanged || key(next) !== key(this.settings);
    const camChanged = JSON.stringify(next.scene.camera) !== JSON.stringify(this.settings.scene.camera);
    this.settings = next;
    if (rebuild) this.rebuildModel(); else { this.avatar.settings = next; if (capeChanged) this.avatar.setCape(this.cape); }
    await this.applyItems();
    this.applyLighting(); this.applyScene(); this.applyPerf();
    if (camChanged && next.scene.camera && !this.fixedView) this.stage.setCamera(next.scene.camera);
  }

  async refreshRemoteBackground() {
    const blob = await fetchBackground();
    if (blob) await this.bg.setFile(blob, false); else await this.bg.clearFile();
    this.applyScene();
  }

  /** Send settings + skin to the server (saved there and passed to OBS overlays). */
  pushState(now = false) {
    if (this.overlay || !this.link) return;
    clearTimeout(this._pushT);
    const go = () => this.link.send({ type: 'state', state: { settings: this.settings, skin: this.skin.dataURL, cape: this.cape?.dataURL ?? null } });
    if (now) go(); else this._pushT = setTimeout(go, 250);
  }

  /** The OBS overlay URL, and copying it (or one with its own camera, see linkView). */
  get overlayUrl() { return `${location.origin}/overlay`; }
  copyOverlayUrl(url = this.overlayUrl) { return this.copyLink(url, 'No Streamlabs, adicione uma fonte Navegador e cole.'); }
  async copyLink(url, next) {
    try {
      if (window.desktop?.copyOverlayUrl) await window.desktop.copyOverlayUrl(url);
      else await navigator.clipboard.writeText(url);
      this.toast(`Link copiado: ${url}. ${next}`);
    }
    catch { prompt(`Copie este link. ${next}`, url); }
  }

  /**
   * What the control window draws: 'full' (display rate), 'slow' (about 10 fps, e.g. a game
   * has focus) or 'off' (hidden, minimised, in the tray). Tracking and streaming to the
   * overlay never stop; the overlay in OBS/Streamlabs is what goes on stream.
   */
  get renderMode() { return document.hidden ? 'off' : (this._renderMode || 'full'); }
  setRenderMode(mode) {
    this._renderMode = mode;
    this.updateTicker?.();
  }

  /**
   * Browsers stop animation frames when the window is minimised or covered (e.g. by OBS).
   * A worker timer keeps tracking and sending poses to OBS while nothing is being drawn.
   */
  setupBackgroundTicks() {
    const src = 'let t=null;onmessage=(e)=>{clearInterval(t);if(e.data>0)t=setInterval(()=>postMessage(0),e.data);};';
    this.ticker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    this.ticker.onmessage = () => {
      if (this.renderMode !== 'off') return;
      this.trackTick(performance.now());
      this.renderFps = 0;
    };
    this.updateTicker = () => this.ticker.postMessage(this.renderMode === 'off' ? 1000 / 30 : 0);
    document.addEventListener('visibilitychange', this.updateTicker);
    this.updateTicker();
  }

  /** Tracking, filtering, mouth and streaming to overlays. Returns the pose to draw. */
  trackTick(now) {
    const drawing = this.renderMode !== 'off';
    const dt = Math.min(0.1, (now - (this.lastTrack ?? now)) / 1000);
    this.lastTrack = now;
    this.tracker.onlyMine = this.settings.arms.onlyMine;
    if (this.tracker.running && this.tracker.poll()) this.freshTrack = true;
    const fresh = this.freshTrack;
    this.freshTrack = false;
    // A hand over the face (seen by the body tracker) makes the face tracker guess: hold the head.
    const t = this.tracker;
    const cover = t.running && t.bodyOn ? handOverFace(t.landmarks ?? t.lastLandmarks, t.poseImage) : 0;
    const occluded = this.occlusion.update(cover, now);
    let pose = this.filter.update(t.running ? t.raw : null, this.settings, dt, now, t.seq, occluded);
    pose.arms = this.armFilter.update(this.tracker.running ? this.tracker.poseImage : null, this.tracker.poseWorld, this.settings, dt, now, this.tracker.poseT, this.tracker.aspect);
    pose.legs = this.legFilter.update(this.tracker.running ? this.tracker.poseImage : null, this.tracker.poseWorld, this.settings, dt);
    pose.torso = this.torsoFilter.update(this.tracker.running ? this.tracker.poseImage : null, this.tracker.poseWorld, this.settings, dt);
    if (this.tracker.running && this.tracker.bodyOn) {
      // Nothing of the body in view: check for it only a few times a second (see body-pacer.js).
      const { left, right } = pose.arms;   // candidate: maybe an arm; look closer to make sure quickly
      const body = left.seen || right.seen || left.candidate || right.candidate || !!pose.legs?.left?.seen || !!pose.legs?.right?.seen || !!pose.torso?.seen;
      const every = this.bodyPacer.update(now, body, Math.max(1, this.settings.perf.bodyEvery | 0));
      if (every !== this.tracker.bodyEvery) this.tracker.bodyEvery = every;
    }
    if (this.tracker.running) {
      const seen = !!this.tracker.raw;
      const armsTxt = this.settings.arms.enabled
        ? ` · braços: ${[pose.arms.left.seen && 'E', pose.arms.right.seen && 'D'].filter(Boolean).join(' ') || 'fora da imagem'}` : '';
      const cam = this.tracker.cameraFps;
      const camTxt = cam ? ` (câmera: ${cam.toFixed(0)} fps)` : '';
      const msg = pose.occluded ? 'Mão na frente do rosto: segurando a cabeça até ela sair'
        : seen ? `Rastreando · ${this.tracker.fps.toFixed(0)} fps${camTxt}${armsTxt}`
        : pose.lost ? 'Rosto perdido: segurando a última pose até ele voltar' : 'Nenhum rosto encontrado. Confira a luz e olhe para a câmera.';
      this.status(msg, seen ? 'ok' : 'warn', true);
      if (fresh && drawing) this.drawPreview(pose);
    }
    this.updateMouth(pose, now, dt);
    pose = this.autoBlink(pose, now);
    this.reactions.update(now, this.settings);
    const nap = this.awayWatch.update(now, { tracking: this.tracker.running, seen: !!this.tracker.raw, away: this.away, after: this.settings.stream.awayAfter });
    if (nap) this.setAway(nap === 'sleep');
    pose = this.poses.apply(pose, this.settings, dt);
    if (this.shownPose !== this.poses.active) this.poseChanged();   // some poses end by themselves
    const asleep = this.poses.active === AWAY.id;
    if (this.settings.audio.mouthOff || asleep) pose = { ...pose, mouthLevel: 0, talk: 0 };
    const forced = this.editor.previewState();
    if (forced) pose = { ...pose, blinkR: forced.eyeR, blinkL: forced.eyeL, mouthLevel: forced.mouth, gaze: forced.gaze || 0, talk: 0 };
    pose = this.studio.apply(pose);   // the Face designer's test sliders, while it is open
    // Open/closed hands (only while a hand item is chosen) show or hide the hand item.
    const hands = this.settings.items.hand
      ? this.handTracker.update(this.tracker.running && this.tracker.handsOn ? this.tracker.handsImage : null, this.tracker.poseImage, this.settings, now / 1000)
      : NO_HANDS;
    pose.hands = { left: { ...hands.left }, right: { ...hands.right } };
    for (const side of ['left', 'right']) {
      const f = this.forcedHand[side];
      if (f && now < f.until) pose.hands[side] = { closed: f.closed, seen: true };
      this.rig.setHand(side, pose.hands[side].closed);
    }
    pose.bubble = this.reactions.text(this.settings) || (asleep ? this.settings.stream.awayText : '');
    // Stream the pose to OBS overlays (at most ~60 times a second).
    if (this.overlays && now - this.lastPoseSent > 15) { this.lastPoseSent = now; this.link.send(packPose(pose, now)); }
    this.followCamera(pose);
    return (this.pose = pose);
  }

  frame() {
    const now = performance.now();
    if (this.overlay) return this.overlayFrame(now);
    this.frameStart = now;
    const mode = this.renderMode;
    if (mode === 'off') return;   // the ticker tracks; nobody can see this window
    // Tracking runs every display frame, so no webcam frames are missed even when drawing is capped.
    const pose = this.trackTick(now);
    const cap = mode === 'slow' ? Math.min(this.settings.perf.maxFps || 10, 10) : this.settings.perf.maxFps;
    if (cap) {
      const next = capFrame(now, this.lastRender, 1000 / cap);
      if (next === null) return;
      this.lastRender = next;
    }
    this.avatar.update(pose, this.settings);
    this.avatar.updateNametag(this.stage.camera, this.settings);
    this.bubble.update(pose.bubble, this.avatar.groups.head, this.stage.camera);
    this.stage.render();
    this.studio.draw();   // the Face designer's preview, while it is open
    // Main-thread cost of a drawn frame (tracking poll + filters + model + render calls), smoothed.
    this.frameMs = (this.frameMs ?? 0) + (performance.now() - this.frameStart - (this.frameMs ?? 0)) * 0.1;
    this.countFps(now);
  }

  /** OBS overlay: animate the model from the latest pose the control page sent. */
  overlayFrame(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    // Drawn a little behind real time, between two received poses: even when they arrive unevenly.
    const r = this.poseBuffer.sample(now);
    const p = (this._rp ||= {
      headYaw: 0, headPitch: 0, headRoll: 0, lean: 0, blinkL: false, blinkR: false, mouthLevel: 0, gaze: 0, talk: 0, t: 0,
      arms: { left: { q: new THREE.Quaternion(), qe: new THREE.Quaternion(), w: 0, seen: false }, right: { q: new THREE.Quaternion(), qe: new THREE.Quaternion(), w: 0, seen: false } },
      legs: { left: { q: new THREE.Quaternion(), qk: new THREE.Quaternion(), w: 0, seen: false }, right: { q: new THREE.Quaternion(), qk: new THREE.Quaternion(), w: 0, seen: false } },
      torso: { q: new THREE.Quaternion(), w: 0, seen: false },
    });
    p.t += dt;
    if (r) {
      p.bubble = r.bubble; p.eyes = r.eyes;
      for (const k of ['headYaw', 'headPitch', 'headRoll', 'lean', 'blinkL', 'blinkR', 'mouthLevel', 'gaze', 'gazeX', 'gazeY', 'lidL', 'lidR', 'eyesTracked', 'browL', 'browR', 'browTiltL', 'browTiltR', 'smile', 'talk']) p[k] = r[k] ?? 0;
      this.rig.setHand('left', !!r.hands?.left.closed);
      this.rig.setHand('right', !!r.hands?.right.closed);
      for (const side of ['left', 'right']) {
        const src = r.arms?.[side], dst = p.arms[side];
        if (!src) { dst.w = 0; continue; }
        dst.q.fromArray(src.q); dst.qe.fromArray(src.qe); dst.w = src.w; dst.seen = src.seen;
      }
      for (const side of ['left', 'right']) {
        const src = r.legs?.[side], dst = p.legs[side];
        if (!src) { dst.w = 0; continue; }
        dst.q.fromArray(src.q); dst.qk.fromArray(src.qk); dst.w = src.w; dst.seen = src.seen;
      }
      if (r.torso?.q) { p.torso.q.fromArray(r.torso.q); p.torso.w = r.torso.w ?? 0; p.torso.seen = !!r.torso.seen; }
      else { p.torso.w = 0; p.torso.seen = false; }
      const b = r.body;
      p.body = b ? { x: b.x, y: b.y, yaw: b.yaw, pitch: b.pitch, q: (p.body?.q || new THREE.Quaternion()).fromArray(b.q) } : null;
    }
    this.followCamera(p);
    this.avatar.update(p, this.settings);
    this.avatar.updateNametag(this.stage.camera, this.settings);
    this.bubble.update(p.bubble || '', this.avatar.groups.head, this.stage.camera);
    this.stage.render();
    this.drawn++;
  }

  countFps(now) {
    this.renderCount++;
    if (now - this.fpsT < 500) return;
    this.renderFps = (this.renderCount * 1000) / (now - this.fpsT);
    this.renderCount = 0; this.fpsT = now;
    const el = $('fps');
    if (!this.settings.perf.showFps) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    const t = this.tracker, cam = t.cameraInfo;
    const parts = [`Desenho <b>${this.renderFps.toFixed(0)}</b> fps`, `Quadro ${(this.frameMs ?? 0).toFixed(1)} ms`];
    if (t.running) {
      parts.push(`Rastreio <b>${t.fps.toFixed(0)}</b> fps`);
      if (cam) parts.push(`Webcam ${cam.width}×${cam.height} a ${Math.round(cam.fps)}`);
      parts.push(`Rosto ${t.faceMs.toFixed(1)} ms` + (t.bodyOn ? ` · Corpo ${t.poseMs.toFixed(1)} ms` : '') + (t.handsOn ? ` · Mãos ${t.handsMs.toFixed(1)} ms` : ''));
      parts.push(`${t.mode === 'worker' ? 'Em segundo plano' : 'Na janela principal'} (${t.delegate || 'GPU'}) · Descartados ${t.dropped.toFixed(0)}/s`);
    }
    if (this.overlays) parts.push(`Overlays ${this.overlays}`);
    el.innerHTML = parts.join('<span class="sep">|</span>');
  }

  /** The processor to start tracking on: the user's pick, or on "auto" the one measured as faster. */
  processorChoice() {
    const p = this.settings.perf;
    return p.delegate === 'auto' ? (p.autoDelegate || 'auto') : p.delegate;
  }

  /** The processor setting changed: switch now, without a reload. Picking "auto" measures again. */
  async applyDelegate() {
    await this.trackerReady;        // switching before tracking has started would race its own start
    const p = this.settings.perf;
    if (p.delegate === 'auto') {
      p.autoDelegate = null; this.save();
      if (this.tracker.running) return this.autoDelegate();
    }
    return this.tracker.switchDelegate(this.processorChoice());
  }

  /**
   * On "auto", run tracking on the GPU and then on the CPU for a couple of seconds each, keep the
   * faster (the CPU unless the GPU is clearly faster) and remember it. Runs once; needs the camera.
   */
  async autoDelegate() {
    const p = this.settings.perf, t = this.tracker;
    if (p.delegate !== 'auto' || p.autoDelegate || this._benching || !t.running) return;
    this._benching = true;
    this.toast('Medindo se o rastreio fica mais rápido na placa de vídeo ou no processador. O avatar pode parar por um instante.');
    const fast = new URLSearchParams(location.search).has('benchfast');   // test hook: shorter runs
    const [skip, take, limit] = fast ? [3, 8, 20000] : [20, 60, 30000];
    const costs = {};
    try {
      for (const d of ['GPU', 'CPU']) {
        if (p.delegate !== 'auto' || !t.running) return;
        await t.switchDelegate(d);
        const ran = t.delegate === d;   // false: the GPU isn't available here
        costs[d] = ran ? await this.measureTracking(skip, take, limit) : null;
        // Cut short (camera stopped, setting changed, no frames): save nothing and measure again next time.
        if (p.delegate !== 'auto' || !t.running || (ran && costs[d] === null)) return;
      }
      const pick = pickDelegate(costs);
      if (p.delegate !== 'auto' || !pick) return;
      p.autoDelegate = pick; this.save();
      if (t.delegate !== pick) await t.switchDelegate(pick);
      console.info('Tracking processor measured (ms per frame):', costs, '->', pick);
    } finally { this._benching = false; }
  }

  /** Average tracking cost per frame over the next `take` results, after skipping `skip` warm-up ones. */
  measureTracking(skip, take, limit) {
    const t = this.tracker;
    return new Promise((resolve) => {
      const rows = [];
      let seen = 0;
      const done = (v) => { clearTimeout(timer); if (t.onSample === onSample) t.onSample = null; resolve(v); };
      const timer = setTimeout(() => done(null), limit);
      const onSample = (r) => {
        // Frames that arrive while a model still loads would leave that model's cost out.
        if (r.error || t.loadPause.active(performance.now()) || ++seen <= skip) return;
        rows.push(r);
        if (rows.length >= take) {
          const every = Math.max(1, this.settings.perf.bodyEvery | 0);   // the chosen rate, not the idle one
          done(costOf(rows, { bodyOn: t.bodyOn, handsOn: t.handsOn, bodyEvery: every, handEvery: Math.max(3, every) }));
        }
      };
      t.onSample = onSample;
    });
  }

  /** Apply the Performance settings that don't need a restart. */
  applyPerf() {
    const p = this.settings.perf;
    this.stage.setRenderScale(p.renderScale);
    this.tracker.bodyEvery = Math.max(1, p.bodyEvery | 0);
    if (!p.showFps) $('fps').style.display = 'none';
  }

  /** One click: the cheap options for slower PCs. */
  fastPreset() {
    const s = this.settings;
    Object.assign(s.perf, { bodyEvery: 2, renderScale: 0.75, shadowSize: 1024, showFps: true });
    s.arms.quality = 'lite';
    s.lighting.shadows = false;
    s.tracking.overlay = s.tracking.overlay === 'mesh' ? 'contours' : s.tracking.overlay;
    this.applyPerf(); this.applyLighting(); this.applyArms(); this.save();
    for (const c of this.gui.controllersRecursive()) c.updateDisplay();
    this.toast('Fast preset applied: Lite body tracker, body every 2nd frame, 75% resolution, no shadows');
  }

  // ---------------------------------------------------------------- model / scene
  rebuildModel() {
    this.avatar.cape = this.cape;
    this.avatar.build(this.skin, this.settings);
    this.rig?.reattach();
    this.editor?.refresh();
  }
  /** Re-guess the expression faces from the skin (unless the user has painted their own). */
  regenerateFaces(force = false) {
    const f = this.settings.face;
    if (!force && !f.autoGenerated) return false;
    const designed = f.patches?.designed;   // the face under the designed face is the designer's, not a guess
    f.patches = autoPatches(this.skin, this.settings.model.showOuter);
    if (designed) f.patches.designed = designed;
    f.autoGenerated = true;
    f.autoVersion = AUTO_FACES_VERSION;
    this.avatar.invalidateFaces();   // head is rebuilt on the next frame
    this.save();
    return true;
  }
  /**
   * Fit the designed face to the skin (face-fit.js): its eyes, pupils, eyelids, eyebrows and mouth made
   * from the skin's own, where they are, and the skin's own hidden under them. Only while the design is
   * still a fitted (or the built-in) one, unless force. Returns whether it was fitted.
   */
  fitDesignedFace(force = false) {
    const f = this.settings.face, rig = f.rig;
    if (!force && !rig.autoFit && !isDefaultRig(rig)) return false;
    const fit = fitRig(faceFeatures(this.skin, this.settings.model.showOuter), rig);
    if (!fit) {
      // Eyes this skin doesn't let us read: an automatic face would be someone else's eyes, so the skin's
      // own pixel eyes stay (model.js reads rig.unfitted). A face made by hand is kept and still drawn.
      if (rig.autoFit !== false || isDefaultRig(rig)) { rig.unfitted = true; this.avatar.invalidateFaces(); this.save(); }
      if (force) this.toast('Não encontrei os olhos desta skin. Monte o rosto à mão no editor do rosto.', true);
      return false;
    }
    for (const k of Object.keys(rig)) delete rig[k];
    Object.assign(rig, fit.rig);   // in place: the menu's checkboxes are bound to this object
    (f.patches ||= {}).designed = fit.patch;
    (f.layers ||= {}).designed = 'auto';
    rigEdits.n++;
    this.avatar.invalidateFaces();
    this.rigCtrls?.forEach((c) => c.updateDisplay());
    this.save();
    return true;
  }

  /** The designed eyes or mouth were switched (part: 'useEyes' | 'useMouth'): a first use fits them to the skin. */
  designedFaceToggled() {
    const rig = this.settings.face.rig;
    if (rig.useEyes || rig.useMouth) this.fitDesignedFace();
    this.avatar.invalidateFaces();
    this.save();
  }

  applyLighting() { this.stage.applyLighting(this.settings); }
  applyScene() {
    // In OBS the background is usually transparent so the model sits on top of your scene.
    const s = this.settings;
    // ?green: the output window, captured as a window, where green + Chroma Key is reliable and transparency isn't.
    const green = new URLSearchParams(location.search).has('green');
    const eff = this.overlay && s.obs.transparent ? { ...s, scene: { ...s.scene, background: green ? 'green' : 'transparent' } } : s;
    this.stage.applyScene(eff);
    this.bg?.apply(eff.scene);
    if (this.overlay) { this.stage.controls.enabled = false; return; }
    const tr = this.settings.tracking, pv = $('preview');
    pv.style.display = this.tracker?.running && tr.showPreview ? 'block' : 'none';
    pv.classList.toggle('mirror', tr.mirror);
    pv.classList.toggle('keep', tr.previewOnStream);
    pv.style.width = { small: '220px', medium: '320px', large: '440px' }[tr.previewSize] || '320px';
    if (this.tracker && !tr.showPreview) $('overlay').getContext('2d').clearRect(0, 0, 1e4, 1e4);
  }
  setView(name) {
    this.stage.setCamera(CAMERA_PRESETS[name]);
    this.settings.scene.camera = this.stage.getCamera();
    if (this.settings.scene.follow) this.anchorFollow({});   // presets are framed for a head facing forward
    this.save();
  }
  /** The head pivot in the world, and the turn of the face (yaw and pitch, no roll or talking nod). */
  headFrame(pose) {
    const head = this.avatar.groups.head;
    head.updateWorldMatrix(true, false);
    // Without what a preset pose adds: the camera follows you, not the dancing.
    const b = pose.body, pivot = head.getWorldPosition(new THREE.Vector3());
    if (!b) return { pivot, q: headTurn(pose) };
    const k = this.avatar.root.scale.x;
    pivot.x -= b.x * k; pivot.y -= b.y * k;
    return { pivot, q: headTurn({ ...pose, headYaw: pose.headYaw - b.yaw, headPitch: pose.headPitch - b.pitch }) };
  }
  /** Camera follow: remember where the camera is relative to the head now, as if facing forward. */
  anchorFollow(pose = this.pose || {}) {
    const { pivot, q } = this.headFrame(pose);
    this.settings.scene.followView = anchorView(this.stage.camera.position, this.stage.controls.target, pivot, q);
  }
  /** Camera follow: keep the camera's place relative to the head, so it turns as you turn. */
  followCamera(pose) {
    const sc = this.settings.scene, v = sc.followView;
    if (!sc.follow || !v || this.fixedView) return;
    const { pivot, q } = this.headFrame(pose);
    placeView(v, pivot, q, this.stage.camera.position, this.stage.controls.target);
  }

  /** Auto-blink: a quick blink every 2–6 s, on top of tracked blinks. Returns a copy (pose is the filter's state). */
  autoBlink(pose, now) {
    if (!this.settings.tracking.autoBlink) return pose;
    const next = () => now + 2000 + Math.random() * 4000;
    this._blinkAt ||= next();
    if (now < this._blinkAt) return pose;
    if (now > this._blinkAt + 150) { this._blinkAt = next(); return pose; }
    return { ...pose, blinkL: true, blinkR: true };
  }

  /** Preset poses: a key or the panel button plays one; again stops it early. */
  togglePose(id) {
    this.reactions.release();
    this.poses.toggle(id);
    this.poseChanged();
  }

  /** "Já volto": asleep now, or as soon as the reaction on screen ends. */
  get away() { return this.poses.active === AWAY.id || (!!this.reactions.now?.pose && this.reactions.now.before === AWAY.id); }
  setAway(on) {
    const r = this.reactions.now;
    if (r?.pose) r.before = on ? AWAY.id : null;   // let the reaction finish
    else this.poses.set(on ? AWAY.id : null);
    this.poseChanged();
  }

  /** A viewer asked for a pose: never over a reaction, another pose or your nap. */
  chatPose(id) {
    if (this.poses.active || this.reactions.now || this.reactions.queue.length) return false;
    this.poses.set(id);
    this.poseChanged();
    return true;
  }
  syncChat() { this.chat.set(this.settings.stream.chatChannel, this.settings.stream.chatWait); }

  /** Something asked for by keyboard or a link: a pose id, 'away' or 'calibrate'. */
  hotkey(id) {
    if (id === 'calibrate') this.calibrate();
    else if (id === AWAY.id) this.setAway(!this.away);
    else if (POSES.some((p) => p.id === id)) this.togglePose(id);
  }

  /** Desktop app: Ctrl+Alt+key for every pose key, B and C, also while a game has focus. */
  syncHotkeys() {
    if (!window.desktop?.setHotkeys) return;
    const { globalKeys } = this.settings.stream, poses = this.settings.poses.keys;
    const keys = { c: 'calibrate', b: AWAY.id };
    for (const p of POSES) if (poses[p.id]) keys[poses[p.id]] = p.id;
    const want = globalKeys ? Object.entries(keys) : [], sig = JSON.stringify(want);
    if (sig === this._hotkeys) return;
    this._hotkeys = sig;
    window.desktop.setHotkeys(want).then((failed) => {
      if (failed.length) this.toast(`Outro programa já usa, ou o Windows não aceita: ${failed.map((k) => `Ctrl+Alt+${k.toUpperCase()}`).join(', ')}`, true);
    }).catch((e) => console.warn(e));
  }

  /** Show on the buttons which pose is on. */
  poseChanged() {
    this.shownPose = this.poses.active;
    this.updatePoseButtons?.();
    this.homePoses?.();
  }

  /** Build or update the accessories and hand item from settings.items. */
  async applyItems() {
    await this.rig.apply(this.settings.items);
    if (!this.overlay) {
      const on = !!this.settings.items.hand;
      if (!on) this.handTracker.reset();
      this.trackerReady?.then(() => this.tracker.setHands(on)).catch(() => {});
    }
    this.save();
  }

  save() {
    if (this.overlay) return;
    saveSettings(this.settings);
    this.pushState();
    this.syncHotkeys();
    this.syncChat();
    $('preview').classList.toggle('mirror', this.settings.tracking.mirror);
  }

  // ---------------------------------------------------------------- skins
  setSkin(skin, label) {
    this.skin = skin;
    storeSkin(skin.dataURL);
    const regenerated = this.regenerateFaces();
    this.fitDesignedFace();   // a fitted designed face follows the new skin; a hand-made one stays
    this.rebuildModel();
    this.save();
    this.toast(`${label} loaded${skin.slim ? ' (slim arms detected)' : ''}${regenerated ? '' : '. Your painted faces were kept (Auto-generate in the face editor redoes them)'}`);
  }
  pickSkinFile() { $('file-skin').click(); }

  // ---------------------------------------------------------------- capes
  /** cape: prepareCape() result or null. id: 'none' | 'custom' | official texture hash. */
  setCape(cape, id, name) {
    this.cape = cape;
    Object.assign(this.settings.cape, { id: cape ? id : 'none', name: cape ? name : '', show: cape ? true : this.settings.cape.show });
    storeCape(cape?.dataURL ?? null);
    this.avatar.setCape(cape);
    this.save(); this.refreshGui();
    this.capePicker?.refresh();
    this.toast(cape ? `Cape: ${name}` : 'Cape removed');
  }
  removeCape() { this.setCape(null); }
  pickCapeFile() { $('file-cape').click(); }
  async loadCapeFile(file) {
    try { this.setCape(await capeFromFile(file), 'custom', file.name.replace(/\.png$/i, '')); } catch (e) { this.toast(e.message, true); }
  }
  async useOfficialCape(entry) {
    try { this.setCape(await capeFromHash(entry.hash), entry.hash, entry.name); }
    catch { this.toast(`Couldn't download the ${entry.name} cape. Is this PC online?`, true); }
  }

  // ---------------------------------------------------------------- background image
  pickBackgroundFile() { $('file-bg').click(); }
  async setBackgroundFile(file) {
    try {
      await this.bg.setFile(file);
      uploadBackground(file).catch((e) => this.toast(`OBS won't get this background: ${e.message}`, true));
      this.settings.scene.background = 'image';
      this.applyScene(); this.save(); this.refreshGui();
      this.toast(`Background set to ${file.name || 'image'}`);
    } catch (e) { this.toast(`Could not use that background: ${e.message}`, true); }
  }
  useBackgroundUrl() {
    const url = this.settings.scene.bgUrl.trim();
    if (!/^https?:\/\//i.test(url) && !url.startsWith('data:image')) return this.toast('Paste a link starting with http:// or https://', true);
    // A URL only takes effect when there's no uploaded file, so drop the file.
    deleteBackground();
    this.bg.clearFile().then(() => {
      this.settings.scene.background = 'image';
      this.applyScene(); this.save(); this.refreshGui();
      this.toast('Background set from link');
    });
  }
  async removeBackground() {
    await this.bg.clearFile();
    await deleteBackground();
    this.settings.scene.bgUrl = '';
    this.settings.scene.background = 'color';
    this.applyScene(); this.save(); this.refreshGui();
    this.toast('Background image removed');
  }
  /** Show or hide the full settings panel (lil-gui). */
  showAdvanced(visible) {
    this.advancedVisible = visible;
    if (visible) this.gui.show(); else this.gui.hide();
    this.home?.refresh();
  }
  refreshGui() { for (const c of this.gui?.controllersRecursive() ?? []) c.updateDisplay(); }

  /** Dropped/picked image: a skin if it has skin dimensions, otherwise a background. */
  async loadImageFile(file) {
    if (file.name.endsWith('.json')) return this.applyImported(file);
    if (file.type.startsWith('video/')) return this.setBackgroundFile(file);
    try { this.setSkin(await skinFromFile(file), file.name); }
    catch (e) {
      if (/Not a Minecraft skin/.test(e.message)) {
        // Cape-only formats (46×22, 22×17) aren't skins; 64×32 capes need the cape button.
        if (file.type === 'image/png') try { return this.setCape(await capeFromFile(file), 'custom', file.name.replace(/\.png$/i, '')); } catch {}
        return this.setBackgroundFile(file);
      }
      this.toast(e.message, true);
    }
  }
  async loadSkinFile(file) {
    try { this.setSkin(await skinFromFile(file), file.name); } catch (e) { this.toast(e.message, true); }
  }
  async loadUsername() {
    const name = this.settings.skin.username;
    if (!name) return this.toast('Type a username first', true);
    try { this.setSkin(await skinFromUsername(name), `${name}'s skin`); this.save(); } catch (e) { this.toast(e.message, true); }
  }
  resetSkin() { clearStoredSkin(); this.skin = defaultSkin(); this.regenerateFaces(); this.fitDesignedFace(); this.rebuildModel(); this.save(); this.toast('Using built-in skin'); }

  // ---------------------------------------------------------------- webcam
  async toggleCamera() { if (this.tracker.running) this.stopCamera(); else this.startCamera(); }
  async startCamera() {
    try {
      this.status('Ligando a câmera…', 'warn');
      await this.trackerReady;
      const p = this.settings.perf;
      await this.tracker.start(this.settings.tracking.deviceId, { fps: p.cameraFps, res: p.cameraRes });
      const cam = this.tracker.cameraInfo;
      if (cam && p.cameraFps > 30 && cam.fps && cam.fps < p.cameraFps - 1) {
        this.toast(`Your webcam is running at ${Math.round(cam.fps)} fps. It doesn't offer ${p.cameraFps} fps at this resolution`);
      }
      this.camButton.name('■ Stop webcam');
      this.settings.tracking.autoStart = true; this.save();
      this.applyScene();
      // First run on "auto": measure both processors once the camera has settled. (Skipped under
      // automation, where it would reshuffle the tracker mid-test; the tests call autoDelegate() directly.)
      if (this.settings.perf.delegate === 'auto' && !this.settings.perf.autoDelegate && !navigator.webdriver) {
        clearTimeout(this._benchTimer);
        this._benchTimer = setTimeout(() => this.autoDelegate().catch((e) => console.error('Measuring the tracking processor failed', e)), 4000);
      }
      const cams = await FaceTracker.cameras();
      const opts = { 'Default camera': '' };
      cams.forEach((c, i) => { opts[c.label || `Camera ${i + 1}`] = c.deviceId; });
      this.deviceCtrl.options(opts);
      return true;
    } catch (e) {
      console.error(e);
      const msg = e.name === 'NotAllowedError' ? 'A permissão da câmera foi negada. Libere a câmera e o microfone nas permissões do site.' : `Erro na câmera: ${e.message}`;
      this.status(msg, 'err');
      return false;
    }
  }
  /** The camera was switched off from outside (Windows, another app): keep trying to get it back. */
  async reconnectCamera() {
    if (this.reconnecting) return;
    this.reconnecting = true;
    this.tracker.stop();
    this.toast('The webcam was switched off by Windows or another app. Reconnecting…', true);
    while (this.settings.tracking.autoStart && !this.tracker.running) {
      await new Promise((r) => setTimeout(r, 2000));
      if (!this.settings.tracking.autoStart || this.tracker.running) break;   // stopped or restarted by hand
      if (await this.startCamera()) { this.toast('Webcam reconnected'); break; }
    }
    this.reconnecting = false;
  }
  stopCamera() {
    this.tracker.stop();
    this.filter.reset();
    this.armFilter.reset();
    this.legFilter.reset();
    this.torsoFilter.reset();
    this.settings.tracking.autoStart = false; this.save();
    this.camButton.name('▶ Start webcam');
    this.applyScene();
    this.status('Câmera desligada', 'warn');
  }
  // ---------------------------------------------------------------- microphone
  toggleMic() { if (this.mic.running) this.stopMic(); else this.startMic(); }
  async startMic() {
    try {
      const a = this.settings.audio;
      await this.mic.start(a.deviceId, a.noiseSuppression);
      a.autoStart = true; this.save();
      this.micButton.name('■ Stop microphone');
      this.applyScene();
      const mics = await Mic.devices();
      const opts = { 'Default microphone': '' };
      mics.forEach((m, i) => { opts[m.label || `Microphone ${i + 1}`] = m.deviceId; });
      this.micDeviceCtrl.options(opts);
      if (this.mic.suspended) this.toast('Click anywhere on the page to switch the mic on');
    } catch (e) {
      console.error(e);
      this.toast(e.name === 'NotAllowedError' ? 'Microphone permission was denied. Allow it in the address bar.' : `Microphone error: ${e.message}`, true);
    }
  }
  stopMic() {
    this.mic.stop();
    this.settings.audio.autoStart = false; this.save();
    this.micButton.name('▶ Start microphone');
    this.applyScene();
  }
  /** Mouth level from the mic, the face tracker, or a combination of the two. */
  updateMouth(pose, now, dt) {
    const a = this.settings.audio;
    const micOn = this.mic.running && !this.mic.suspended;
    const faceOn = this.tracker.running && !!this.tracker.raw && !pose.occluded;   // a face is actually visible (and not covered)
    const mic = micOn ? this.gate.update(this.mic.levelDb(), a, now, dt) : 0;
    const face = faceOn ? this.faceGate.update(this.tracker.raw.jaw, a, now, dt) : 0;
    const micT = micOn ? this.gate.talk : 0, faceT = faceOn ? this.faceGate.talk : 0;
    let level = 0, talk = 0;
    if (a.source === 'mic') { level = mic; talk = micT; }
    else if (a.source === 'face') { level = face; talk = faceT; }
    else if (a.source === 'either') { level = Math.max(mic, face); talk = Math.max(micT, faceT); }
    else if (micOn && faceOn) { level = Math.min(mic, face); talk = Math.min(micT, faceT); }   // both must agree
    else { level = micOn ? mic : face; talk = micOn ? micT : faceT; }   // only one available: use it
    pose.mouthLevel = level;
    pose.talk = talk;
    this.drawMouthMeter(level, this.mic.running, this.tracker.running);
  }
  drawMouthMeter(level, micRunning, faceRunning) {
    const a = this.settings.audio, el = $('mic');
    const showMic = micRunning && a.source !== 'face', showFace = faceRunning && a.source !== 'mic';
    el.style.display = showMic || showFace ? 'block' : 'none';
    if (!showMic && !showFace) return;
    const clamp = (v) => `${Math.max(0, Math.min(100, v))}%`;
    const set = (name, show, value, quiet, loud) => {
      const row = el.querySelector(`[data-m="${name}"]`);
      row.style.display = show ? 'flex' : 'none';
      if (!show) return;
      row.querySelector('.fill').style.width = clamp(value);
      row.querySelector('.tick.quiet').style.left = clamp(quiet);
      row.querySelector('.tick.loud').style.left = clamp(loud);
    };
    const db = (v) => ((v + 80) / 80) * 100;
    set('mic', showMic, db(this.gate.db), db(a.quietDb), db(a.loudDb));
    set('face', showFace, this.faceGate.jaw * 100, a.faceQuiet * 100, a.faceLoud * 100);
    const label = this.mic.suspended && showMic ? 'click page to enable mic' : ['closed', 'talking', 'loud'][level];
    if (label !== this._micLabel) { $('mic-state').textContent = label; this._micLabel = label; }
  }

  /** Load / unload the body tracker to match the arm and leg settings. */
  async applyArms() {
    const a = this.settings.arms, l = this.settings.legs || { enabled: false };
    const enabled = a.enabled || l.enabled;
    const quality = a.enabled ? a.quality : (l.quality || 'lite');
    try {
      if (enabled) this.status(`Loading body tracking (${quality})…`, 'warn');
      await this.tracker.setPose(enabled ? quality : null);
      if (!a.enabled) this.armFilter.reset();
      if (!l.enabled) this.legFilter.reset();
      if (!enabled) this.torsoFilter.reset();
      if (enabled && !this.tracker.running) this.status('Pronto. Ligue a câmera na tela Início.', 'warn');
    } catch (e) {
      console.error(e);
      this.toast(`Body tracking failed to load: ${e.message}`, true);
    }
  }

  drawPreview(pose) {
    const tr = this.settings.tracking;
    if (!tr.showPreview) return;
    const t = this.tracker;
    const lost = !t.landmarks;
    drawOverlay($('overlay'), t.video, lost ? t.lastLandmarks : t.landmarks, { style: tr.overlay, lost });
    const armsOn = this.settings.arms.enabled, legsOn = this.settings.legs?.enabled;
    if ((armsOn || legsOn) && tr.overlay !== 'off') {
      drawBody($('overlay'), t.poseImage, {
        minVisibility: Math.min(armsOn ? this.settings.arms.minVisibility : 1, legsOn ? this.settings.legs.minVisibility : 1),
        arms: armsOn ? pose.arms : null, legs: legsOn ? pose.legs : null, mirror: tr.mirror,
      });
    }
    const deg = (r) => `${Math.round((r * 180) / Math.PI)}°`;
    const tag = $('preview-tag');
    const text = !lost
      ? `● rastreando  ·  giro ${deg(pose.headYaw)}  aceno ${deg(pose.headPitch)}  inclinação ${deg(pose.headRoll)}${pose.blinkL || pose.blinkR ? '  ·  piscando' : ''}`
      : pose.lost ? '◌ rosto perdido: segurando a pose' : '◌ sem rosto';
    if (tag.textContent !== text) tag.textContent = text;
    tag.classList.toggle('lost', lost);
  }

  calibrate() {
    const r = this.tracker.raw;
    if (!r) { this.toast('Nenhum rosto encontrado. Olhe para a câmera e tente de novo.', true); return false; }
    // Looking at the camera is the gaze centre too.
    this.settings.tracking.neutral = { yaw: r.yaw, pitch: r.pitch, roll: r.roll, x: r.x, y: r.y, gaze: Number.isFinite(r.gaze) ? r.gaze : 0, gazeY: Number.isFinite(r.gazeY) ? r.gazeY : 0,
      // Each eye alone, for one-eye tracking (accessibility).
      gazeL: r.gazeL ?? null, gazeR: r.gazeR ?? null, gazeYL: r.gazeYL ?? 0, gazeYR: r.gazeYR ?? 0,
      // Your resting eyebrows and mouth, for the designed face.
      browL: r.browL ?? 0, browR: r.browR ?? 0, browTiltL: r.browTiltL ?? 0, browTiltR: r.browTiltR ?? 0, smile: r.smile ?? 0 };
    // Your eyes' resting (open) blink score, so the blink threshold fits your face.
    this.settings.tracking.blinkBase = { L: Math.min(0.6, r.blinkL), R: Math.min(0.6, r.blinkR) };
    this.save();
    this.toast('Calibrado: esta é a sua posição neutra');
    return true;
  }

  // ---------------------------------------------------------------- settings files
  async exportSettings() {
    // 'minecraft-vtuber' is the file format's id, shared with the original project: files move both ways.
    const out = { app: 'minecraft-vtuber', version: 2, settings: this.settings, skin: this.skin.dataURL, cape: this.cape?.dataURL ?? null };
    // Include an uploaded background if it's a reasonable size.
    if (this.bg.blob && this.bg.blob.size <= 20e6) {
      out.background = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.onerror = () => r(undefined); fr.readAsDataURL(this.bg.blob); });   // unreadable: export without it
    }
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'minecraft-vtuber-settings.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  importSettings() { $('file-settings').click(); }
  async applyImported(file) {
    try {
      if (file.size > 30e6) throw new Error('that file is too big');
      const json = JSON.parse(await file.text());
      if (!json || typeof json !== 'object') throw new Error('not a settings file');
      // Only embedded images: a file shouldn't make the app fetch things from elsewhere.
      if (json.skin && !/^data:image\/png;base64,/.test(json.skin)) throw new Error('the skin in this file is not an embedded PNG');
      if (json.background && !/^data:(image|video)\//.test(json.background)) throw new Error('the background in this file is not embedded');
      const skin = json.skin ? await skinFromDataURL(json.skin) : null;
      const cape = json.cape ? await capeFromDataURL(json.cape) : null;
      const bg = json.background ? await (await fetch(json.background)).blob() : null;
      Object.assign(this.settings, mergeImported(json.settings ?? json));
      if (skin) { this.skin = skin; storeSkin(skin.dataURL); }
      if ('cape' in json) storeCape(cape?.dataURL ?? null);
      if (bg) {
        await saveBackgroundFile(bg);
        await uploadBackground(bg).catch(() => {});
      }
      this.saveAndReload();
    } catch (e) { this.toast(`Could not import: ${e.message}`, true); }
  }
  resetAll() {
    if (!confirm('Reset all settings to defaults? (Your skin is kept.)')) return;
    this.settings = DEFAULTS();
    this.saveAndReload();
  }
  saveAndReload() {
    localStorage.setItem('mcvt.settings.v1', JSON.stringify(this.settings));
    sessionStorage.setItem('mcvt.preferLocal', '1');   // this copy is newer than the server's
    location.reload();
  }

  // ---------------------------------------------------------------- input & HUD
  setupInput() {
    $('file-skin').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) this.loadSkinFile(f); e.target.value = ''; });
    $('file-cape').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) this.loadCapeFile(f); e.target.value = ''; });
    $('file-settings').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) this.applyImported(f); e.target.value = ''; });
    $('file-bg').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) this.setBackgroundFile(f); e.target.value = ''; });
    let depth = 0;
    window.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; $('drop').classList.add('show'); });
    window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('drop').classList.remove('show'); } });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault(); depth = 0; $('drop').classList.remove('show');
      const f = e.dataTransfer.files[0];
      if (f) this.loadImageFile(f);
    });
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === 'h' || e.key === 'H') document.body.classList.toggle('hide-ui');
      if (e.key === 'c' || e.key === 'C') this.calibrate();
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const pose = POSES.find((p) => this.settings.poses.keys[p.id] && this.settings.poses.keys[p.id] === e.key.toLowerCase());
      if (pose) this.togglePose(pose.id);
      else if (e.key.toLowerCase() === 'b') this.hotkey(AWAY.id);
    });
  }
  status(text, level = 'ok', quiet = false) {
    if (quiet && this._statusText === text) return;
    this._statusText = text;
    $('status-text').textContent = text;
    $('status').className = `hud ${level}`;
  }
  toast(text, error = false) {
    const t = $('toast');
    t.textContent = text;
    t.style.color = error ? '#ff8c96' : '';
    t.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => t.classList.remove('show'), 2600);
  }
}

const app = new App();
window.app = app;
app.init().catch((e) => { console.error(e); document.getElementById('status-text').textContent = `Error: ${e.message}`; });

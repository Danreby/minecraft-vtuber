// Settings panel (lil-gui). Every change writes into app.settings and calls back into the app.
import GUI from 'lil-gui';
import { POSES } from './poses.js';

export function buildGui(app) {
  const s = app.settings;
  const gui = new GUI({ title: 'Minecraft VTuber  ·  H to hide', width: 320 });
  const rebuild = () => { app.rebuildModel(); app.save(); };
  const relight = () => { app.applyLighting(); app.save(); };
  const rescene = () => { app.applyScene(); app.save(); };
  const save = () => app.save();

  // ---- Skin
  const fSkin = gui.addFolder('Skin');
  fSkin.add({ upload: () => app.pickSkinFile() }, 'upload').name('📁 Upload skin PNG…');
  fSkin.add(s.skin, 'username').name('Minecraft username');
  fSkin.add({ fetch: () => app.loadUsername() }, 'fetch').name('⬇ Load skin from username');
  fSkin.add(s.skin, 'arms', { 'Auto-detect': 'auto', 'Classic (4px)': 'classic', 'Slim (3px)': 'slim' }).name('Arm width').onChange(rebuild);
  fSkin.add({ reset: () => app.resetSkin() }, 'reset').name('Use built-in skin');

  // ---- Cape
  const fCape = gui.addFolder('Cape');
  fCape.add({ open: () => app.capePicker.toggle(true) }, 'open').name('🧥 Choose cape…');
  fCape.add({ upload: () => app.pickCapeFile() }, 'upload').name('📁 Upload cape PNG…');
  fCape.add(s.cape, 'name').name('Wearing').disable().listen();
  fCape.add(s.cape, 'show').name('Show cape').onChange(save);
  fCape.add(s.cape, 'tilt', 0, 30, 0.5).name('Hang angle (°)').onChange(save);
  fCape.add(s.cape, 'thickness', 0, 2, 0.05).name('Thickness (px)').onChange(save);
  fCape.add(s.cape, 'physics', 0, 3, 0.05).name('Swing (0 = stiff)').onChange(save);
  fCape.add({ remove: () => app.removeCape() }, 'remove').name('Remove cape');

  // ---- Model
  const fModel = gui.addFolder('Model');
  fModel.add(s.model, 'voxelSize', 0.3, 1, 0.01).name('Voxel size').onFinishChange(rebuild).onChange(() => app.rebuildModel());
  fModel.add(s.model, 'showOuter').name('Outer layer (hat/jacket)').onChange(rebuild);
  fModel.add(s.model, 'floatingEyes').name('Floating eyes (irises + eyelids)').onChange(rebuild);
  fModel.add(s.model, 'transparent').name('Transparent pixels').onChange(rebuild);
  fModel.add(s.model, 'outerStyle', { '3D voxels': 'voxel', 'Flat (vanilla)': 'flat' }).name('Outer layer style').onChange(rebuild);
  fModel.add(s.model, 'outerThickness', 0.25, 2, 0.05).name('Outer layer depth').onChange(() => app.rebuildModel()).onFinishChange(rebuild);
  fModel.add(s.model, 'shading', { 'Lit': 'lit', 'Unlit (flat colours)': 'unlit' }).name('Shading').onChange(rebuild);
  fModel.add(s.model, 'roughness', 0, 1, 0.01).name('Surface roughness').onChange(rebuild);
  fModel.add(s.model, 'showLegs').name('Show legs').onChange(rebuild);
  fModel.add(s.model, 'elbows').name('Bendable elbows').onChange(rebuild);
  fModel.add(s.model, 'elbowRow', 1, 10, 1).name('Elbow joint row (0 = shoulder)').onChange(rebuild);
  fModel.add(s.model, 'hair').name('Hair motion (head outer layer)').onChange(rebuild);
  fModel.add(s.model, 'hairAmount', 0, 3, 0.05).name('Hair motion amount').onChange(save);
  fModel.add(s.model, 'scale', 0.3, 3, 0.01).name('Model scale').onChange(rebuild);

  // ---- Faces
  const fFace = gui.addFolder('Expressions (faces)');
  fFace.add({ open: () => app.studio.toggle(true) }, 'open').name('🎨 Open face designer');
  // Turned on the first time, the designed face is made from your skin (face-fit.js).
  app.rigCtrls = [fFace.add(s.face.rig, 'useEyes').name('Use designed eyes').onChange(() => app.designedFaceToggled()),
    fFace.add(s.face.rig, 'useMouth').name('Use designed mouth').onChange(() => app.designedFaceToggled())];
  fFace.add({ fit: () => {
    if (!s.face.rig.autoFit && !confirm('Replace your designed face with one made from your skin?')) return;
    if (app.fitDesignedFace(true)) app.toast('Designed face fitted to your skin');
  } }, 'fit').name('🧩 Fit designed face to my skin');
  fFace.add(s.face, 'browAmount', 0, 2, 0.05).name('Eyebrow expressiveness').onChange(save);
  fFace.add({ open: () => app.editor.toggle(true) }, 'open').name('✏️ Open face editor (paints the skin)');

  // ---- Nametag
  const fTag = gui.addFolder('Nametag');
  fTag.add(s.nametag, 'enabled').name('Show nametag').onChange(save);
  fTag.add(s.nametag, 'text').name('Override text').onChange(save);
  fTag.add(s.nametag, 'mode', {
    'Static (billboard)': 'static',
    'Rotate (follow head yaw)': 'rotate',
    'Flat 3D (attached to head)': 'flat3d',
  }).name('Attach mode').onChange(save);
  fTag.add(s.nametag, 'font', { 'Minecraft': 'minecraft', 'Clean': 'clean' }).name('Font').onChange(save);
  fTag.add(s.nametag, 'scale', 0.3, 3, 0.05).name('Size').onChange(save);
  fTag.add(s.nametag, 'offsetY', 0, 24, 0.5).name('Height above head').onChange(save);
  fTag.add(s.nametag, 'fontSize', 16, 128, 1).name('Text sharpness').onChange(save);
  fTag.addColor(s.nametag, 'color').name('Text colour').onChange(save);
  fTag.addColor(s.nametag, 'bgColor').name('Background colour').onChange(save);
  fTag.add(s.nametag, 'bgAlpha', 0, 1, 0.01).name('Background opacity').onChange(save);
  fTag.add(s.nametag, 'shadow').name('Text drop shadow').onChange(save);
  fTag.close();

  // ---- Microphone
  const fMic = gui.addFolder('Mouth (mic + face)');
  fMic.add(s.audio, 'source', {
    'Mic or face (either opens it)': 'either',
    'Mic and face must agree': 'both',
    'Microphone only': 'mic',
    'Face tracking only': 'face',
  }).name('Mouth source').onChange(save);
  app.micButton = fMic.add({ toggle: () => app.toggleMic() }, 'toggle').name('▶ Start microphone');
  app.micDeviceCtrl = fMic.add(s.audio, 'deviceId', { 'Default microphone': '' }).name('Microphone').onChange(() => { save(); if (app.mic.running) app.startMic(); });
  fMic.add(s.audio, 'gain', -20, 30, 0.5).name('Mic boost (dB)').onChange(save);
  fMic.add(s.audio, 'quietDb', -90, -5, 0.5).name('Talking threshold (dB)').onChange(save);
  fMic.add(s.audio, 'loudDb', -80, 0, 0.5).name('Loud threshold (dB)').onChange(save);
  fMic.add(s.audio, 'faceQuiet', 0.02, 0.9, 0.01).name('Face: talking threshold').onChange(save);
  fMic.add(s.audio, 'faceLoud', 0.05, 1, 0.01).name('Face: wide-open threshold').onChange(save);
  fMic.add(s.audio, 'holdMs', 0, 500, 10).name('Keep mouth open (ms)').onChange(save);
  fMic.add(s.audio, 'mouthOff').name('Disable mouth (never opens)').onChange(save);
  fMic.add(s.audio, 'noiseSuppression').name('Noise suppression').onChange(() => { save(); if (app.mic.running) app.startMic(); });

  // ---- Tracking
  const fTrack = gui.addFolder('Face tracking');
  const camState = { toggle: () => app.toggleCamera() };
  app.camButton = fTrack.add(camState, 'toggle').name('▶ Start webcam');
  app.deviceCtrl = fTrack.add(s.tracking, 'deviceId', { 'Default camera': '' }).name('Camera').onChange(() => { save(); if (app.tracker.running) app.startCamera(); });
  fTrack.add({ cal: () => app.calibrate() }, 'cal').name('🎯 Calibrate (look straight ahead)');
  fTrack.add(s.tracking, 'showPreview').name('Show webcam preview').onChange(() => { app.applyScene(); save(); });
  fTrack.add(s.tracking, 'overlay', { 'Face outline': 'contours', 'Full mesh': 'mesh', 'Points': 'points', 'Off': 'off' }).name('Tracking overlay').onChange(save);
  fTrack.add(s.tracking, 'previewSize', { Small: 'small', Medium: 'medium', Large: 'large' }).name('Preview size').onChange(() => { app.applyScene(); save(); });
  fTrack.add(s.tracking, 'previewOnStream').name('Keep preview when UI hidden').onChange(() => { app.applyScene(); save(); });
  fTrack.add(s.tracking, 'mirror').name('Mirror (like a mirror)').onChange(save);
  fTrack.add(s.tracking, 'stability', 0, 1, 0.01).name('Stability (steady at rest)').onChange(save);
  fTrack.add(s.tracking, 'response', 0, 1, 0.01).name('Response (fast moves)').onChange(save);
  fTrack.add(s.tracking, 'predict', 0, 1, 0.05).name('Prediction (less lag)').onChange(save);
  fTrack.add(s.tracking, 'smoothing', 0, 0.95, 0.01).name('Extra smoothing').onChange(save);
  fTrack.add(s.tracking, 'headSensitivity', 0.2, 2.5, 0.05).name('Head sensitivity').onChange(save);
  fTrack.add(s.tracking, 'maxSpeed', 1, 20, 0.5).name('Max head turn speed').onChange(save);
  fTrack.add(s.tracking, 'returnAfter', 0, 30, 0.5).name('Face lost: re-centre after (s, 0 = never)').onChange(save);
  fTrack.add(s.tracking, 'pitchInvert').name('Invert nod').onChange(save);
  fTrack.add(s.tracking, 'bodyFollow', 0, 0.8, 0.01).name('Body follows head').onChange(save);
  fTrack.add(s.tracking, 'lean', 0, 3, 0.05).name('Lean amount').onChange(save);
  fTrack.add(s.tracking, 'blinkThreshold', 0.1, 0.9, 0.01).name('Blink threshold').onChange(save);
  fTrack.add(s.tracking, 'eyes').name('Move the irises (eye tracking)').onChange(save);
  fTrack.add(s.tracking, 'gazeSensitivity', 0.5, 2.5, 0.05).name('Eye sensitivity').onChange(save);
  fTrack.add(s.tracking, 'gazeInvert').name('Swap eye left/right').onChange(save);
  const winksCtrl = fTrack.add(s.tracking, 'winks').name('Separate eyes (winks)').onChange(save);
  fTrack.add(s.tracking, 'eyelids').name('Half-closed eyelids').onChange(save);
  fTrack.add(s.tracking, 'detectBlinks').name('Detect my blinks').onChange(save);
  fTrack.add(s.tracking, 'autoBlink').name('Auto-blink every few seconds').onChange(save);
  // For people with one eye: it drives both of the avatar's eyes, so there are no separate winks to track.
  const oneEye = () => winksCtrl.disable(!!s.accessibility.oneEye);
  fTrack.add(s.accessibility, 'oneEye', { 'Both eyes': '', 'My left eye only': 'left', 'My right eye only': 'right' })
    .name('Eye tracking (one eye)').onChange(() => { oneEye(); save(); });
  oneEye();

  // ---- Arms
  const fArms = gui.addFolder('Arm & hand tracking');
  const reArms = () => { save(); app.applyArms(); };
  fArms.add(s.arms, 'enabled').name('Track arms').onChange(reArms);
  fArms.add(s.arms, 'quality', { 'Lite (fast)': 'lite', 'Full (more accurate)': 'full' }).name('Body tracker').onChange(reArms);
  fArms.add(s.arms, 'aim', { 'Shoulder → wrist': 'wrist', 'Shoulder → elbow': 'elbow' }).name('No elbows: arm points at').onChange(save);
  fArms.add(s.arms, 'handTwist').name('Hand rotation twists arm').onChange(save);
  fArms.add(s.arms, 'twistAmount', 0, 1.5, 0.05).name('Twist amount').onChange(save);
  fArms.add(s.arms, 'twistOffset', -180, 180, 5).name('Hand twist offset (°)').onChange(save);
  fArms.add(s.arms, 'depth', 0, 1.5, 0.05).name('Forward/back reach').onChange(save);
  fArms.add(s.arms, 'stability', 0, 1, 0.01).name('Arm stability (steady at rest)').onChange(save);
  fArms.add(s.arms, 'response', 0, 1, 0.01).name('Arm response (fast moves)').onChange(save);
  fArms.add(s.arms, 'smoothing', 0, 0.95, 0.01).name('Extra arm smoothing').onChange(save);
  fArms.add(s.arms, 'onlyMine').name('Only the body under my face').onChange(save);
  fArms.add(s.arms, 'minVisibility', 0.2, 0.95, 0.01).name('Visibility needed (higher: stricter)').onChange(save);
  // items is replaced when a PNG is removed, so read it through the app each time.
  const fist = { get v() { return app.settings.items.handThreshold; }, set v(x) { app.settings.items.handThreshold = x; } };
  fArms.add(fist, 'v', 0.9, 2, 0.05).name('Closed hand: fist needed (higher = looser)').onChange(save);
  fArms.close();

  // ---- Legs
  const fLegs = gui.addFolder('Leg tracking');
  const reLegs = () => { save(); app.applyArms(); };
  fLegs.add(s.legs, 'enabled').name('Track legs').onChange(reLegs);
  fLegs.add(s.legs, 'quality', { 'Lite (fast)': 'lite', 'Full (more accurate)': 'full' }).name('Body tracker').onChange(reLegs);
  fLegs.add(s.legs, 'smoothing', 0, 0.95, 0.01).name('Leg smoothing').onChange(save);
  fLegs.add(s.legs, 'minVisibility', 0.2, 0.95, 0.01).name('Visibility needed (higher: stricter)').onChange(save);
  fLegs.close();

  // ---- Preset poses (keys 1-9, 0, - and = by default)
  const fPoses = gui.addFolder('Preset poses');
  const poseButtons = POSES.map((p) => fPoses.add({ go: () => app.togglePose(p.id) }, 'go'));
  app.updatePoseButtons = () => poseButtons.forEach((c, i) => {
    const p = POSES[i], key = s.poses.keys[p.id];
    c.name(`${app.poses.active === p.id ? 'Stop: ' : ''}${p.label}${key ? `  [${key.toUpperCase()}]` : ''}`);
  });
  const fKeys = fPoses.addFolder('Change keys (H and C are taken)');
  for (const p of POSES) {
    const ctrl = fKeys.add(s.poses.keys, p.id).name(p.label).onFinishChange((v) => {
      let k = String(v ?? '').trim().slice(-1).toLowerCase();
      if (k === 'h' || k === 'c') { app.toast(`${k.toUpperCase()} is already used (H hides the panel, C calibrates)`, true); k = ''; }
      s.poses.keys[p.id] = k;
      ctrl.updateDisplay(); app.updatePoseButtons(); save();
    });
  }
  fKeys.close();
  app.updatePoseButtons();
  fPoses.close();
  // ---- Animation
  const fAnim = gui.addFolder('Idle animation');
  fAnim.add(s.animation, 'breathing', 0, 3, 0.05).name('Breathing').onChange(save);
  fAnim.add(s.animation, 'eyeIdle', 0, 2, 0.05).name('Eye glances').onChange(save);
  fAnim.add(s.animation, 'idleSway', 0, 3, 0.05).name('Arm sway').onChange(save);
  fAnim.add(s.animation, 'talkBob', 0, 3, 0.05).name('Talking head bob').onChange(save);
  fAnim.add(s.animation, 'elbowBend', 0, 120, 1).name('Resting elbow bend (°)').onChange(save);
  fAnim.close();

  // ---- Lighting
  const fLight = gui.addFolder('Lighting');
  fLight.add(s.lighting, 'exposure', 0.2, 2.5, 0.01).name('Exposure').onChange(relight);
  fLight.addColor(s.lighting, 'ambientColor').name('Ambient colour').onChange(relight);
  fLight.add(s.lighting, 'ambientIntensity', 0, 3, 0.01).name('Ambient intensity').onChange(relight);
  fLight.addColor(s.lighting, 'skyColor').name('Sky colour').onChange(relight);
  fLight.addColor(s.lighting, 'groundColor').name('Ground bounce colour').onChange(relight);
  fLight.add(s.lighting, 'hemiIntensity', 0, 3, 0.01).name('Sky/ground intensity').onChange(relight);
  fLight.add(s.lighting, 'shadows').name('Shadows').onChange(relight);
  fLight.add(s.lighting, 'shadowStrength', 0, 1, 0.01).name('Shadow strength').onChange(relight);
  fLight.add(s.lighting, 'showHelpers').name('Show light positions').onChange(relight);
  fLight.add({ add: () => addLight('directional') }, 'add').name('＋ Add directional light');
  fLight.add({ add: () => addLight('point') }, 'add').name('＋ Add point light');
  const lightFolders = [];
  function addLight(type) {
    s.lighting.lights.push({ name: `${type === 'point' ? 'Point' : 'Directional'} light ${s.lighting.lights.length + 1}`, type, color: '#ffffff', intensity: type === 'point' ? 1.5 : 1, x: 20, y: 30, z: 30, castShadow: false, range: 0 });
    relight(); renderLights();
  }
  function renderLights() {
    while (lightFolders.length) lightFolders.pop().destroy();
    s.lighting.lights.forEach((l, i) => {
      if (l.enabled === undefined) l.enabled = true;
      const f = fLight.addFolder(`💡 ${l.name}`);
      lightFolders.push(f);
      f.add(l, 'enabled').name('On').onChange(relight);
      f.addColor(l, 'color').name('Colour').onChange(relight);
      f.add(l, 'intensity', 0, 6, 0.01).name('Intensity').onChange(relight);
      f.add(l, 'x', -100, 100, 0.5).name('Position X (left/right)').onChange(relight);
      f.add(l, 'y', -20, 120, 0.5).name('Position Y (height)').onChange(relight);
      f.add(l, 'z', -100, 100, 0.5).name('Position Z (front/back)').onChange(relight);
      f.add(l, 'castShadow').name('Casts shadows').onChange(relight);
      if (l.type === 'point') f.add(l, 'range', 0, 200, 1).name('Range (0 = infinite)').onChange(relight);
      f.add({ rm: () => { s.lighting.lights.splice(i, 1); relight(); renderLights(); } }, 'rm').name('🗑 Remove light');
      f.close();
    });
  }
  app.renderLights = renderLights;
  renderLights();
  fLight.close();

  // ---- Scene
  const fScene = gui.addFolder('Scene & camera');
  fScene.add(s.scene, 'background', { 'Solid colour': 'color', 'Image / video': 'image', 'Green screen': 'green', 'Transparent': 'transparent' }).name('Background').onChange((v) => { rescene(); if (v === 'image' && !app.bg.hasSource(s.scene)) app.pickBackgroundFile(); });
  fScene.addColor(s.scene, 'bgColor').name('Background colour').onChange(rescene);
  fScene.add({ up: () => app.pickBackgroundFile() }, 'up').name('🖼 Upload background image / video…');
  fScene.add(s.scene, 'bgUrl').name('…or image URL').onFinishChange(save);
  fScene.add({ go: () => app.useBackgroundUrl() }, 'go').name('Use image URL');
  fScene.add(s.scene, 'bgFit', { 'Fill (crop)': 'cover', 'Fit (letterbox)': 'contain', 'Stretch': 'stretch', 'Centre (original size)': 'center', 'Tile': 'tile' }).name('Image fit').onChange(rescene);
  fScene.add(s.scene, 'bgBlur', 0, 30, 0.5).name('Image blur').onChange(rescene);
  fScene.add(s.scene, 'bgDim', 0, 0.9, 0.01).name('Image darken').onChange(rescene);
  fScene.add({ rm: () => app.removeBackground() }, 'rm').name('✕ Remove background image');
  fScene.add(s.scene, 'floor').name('Floor shadow').onChange(rescene);
  fScene.add(s.scene, 'fov', 10, 70, 1).name('Field of view').onChange(rescene);
  fScene.add({ v: () => app.setView('head') }, 'v').name('📷 Head close-up');
  fScene.add({ v: () => app.setView('upper') }, 'v').name('📷 Upper body');
  fScene.add({ v: () => app.setView('full') }, 'v').name('📷 Full body');
  app.followCtrl = fScene.add(s.scene, 'follow').name('Camera follows your face').onChange((v) => {
    if (v) app.anchorFollow(); else s.scene.camera = app.stage.getCamera();
    rescene();
  });
  fScene.add(s.scene, 'lockCamera').name('Lock camera (no drag)').onChange(rescene);
  fScene.close();

  // ---- OBS
  const fObs = gui.addFolder('OBS (Browser Source)');
  const obsInfo = { status: 'not connected', url: app.overlayUrl };
  const statusCtrl = fObs.add(obsInfo, 'status').name('Overlays in OBS').disable();
  app.obsStatus = () => {
    obsInfo.status = !app.link?.connected ? 'server not reachable' : app.overlays ? `${app.overlays} connected ✔` : 'none connected';
    statusCtrl.updateDisplay();
  };
  fObs.add(obsInfo, 'url').name('Browser Source URL').disable();
  fObs.add({ copy: () => app.copyOverlayUrl() }, 'copy').name('📋 Copy overlay URL');
  fObs.add(s.obs, 'transparent').name('Transparent background in OBS').onChange(save);
  // The overlay in its own window, on green, for Window Capture (OBS, Discord, Zoom, ...) with a Chroma Key.
  fObs.add({ x: () => window.open('/overlay?green', 'output', 'width=1280,height=720') }, 'x').name('🟩 Open output window (green)');

  // ---- Performance
  const fPerf = gui.addFolder('Performance');
  const restartCam = () => { save(); if (app.tracker.running) app.startCamera(); };
  const perf = () => { app.applyPerf(); save(); };
  fPerf.add(s.perf, 'showFps').name('Show FPS counter').onChange(perf);
  // On integrated graphics the GPU is busy with the game and CPU tracking is often faster.
  fPerf.add(s.perf, 'delegate', { 'Auto (measures both once)': 'auto', 'GPU': 'GPU', 'CPU': 'CPU' }).name('Tracking processor')
    .onChange(() => { save(); app.applyDelegate()?.catch((e) => console.error('Switching the tracking processor failed', e)); });
  fPerf.add({ go: () => app.fastPreset() }, 'go').name('⚡ Fast preset (slower PCs)');
  fPerf.add(s.perf, 'cameraFps', { '30 fps': 30, '60 fps (if your webcam supports it)': 60 }).name('Webcam frame rate').onChange(restartCam);
  fPerf.add(s.perf, 'cameraRes', { '640×480 (faster)': '480p', '1280×720': '720p' }).name('Webcam resolution').onChange(restartCam);
  fPerf.add(s.perf, 'bodyEvery', { 'Every frame': 1, 'Every 2nd frame': 2, 'Every 3rd frame': 3 }).name('Arm tracking runs').onChange(perf);
  fPerf.add(s.perf, 'renderScale', 0.25, 1, 0.05).name('Render resolution').onChange(perf);
  fPerf.add(s.perf, 'maxFps', { 'Match display': 0, '60 fps': 60, '30 fps': 30 }).name('Max render FPS').onChange(perf);
  fPerf.add(s.perf, 'shadowSize', { 'Low (512)': 512, 'Medium (1024)': 1024, 'High (2048)': 2048, 'Ultra (4096)': 4096 }).name('Shadow quality').onChange(relight);
  fPerf.close();

  // ---- Accessibility
  const fA11y = gui.addFolder('Accessibility');
  // Zooms the whole panel (index.html: --ui-scale), so controls grow with their text and stay usable.
  // Clamped: a settings file with a huge size would push the slider (and Reset) off the screen.
  const textSize = () => document.documentElement.style.setProperty('--ui-scale', Math.min(2, Math.max(0.8, +s.accessibility.textSize || 1)));
  fA11y.add(s.accessibility, 'textSize', 0.8, 2, 0.05).name('Text size').onChange(() => { textSize(); save(); });
  textSize();
  fA11y.close();

  // ---- Presets
  const fPre = gui.addFolder('Save / load settings');
  fPre.add({ x: () => app.exportSettings() }, 'x').name('💾 Export settings file');
  fPre.add({ x: () => app.importSettings() }, 'x').name('📂 Import settings file');
  fPre.add({ x: () => app.resetAll() }, 'x').name('↺ Reset everything');
  fPre.close();

  addSearch(gui);
  return gui;
}

/** A search box at the top: shows only settings (or whole sections) whose name matches, with their sections open. */
function addSearch(gui) {
  const box = document.createElement('input');
  box.type = 'search'; box.className = 'gui-search'; box.placeholder = 'Search settings…';
  box.setAttribute('aria-label', 'Search settings');
  gui.$children.prepend(box);
  let wasOpen = null;   // which sections were open before searching, to put back when the box is cleared
  // hit: this folder's title (or a parent's) matched, so everything inside shows.
  const filter = (folder, q, hit) => {
    let any = false;
    for (const f of folder.folders) {
      const self = hit || f._title.toLowerCase().includes(q), v = filter(f, q, self) || self;
      f.show(v); f.open(v); any ||= v;
    }
    for (const c of folder.controllers) { const v = hit || c._name.toLowerCase().includes(q); c.show(v); any ||= v; }
    return any;
  };
  box.addEventListener('input', () => {
    const q = box.value.trim().toLowerCase();
    if (q) { wasOpen ||= new Map(gui.foldersRecursive().map((f) => [f, !f._closed])); filter(gui, q, false); return; }
    for (const c of gui.controllersRecursive()) c.show();
    for (const f of gui.foldersRecursive()) f.show().open(wasOpen?.get(f) ?? false);
    wasOpen = null;
  });
}

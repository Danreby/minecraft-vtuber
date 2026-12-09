// Runs MediaPipe face + body tracking off the main thread, so drawing never waits for it.
// The page sends webcam frames as ImageBitmaps (transferred, one at a time) and gets the
// raw results back. See FaceTracker in tracking.js for the other side.
//
//   -> { type: 'init', wasm, faceModel, poseModel, bodyEvery, delegate }   <- { type: 'ready', delegate } | { type: 'error', message }
//   -> { type: 'pose', model }   (null switches body tracking off)
//   -> { type: 'bodyEvery', n }
//   -> { type: 'frame', seq, ts, bitmap }
//   <- { type: 'result', seq, ts, face, pose, poseRan, faceMs, poseMs }
//
// Workers don't see the page's import map, so the bundle is imported by path.
import { FaceLandmarker, PoseLandmarker, FilesetResolver } from '/node_modules/@mediapipe/tasks-vision/vision_bundle.mjs';

let fileset = null, face = null, pose = null, poseModel = null, bodyEvery = 1, tick = 0, delegate = 'GPU';
let prefer = 'auto';   // 'auto' (GPU, CPU if that fails) | 'GPU' | 'CPU'
let poseLoading = Promise.resolve();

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
  numPoses: 1,
  minPoseDetectionConfidence: 0.5,
  minPosePresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
});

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
  if (poseModel === model) pose = p; else p.close();   // switched again while loading
}

function detect({ seq, ts, bitmap }) {
  const t0 = performance.now();
  let out = null, poseOut = null, poseRan = false, poseMs = 0;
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
      poseOut = { image: pr.landmarks?.[0] ?? null, world: pr.worldLandmarks?.[0] ?? null };
      poseRan = true;
      poseMs = performance.now() - t1;
    }
    postMessage({ type: 'result', seq, ts, face: out, pose: poseOut, poseRan, faceMs: t1 - t0, poseMs });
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
      poseLoading = poseLoading.then(() => setPose(msg.model)).catch((e) => console.warn(e));
      break;
    case 'bodyEvery':
      bodyEvery = Math.max(1, msg.n | 0);
      break;
    case 'frame':
      if (!face) { msg.bitmap.close(); postMessage({ type: 'result', seq: msg.seq, ts: msg.ts, face: null, pose: null, poseRan: false, faceMs: 0, poseMs: 0 }); break; }
      detect(msg);
      break;
  }
};

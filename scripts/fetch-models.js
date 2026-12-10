// Downloads the MediaPipe tracking models into models/ so the app works offline
// (the desktop installer bundles them). Files that are already there are skipped.
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'models');
const MODELS = {
  'face_landmarker.task': 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  'pose_landmarker_lite.task': 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  'pose_landmarker_full.task': 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
  'hand_landmarker.task': 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
};

(async () => {
  fs.mkdirSync(DIR, { recursive: true });
  for (const [name, url] of Object.entries(MODELS)) {
    const file = path.join(DIR, name);
    if (fs.existsSync(file) && fs.statSync(file).size > 0) { console.log(`ok    ${name}`); continue; }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    fs.writeFileSync(file + '.tmp', Buffer.from(await res.arrayBuffer()));
    fs.renameSync(file + '.tmp', file);
    console.log(`saved ${name} (${(fs.statSync(file).size / 1e6).toFixed(1)} MB)`);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });

// Switching the tracking processor restarts the models; what the user turns on or off meanwhile must stick.
const { test } = require('node:test');
const assert = require('node:assert');

globalThis.location ||= { href: 'http://localhost:8417/', search: '' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** A tracker whose worker start is faked: takes `ms`, then records every message sent to it. */
async function tracker(ms = 30) {
  const { FaceTracker } = await import('../src/tracking.js');
  const t = new FaceTracker({});
  t._faceModel = '/models/face.task';
  t.sent = [];
  t.startWorker = async () => {
    await wait(ms);
    t.worker = { postMessage: (m) => t.sent.push(m), terminate() {} };
    t.mode = 'worker';
    return true;
  };
  return t;
}
const last = (t, type) => t.sent.filter((m) => m.type === type).at(-1);

test('a hand item chosen during a switch is on afterwards', async () => {
  const t = await tracker();
  const done = t.switchDelegate('CPU');
  await wait(5);
  await t.setHands(true);
  await done;
  await wait(20);
  assert.strictEqual(t.handsWanted, true);
  assert.ok(last(t, 'hands')?.model, 'the hand model was never asked for');
});

test('a hand item removed during a switch stays off afterwards', async () => {
  const t = await tracker(0);
  await t.switchDelegate('GPU');
  await t.setHands(true);
  const done = t.switchDelegate('CPU');
  await wait(5);
  await t.setHands(false);
  t.sent = [];   // only what the new worker is told counts
  await done;
  await wait(20);
  assert.strictEqual(t.handsWanted, false);
  assert.ok(!last(t, 'hands')?.model, 'the hand model came back');
});

test('body tracking changed during a switch keeps the new choice', async () => {
  const t = await tracker(0);
  await t.switchDelegate('GPU');
  await t.setPose('lite');
  const done = t.switchDelegate('CPU');
  await wait(5);
  await t.setPose(null);   // must not try to load on the main thread meanwhile
  await done;
  assert.strictEqual(t.poseQuality, null);
  assert.strictEqual(last(t, 'pose')?.model ?? null, null);
});

test('a fallback still loading does not land on top of a later switch', async () => {
  const t = await tracker(0);
  await t.switchDelegate('GPU');
  let release;
  t.initMain = () => new Promise((r) => { release = () => { t.mode = 'main'; t.landmarker = { close() {} }; r(); }; });
  t._strikes = 2; t.workerStrike();          // worker died: main-thread fallback starts loading
  const done = t.switchDelegate('CPU');      // the user (or the benchmark) switches meanwhile
  await wait(5);
  release();
  await done;
  assert.strictEqual(t.mode, 'worker');
  assert.ok(t.worker);
});

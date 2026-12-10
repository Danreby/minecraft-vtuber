// Choosing the tracking processor from measured costs.
const { test } = require('node:test');
const assert = require('node:assert');

test('the GPU is chosen only when it is clearly faster', async () => {
  const { pickDelegate } = await import('../src/delegate.js');
  assert.strictEqual(pickDelegate({ GPU: 6, CPU: 14 }), 'GPU');
  // Within 15%: the CPU, which leaves the graphics card to the game and the render.
  assert.strictEqual(pickDelegate({ GPU: 10, CPU: 11 }), 'CPU');
  assert.strictEqual(pickDelegate({ GPU: 14, CPU: 8 }), 'CPU');
});

test('a processor that could not be measured is never chosen', async () => {
  const { pickDelegate } = await import('../src/delegate.js');
  assert.strictEqual(pickDelegate({ GPU: null, CPU: 12 }), 'CPU');
  assert.strictEqual(pickDelegate({ GPU: 9, CPU: undefined }), 'GPU');
  assert.strictEqual(pickDelegate({}), null);
});

test('the cost of a frame counts each detector by how often it runs', async () => {
  const { frameCost } = await import('../src/delegate.js');
  assert.strictEqual(frameCost({ faceMs: 8, poseMs: 12, handsMs: 9, bodyOn: true, handsOn: true, bodyEvery: 2, handEvery: 3 }), 8 + 6 + 3);
  assert.strictEqual(frameCost({ faceMs: 8, poseMs: 12, handsMs: 9, bodyOn: false, handsOn: false, bodyEvery: 1, handEvery: 3 }), 8);
});

test('measured samples average each detector over the frames it actually ran', async () => {
  const { costOf } = await import('../src/delegate.js');
  const rows = [
    { faceMs: 6, poseMs: 10, poseRan: true, handsMs: 0, handsRan: false },
    { faceMs: 8, poseMs: 0, poseRan: false, handsMs: 9, handsRan: true },
  ];
  // face 7, body 10 every 2nd frame -> 5, hands 9 every 3rd -> 3
  assert.strictEqual(costOf(rows, { bodyOn: true, handsOn: true, bodyEvery: 2, handEvery: 3 }), 15);
  assert.strictEqual(costOf([], { bodyOn: false, handsOn: false, bodyEvery: 1, handEvery: 3 }), null);
});

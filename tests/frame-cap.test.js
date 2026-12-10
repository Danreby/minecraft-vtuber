// The render cap: draw at most `cap` times a second, evenly, without catch-up bursts after a stall.
const { test } = require('node:test');
const assert = require('node:assert');

const load = () => import('../src/frame-cap.js');

test('a frame too soon after the last draw is skipped', async () => {
  const { capFrame } = await load();
  assert.strictEqual(capFrame(1050, 1000, 100), null);
});

test('steady 60 Hz frames under a 10 fps cap keep an even cadence', async () => {
  const { capFrame } = await load();
  let last = 0, draws = 0;
  for (let i = 1; i <= 600; i++) {            // 10 s of 60 Hz frames
    const next = capFrame(i * 1000 / 60, last, 100);
    if (next !== null) { last = next; draws++; }
  }
  assert.ok(draws >= 98 && draws <= 101, `draws ${draws}`);
});

test('after a stall the next frame is not drawn right away', async () => {
  const { capFrame } = await load();
  const last = capFrame(1190, 1000, 100);     // a 190 ms frame: drawn
  assert.notStrictEqual(last, null);
  assert.strictEqual(capFrame(1206, last, 100), null, 'a frame 16 ms later must wait');
});

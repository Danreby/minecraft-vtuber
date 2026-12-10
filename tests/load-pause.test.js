// The worker watchdog pauses while a model loads: each load is tracked on its own, for at most 60 s.
const { test } = require('node:test');
const assert = require('node:assert');

test('the pause lasts until every model that started loading has answered', async () => {
  const { LoadPause } = await import('../src/load-pause.js');
  const p = new LoadPause();
  p.begin('pose', 0);
  p.begin('hands', 100);
  p.end('pose');
  assert.strictEqual(p.active(200), true, 'hands is still loading');
  p.end('hands');
  assert.strictEqual(p.active(300), false);
});

test('a load that never answers stops pausing after 60 s', async () => {
  const { LoadPause } = await import('../src/load-pause.js');
  const p = new LoadPause();
  p.begin('hands', 1000);
  assert.strictEqual(p.active(60000), true);
  assert.strictEqual(p.active(61001), false);
});

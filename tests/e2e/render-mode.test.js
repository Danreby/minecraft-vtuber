// With drawing switched off (window hidden / in the tray), the control page keeps
// tracking and keeps feeding the overlay. Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { launch } = require('../helpers/browser.js');

let b, control, overlay;

before(async () => {
  b = await launch();
  overlay = await b.context.newPage();
  await overlay.goto(`${b.base}/overlay`);
  await overlay.waitForFunction(() => window.app?.link, null, { timeout: 30000 });   // the overlay is still starting up
  await overlay.evaluate(() => {
    window.__poses = 0;
    const orig = app.onLink.bind(app);
    app.onLink = (m) => { if (m.type === 'pose') window.__poses++; orig(m); };
    app.link.onMessage = (m) => app.onLink(m);
  });
  control = await b.context.newPage();
  await control.goto(`${b.base}/?autostart`);
  // Chrome's fake camera sometimes answers "device not found" on the first try: start it again.
  await control.waitForFunction(() => window.app?.tracker, null, { timeout: 30000 });
  for (let i = 0; i < 3 && !(await control.evaluate(() => app.tracker.running)); i++) {
    await control.waitForTimeout(3000);
    if (!(await control.evaluate(() => app.tracker.running))) await control.evaluate(() => app.startCamera()).catch(() => {});
  }
  // Wait past the worker's warm-up (its first frames are slow while shaders compile).
  await control.waitForFunction(() => window.app?.tracker?.seq > 30 && window.app.tracker.fps > 5, null, { timeout: 90000 });
});
after(async () => { await b?.close(); });

test('render mode off stops drawing but keeps tracking and streaming', async () => {
  await control.evaluate(() => app.setRenderMode('off'));
  await control.waitForTimeout(2500);
  const s = await control.evaluate(() => ({ renderFps: app.renderFps, trackFps: app.tracker.fps, mode: app.renderMode }));
  assert.strictEqual(s.mode, 'off');
  assert.strictEqual(s.renderFps, 0);
  assert.ok(s.trackFps > 0, `tracking ${s.trackFps}`);
  const n0 = await overlay.evaluate(() => window.__poses);
  await control.waitForTimeout(1500);
  const n1 = await overlay.evaluate(() => window.__poses);
  assert.ok(n1 - n0 >= 10, `overlay got ${n1 - n0} poses in 1.5 s`);
});

test('render mode slow caps drawing at about 10 fps', async () => {
  await control.evaluate(() => app.setRenderMode('slow'));
  await control.waitForTimeout(2500);
  const fps = await control.evaluate(() => app.renderFps);
  assert.ok(fps > 3 && fps <= 12, `render ${fps}`);
});

test('render mode full draws at display rate again', async () => {
  await control.evaluate(() => app.setRenderMode('full'));
  await control.waitForTimeout(2500);
  const fps = await control.evaluate(() => app.renderFps);
  assert.ok(fps > 20, `render ${fps}`);
});

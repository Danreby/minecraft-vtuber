// Floating irises in the real app: built from the skin, drifting on their own, hidden while the eye is shut.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { launch } = require('../helpers/browser.js');

let b, page;
after(async () => { await page?.close().catch(() => {}); await b?.close(); });

test('the skin gets one floating iris per eye that glides between pixels on its own', async () => {
  b = await launch();
  page = await b.context.newPage();
  await page.goto(`${b.base}/`);
  await page.waitForFunction(() => window.app?.avatar?.irises?.length === 2, null, { timeout: 30000 });
  // No camera: the eyes glance around by themselves. Sample where the irises sit for a while.
  const xs = await page.evaluate(async () => {
    const out = [];
    for (let i = 0; i < 120; i++) { await new Promise((r) => setTimeout(r, 50)); out.push(...app.avatar.irises.map((i) => i.mesh.position.x)); }
    return out;
  });
  assert.ok(xs.some((x) => Math.abs(x) > 0.2), 'the irises never moved');
  assert.ok(xs.some((x) => Math.abs(x) > 0.02 && Math.abs(x) < 0.98), 'the irises only jumped whole pixels');
});

test('an iris hides while its eye is shut', async () => {
  const vis = await page.evaluate(() => {
    const pose = { t: 100, headYaw: 0, blinkR: true, blinkL: false, gazeX: 0, eyesTracked: false };
    app.avatar.placeIrises(pose, app.settings);
    return Object.fromEntries(app.avatar.irises.map((i) => [i.eye.side, i.mesh.visible]));
  });
  assert.deepStrictEqual(vis, { R: false, L: true });
});

test('turning floating irises off goes back to the pixel faces', async () => {
  const n = await page.evaluate(() => { app.settings.model.floatingEyes = false; app.rebuildModel(); return app.avatar.irises.length; });
  assert.strictEqual(n, 0);
  await page.evaluate(() => { app.settings.model.floatingEyes = true; app.rebuildModel(); });
});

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
    for (let i = 0; i < 120; i++) { await new Promise((r) => setTimeout(r, 50)); out.push(...app.avatar.irises.map((i) => i.dx)); }
    return out;
  });
  assert.ok(xs.some((x) => Math.abs(x) > 0.2), 'the irises never moved');
  assert.ok(xs.some((x) => Math.abs(x) > 0.02 && Math.abs(x) < 0.98), 'the irises only jumped whole pixels');
});

test('eyelids follow how closed each eye is, and a shut eye shows its painted blink', async () => {
  const run = (lidR) => page.evaluate((lidR) => {
    const av = app.avatar;
    av.eyeMotion.reset(); av.eyeT = null;
    let shut;
    const settings = { animation: { eyeIdle: 0 } };
    for (let i = 0; i < 40; i++) {
      const pose = { t: 100 + i / 60, headYaw: 0, headPitch: 0, lidL: 0, lidR, gazeX: 0, gazeY: 0, eyesTracked: true };
      av.stepEyes(pose, settings);   // the eye motion steps once a frame; the designed face reads it too
      shut = av.placeIrises(pose, settings);
    }
    return { shut, lid: Object.fromEntries(av.irises.map((i) => [i.eye.side, +i.lid.toFixed(2)])), vis: Object.fromEntries(av.irises.map((i) => [i.eye.side, i.mesh.visible])) };
  }, lidR);
  const half = await run(0.5);
  assert.ok(Math.abs(half.lid.R - 0.5) < 0.05 && half.lid.L < 0.05, JSON.stringify(half));
  assert.deepStrictEqual(half.vis, { R: true, L: true });
  const shut = await run(1);
  assert.deepStrictEqual(shut.shut, { R: true, L: false });
  assert.deepStrictEqual(shut.vis, { R: false, L: true });
});

test('turning floating eyes off goes back to the pixel faces', async () => {
  const n = await page.evaluate(() => { app.settings.model.floatingEyes = false; app.rebuildModel(); return app.avatar.irises.length; });
  assert.strictEqual(n, 0);
  await page.evaluate(() => { app.settings.model.floatingEyes = true; app.rebuildModel(); });
});

test('the tracker reports how many frames a second the webcam really sends', async () => {
  const c = await b.context.newPage();
  await c.goto(`${b.base}/?autostart`);
  await c.waitForFunction(() => window.app?.tracker, null, { timeout: 30000 });   // app is set once the page has loaded
  for (let i = 0; i < 40 && !(await c.evaluate(() => app.tracker.running && app.tracker.seq > 5)); i++) {
    if (!(await c.evaluate(() => app.tracker.running))) await c.evaluate(() => app.startCamera()).catch(() => {});
    await c.waitForTimeout(500);
  }
  await c.waitForTimeout(2500);
  const fps = await c.evaluate(() => app.tracker.cameraFps);
  await c.close();
  assert.ok(fps > 5 && fps < 70, `camera fps ${fps}`);
});

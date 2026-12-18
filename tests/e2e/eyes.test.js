// Animated eyes in the real app: fitted to the skin at start, pupils gliding on their own, eyelids that
// follow each eye, the skin's pixel eyes as the other choice and as the fallback for unreadable skins.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { launch } = require('../helpers/browser.js');

let b, page;
after(async () => { await page?.close().catch(() => {}); await b?.close(); });

test('the app starts with animated eyes fitted to the skin, whose pupils glide between pixels on their own', async () => {
  b = await launch();
  page = await b.context.newPage();
  await page.goto(`${b.base}/`);
  await page.waitForFunction(() => window.app?.avatar?.faceRig?.mesh.visible, null, { timeout: 30000 });
  const rig = await page.evaluate(() => ({ use: app.settings.face.rig.useEyes, fit: app.settings.face.rig.autoFit, unfitted: !!app.settings.face.rig.unfitted }));
  assert.deepStrictEqual(rig, { use: true, fit: true, unfitted: false });
  // No camera: the eyes glance around by themselves. Sample where the pupils sit for a while.
  const xs = await page.evaluate(async () => {
    const out = [];
    for (let i = 0; i < 120; i++) { await new Promise((r) => setTimeout(r, 50)); out.push(app.avatar.eyeMotion.x); }
    return out;
  });
  assert.ok(xs.some((x) => Math.abs(x) > 0.2), 'the pupils never moved');
  assert.ok(xs.some((x) => Math.abs(x) > 0.02 && Math.abs(x) < 0.98), 'the pupils only jumped whole pixels');
});

test('eyelids follow how closed each eye is', async () => {
  const run = (lidR) => page.evaluate((lidR) => {
    const av = app.avatar;
    av.eyeMotion.reset(); av.eyeT = null;
    const settings = { animation: { eyeIdle: 0 } };
    for (let i = 0; i < 40; i++) av.stepEyes({ t: 100 + i / 60, headYaw: 0, headPitch: 0, lidL: 0, lidR, gazeX: 0, gazeY: 0, eyesTracked: true }, settings);
    return { L: +av.eyeMotion.lid.L.toFixed(2), R: +av.eyeMotion.lid.R.toFixed(2) };
  }, lidR);
  const half = await run(0.5);
  assert.ok(Math.abs(half.R - 0.5) < 0.05 && half.L < 0.05, JSON.stringify(half));
  const shut = await run(1);
  assert.ok(shut.R > 0.97 && shut.L < 0.05, JSON.stringify(shut));
});

test('"Pixels da skin" turns the animated eyes off: the skin\'s own eyes, which jump a pixel to look aside', async () => {
  const r = await page.evaluate(async () => {
    app.settings.face.rig.useEyes = false; app.designedFaceToggled();
    // A frame or two may take a while on a busy machine: wait for the change rather than a fixed time.
    for (let i = 0; i < 100 && app.avatar.faceRig.mesh.visible; i++) await new Promise((ok) => setTimeout(ok, 50));
    return { layer: app.avatar.faceRig.mesh.visible, key: app.avatar.faceKey };
  });
  assert.strictEqual(r.layer, false);
  assert.ok(r.key.endsWith('00'), `plain pixel faces: ${r.key}`);
  await page.evaluate(() => { app.settings.face.rig.useEyes = true; app.designedFaceToggled(); });
});

test('a skin whose eyes cannot be read keeps its own pixel eyes; a face made by hand is still drawn', async () => {
  const r = await page.evaluate(async () => {
    // Wait for a few rendered frames (app.pose.t moves each one), not a fixed time: frames can be slow under load.
    const wait = async () => { const t = app.pose.t; for (let i = 0; i < 200 && app.pose.t < t + 0.15; i++) await new Promise((ok) => setTimeout(ok, 25)); };
    // A plain skin: one colour over the whole face, no eyes to read.
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'); g.fillStyle = '#c99674'; g.fillRect(0, 0, 64, 64);
    const { skinFromDataURL } = await import('/src/skin.js');
    app.setSkin(await skinFromDataURL(c.toDataURL()), 'plain'); await wait();
    const auto = { unfitted: !!app.settings.face.rig.unfitted, layer: app.avatar.faceRig.mesh.visible };
    app.studio.toggle(true); app.studio.changed(); app.studio.toggle(false); await wait();   // edited by hand
    const hand = { unfitted: !!app.settings.face.rig.unfitted, layer: app.avatar.faceRig.mesh.visible };
    app.resetSkin(); app.settings.face.rig.autoFit = true; app.fitDesignedFace(true); await wait();
    return { auto, hand, back: { unfitted: !!app.settings.face.rig.unfitted, layer: app.avatar.faceRig.mesh.visible } };
  });
  assert.deepStrictEqual(r.auto, { unfitted: true, layer: false });
  assert.deepStrictEqual(r.hand, { unfitted: false, layer: true });
  assert.deepStrictEqual(r.back, { unfitted: false, layer: true });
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

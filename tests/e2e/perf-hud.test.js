// Performance numbers: one switch on the home screen shows what each part of the app costs.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { launch } = require('../helpers/browser.js');

let b;
after(async () => { await b?.close(); });

test('the home screen switch shows the performance numbers and saves the choice', async (t) => {
  b ||= await launch();
  const page = await b.context.newPage();
  t.after(() => page.close().catch(() => {}));
  await page.goto(`${b.base}/`);
  await page.waitForSelector('#home', { state: 'visible', timeout: 30000 });
  await page.check('#home-perf-numbers');
  await page.waitForFunction(() => /Desenho \d+ fps/.test(document.getElementById('fps').textContent), null, { timeout: 5000 });
  assert.match(await page.textContent('#fps'), /Quadro \d+(\.\d)? ms/);
  await page.waitForTimeout(600);
  assert.strictEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('mcvt.settings.v1')).perf.showFps), true);
  await page.uncheck('#home-perf-numbers');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('fps')).display === 'none', null, { timeout: 3000 });
});

test('with the camera on and a hand item, the numbers include each detector', async (t) => {
  b ||= await launch();
  const page = await b.context.newPage();
  t.after(() => page.close().catch(() => {}));
  await page.goto(`${b.base}/?autostart`);
  await page.waitForFunction(() => window.app?.tracker, null, { timeout: 30000 });
  for (let i = 0; i < 8; i++) {
    if (await page.waitForFunction(() => app.tracker.running && app.tracker.seq > 5, null, { timeout: 12000 }).then(() => true, () => false)) break;
    if (!(await page.evaluate(() => app.tracker.running))) await page.evaluate(() => app.startCamera()).catch(() => {});
  }
  await page.evaluate(() => { app.settings.perf.showFps = true; app.applyPerf(); app.settings.items.hand = 'microfone'; return app.applyItems(); });
  await page.waitForFunction(() => /Mãos \d+(\.\d)? ms/.test(document.getElementById('fps').textContent), null, { timeout: 40000 });
  const text = await page.textContent('#fps');
  assert.match(text, /Rastreio \d+ fps/);
  assert.match(text, /Rosto \d+(\.\d)? ms/);
  await page.evaluate(() => { app.settings.items.hand = null; app.settings.perf.showFps = false; app.applyPerf(); app.save(); return app.applyItems(); });
  await page.waitForTimeout(800);
});

test('the stage canvas lets the browser swap buffers (no kept drawing buffer)', async (t) => {
  b ||= await launch();
  const page = await b.context.newPage();
  t.after(() => page.close().catch(() => {}));
  await page.goto(`${b.base}/`);
  await page.waitForFunction(() => window.app?.stage, null, { timeout: 30000 });
  // Keeping the buffer forces a copy every frame; nothing reads the canvas back.
  assert.strictEqual(await page.evaluate(() => app.stage.renderer.getContext().getContextAttributes().preserveDrawingBuffer), false);
});

// A tracking worker that dies mid-stream must not freeze the avatar: the tracker
// gives up on it after a few missed frames and carries on in the main thread.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { launch, watchErrors } = require('../helpers/browser.js');

let b, page;
before(async () => {
  b = await launch();
  page = await b.context.newPage();
  watchErrors(page);
  await page.goto(`${b.base}/?autostart`);
  await page.waitForFunction(() => window.app?.tracker, null, { timeout: 30000 });
  // Chrome's fake camera sometimes answers "device not found" on the first try.
  for (let i = 0; i < 3 && !(await page.evaluate(() => app.tracker.running)); i++) {
    await page.waitForTimeout(3000);
    if (!(await page.evaluate(() => app.tracker.running))) await page.evaluate(() => app.startCamera()).catch(() => {});
  }
  await page.waitForFunction(() => app.tracker.mode === 'worker' && app.tracker.seq > 30 && app.tracker.fps > 5, null, { timeout: 90000 });
});
after(async () => { await b?.close(); });

test('a worker that dies mid-stream falls back to the main thread', async () => {
  const seq0 = await page.evaluate(() => { app.tracker.worker.terminate(); return app.tracker.seq; });
  await page.waitForFunction(() => app.tracker.mode === 'main', null, { timeout: 10000 });
  await page.waitForFunction((s) => app.tracker.seq > s + 10 && app.tracker.fps > 0, seq0, { timeout: 30000 });
  assert.strictEqual(await page.evaluate(() => app.tracker.worker), null);
});

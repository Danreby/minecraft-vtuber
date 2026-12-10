// The hand detector loads only while a hand item is chosen, in the worker and in the main-thread fallback.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { launch } = require('../helpers/browser.js');

let b;
after(async () => { await b?.close(); });

async function startCamera(page) {
  await page.waitForFunction(() => window.app?.tracker, null, { timeout: 30000 });
  // Chrome's fake camera sometimes answers "Requested device not found": retry until frames arrive.
  for (let i = 0; i < 8; i++) {
    const ok = await page.waitForFunction(() => app.tracker.running && app.tracker.seq > 5, null, { timeout: 12000 }).then(() => true, () => false);
    if (ok) return;
    if (!(await page.evaluate(() => app.tracker.running))) await page.evaluate(() => app.startCamera()).catch(() => {});
  }
  const state = await page.evaluate(() => JSON.stringify({ running: app.tracker.running, mode: app.tracker.mode, seq: app.tracker.seq, status: document.getElementById('status')?.textContent }));
  throw new Error(`tracking never started: ${state}`);
}

for (const query of ['?autostart', '?autostart&noworker']) {
  test(`hand model follows the hand item (${query})`, async (t) => {
    b ||= await launch();
    const page = await b.context.newPage();
    t.after(() => page.close().catch(() => {}));   // a failed test must not keep holding the camera
    await page.goto(`${b.base}/${query}`);
    await startCamera(page);
    // Settings live on the server between pages: start from no hand item.
    await page.evaluate(() => { app.settings.items.hand = null; return app.applyItems(); });
    await page.waitForFunction(() => app.tracker.handsOn === false, null, { timeout: 10000 });
    await page.evaluate(() => { app.settings.items.hand = 'microfone'; return app.applyItems(); });
    await page.waitForFunction(() => app.tracker.handsOn === true, null, { timeout: 30000 });
    // The detector actually runs on frames (an empty list when no hand is in view).
    await page.waitForFunction(() => Array.isArray(app.tracker.handsImage), null, { timeout: 15000 });
    await page.evaluate(() => { app.settings.items.hand = null; return app.applyItems(); });
    await page.waitForFunction(() => app.tracker.handsOn === false, null, { timeout: 10000 });
  });
}

// The tracking processor: measured once and chosen automatically, and switched without a reload.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { launch } = require('../helpers/browser.js');

let b;
after(async () => { await b?.close(); });

async function open(query) {
  b ||= await launch();
  const page = await b.context.newPage();
  await page.goto(`${b.base}/${query}`);
  await page.waitForFunction(() => window.app?.tracker, null, { timeout: 30000 });
  for (let i = 0; i < 8; i++) {
    if (await page.waitForFunction(() => app.tracker.running && app.tracker.seq > 5, null, { timeout: 12000 }).then(() => true, () => false)) return page;
    if (!(await page.evaluate(() => app.tracker.running))) await page.evaluate(() => app.startCamera()).catch(() => {});
  }
  throw new Error('tracking never started');
}

test('switching the processor applies at once, without a reload', async (t) => {
  const page = await open('?autostart');
  t.after(async () => { await page.evaluate(() => { app.settings.perf.delegate = 'auto'; app.save(); }).catch(() => {}); await page.close().catch(() => {}); });
  await page.evaluate(() => { app.settings.perf.delegate = 'CPU'; app.save(); return app.applyDelegate(); });
  await page.waitForFunction(() => app.tracker.mode === 'worker' && app.tracker.delegate === 'CPU', null, { timeout: 30000 });
  const seq = await page.evaluate(() => app.tracker.seq);
  await page.waitForFunction((s) => app.tracker.seq > s + 10, seq, { timeout: 30000 });
});

test('on "auto" the processor is measured once and the choice is kept', async (t) => {
  const page = await open('?autostart&benchfast');
  t.after(async () => { await page.evaluate(() => { app.settings.perf.autoDelegate = null; app.save(); }).catch(() => {}); await page.close().catch(() => {}); });
  await page.evaluate(() => { app.settings.perf.delegate = 'auto'; app.settings.perf.autoDelegate = null; app.save(); return app.autoDelegate(); });
  const chosen = await page.evaluate(() => app.settings.perf.autoDelegate);
  assert.ok(chosen === 'GPU' || chosen === 'CPU', `chosen ${chosen}`);
  assert.strictEqual(await page.evaluate(() => app.tracker.delegate), chosen);
  const seq = await page.evaluate(() => app.tracker.seq);
  await page.waitForFunction((s) => app.tracker.seq > s + 10, seq, { timeout: 30000 });
  // Already measured: asking again changes nothing.
  assert.strictEqual(await page.evaluate(async () => { await app.autoDelegate(); return app.settings.perf.autoDelegate; }), chosen);
});

test('a benchmark cut short by the camera stopping saves nothing', async (t) => {
  const page = await open('?autostart&benchfast');
  t.after(async () => { await page.evaluate(() => { app.settings.perf.autoDelegate = null; app.save(); }).catch(() => {}); await page.close().catch(() => {}); });
  const saved = await page.evaluate(async () => {
    app.settings.perf.delegate = 'auto'; app.settings.perf.autoDelegate = null;
    const sw = app.tracker.switchDelegate.bind(app.tracker);
    app.tracker.switchDelegate = async (d) => { await sw(d); if (d === 'CPU') app.stopCamera(); };   // stop while CPU is measured
    await app.autoDelegate();
    return app.settings.perf.autoDelegate;
  });
  assert.strictEqual(saved, null);
});

test('frames that arrive while a model is still loading are not measured', async (t) => {
  const page = await open('?autostart');
  t.after(() => page.close().catch(() => {}));
  const cost = await page.evaluate(() => { app.tracker.loadPause.begin('test', performance.now()); return app.measureTracking(0, 3, 3000); });
  assert.strictEqual(cost, null);
});

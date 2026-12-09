// Measures frame() cost with the fake webcam: node tests/helpers/perf-probe.js [extra query]
// Prints p50/p95 frame time (ms), tracking fps and tracker mode. Used before/after the worker change.
const { launch, watchErrors } = require('./browser.js');

(async () => {
  const extra = process.argv[2] ? `&${process.argv[2]}` : '';
  const b = await launch();
  const page = await b.context.newPage();
  const errors = watchErrors(page);
  await page.goto(`${b.base}/?autostart&perfprobe${extra}`);
  await page.waitForFunction(() => window.app?.tracker?.fps > 0, null, { timeout: 60000 });
  await page.waitForFunction(() => window.app.tracker.bodyOn && window.app.tracker.poseMs > 0, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(3000);
  await page.evaluate(() => { window.__perf.length = 0; });
  await page.waitForTimeout(15000);
  const r = await page.evaluate(() => {
    const a = [...window.__perf].sort((x, y) => x - y), q = (p) => a[Math.floor(p * (a.length - 1))];
    const t = window.app.tracker;
    return { frames: a.length, p50: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), max: +a[a.length - 1].toFixed(2),
      trackFps: +t.fps.toFixed(1), faceMs: +t.faceMs.toFixed(1), poseMs: +t.poseMs.toFixed(1), body: t.bodyOn, mode: t.mode || 'main', delegate: t.delegate || '?' };
  });
  console.log(JSON.stringify({ ...r, errors: errors.filter((e) => !/404|XNNPACK/.test(e)) }));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

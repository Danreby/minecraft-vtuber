// In the real app: a hand from the body tracker over the face holds the head and says so.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { launch } = require('../helpers/browser.js');

let b;
after(async () => { await b?.close(); });

test('a hand over the face holds the head and shows why', async () => {
  b = await launch();
  const page = await b.context.newPage();
  await page.goto(`${b.base}/?autostart`);
  for (let i = 0; i < 40 && !(await page.evaluate(() => app.tracker.running && app.tracker.seq > 3)); i++) {
    if (!(await page.evaluate(() => app.tracker.running))) await page.evaluate(() => app.startCamera()).catch(() => {});
    await page.waitForTimeout(500);
  }
  const r = await page.evaluate(async () => {
    const t = app.tracker;
    t.poll = () => false;   // feed the tracker by hand from here on
    Object.defineProperty(t, 'bodyOn', { get: () => true, configurable: true });
    const face = Array.from({ length: 478 }, (_, i) => ({ x: 0.4 + 0.2 * ((i * 7) % 11) / 10, y: 0.3 + 0.3 * ((i * 5) % 13) / 12 }));
    const body = (x, y) => { const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.95, visibility: 0.9 })); for (const [i, dx, dy] of [[16, 0, 0.06], [18, -0.02, 0], [20, 0.02, -0.01], [22, 0.03, 0.02]]) lm[i] = { x: x + dx, y: y + dy, visibility: 0.9 }; return lm; };
    const raw = (yaw) => ({ yaw, pitch: 0, roll: 0, x: 0, y: 0, z: 0, blinkL: 0, blinkR: 0, jaw: 0, gaze: 0, t: performance.now() });
    const frames = async (n, yaw, hand) => { for (let i = 0; i < n; i++) { t.landmarks = face; t.poseImage = hand; t.raw = raw(yaw); t.seq++; await new Promise((r) => setTimeout(r, 33)); } };
    await frames(40, 0.2, body(0.5, 0.95));
    const before = app.filter.pose.headYaw;
    await frames(30, 1.2, body(0.5, 0.42));
    return { before, during: app.filter.pose.headYaw, occluded: app.filter.pose.occluded, status: document.getElementById('status')?.textContent || '' };
  });
  await page.close();
  assert.ok(r.occluded, JSON.stringify(r));
  assert.ok(Math.abs(r.during - r.before) < 0.1, JSON.stringify(r));
  assert.match(r.status, /Mão na frente do rosto/);
});

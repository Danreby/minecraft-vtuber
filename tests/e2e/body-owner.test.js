// The whole app with the real models: whose arms move the avatar? (Rendered people on a fake webcam.)
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { launch } = require('../helpers/browser.js');
const { installPeopleCam } = require('../helpers/people-cam.js');

let b;
before(async () => { b = await launch(); });
after(async () => { await b?.close(); });

async function open(query = '') {
  const page = await b.context.newPage();
  await page.goto(`${b.base}/${query}`);
  await page.waitForFunction(() => window.app?.pose, null, { timeout: 30000 });
  await page.evaluate(installPeopleCam);
  return page;
}
const start = async (page, people, opts) => {
  await page.evaluate(([p, o]) => { peopleCam.show(p, o); app.settings.tracking.mirror = false; return app.startCamera(); }, [people, opts]);
  await page.waitForFunction(() => app.tracker.running && app.tracker.raw && app.tracker.poseMs > 0, null, { timeout: 60000 });
};
const state = (page) => page.evaluate(() => ({
  left: app.pose.arms.left.seen, right: app.pose.arms.right.seen, noseX: app.tracker.poseImage?.[0].x ?? null, faceX: app.tracker.landmarks?.[1].x ?? null,
  bodies: app.tracker._bodies, mode: app.tracker.mode,
  wrists: app.tracker.poseImage && [15, 16].map((i) => { const p = app.tracker.poseImage[i]; return [p.x, p.y, p.visibility, p.presence].map((v) => +v.toFixed(2)); }),
}));
const ME = { arms: 'down', x: 0.2, z: 0 }, BEHIND = { arms: 'up', x: -0.45, z: -0.9 };

for (const query of ['', '?noworker']) {
  test(`a friend already in the picture does not lend you their arms (${query || 'worker'})`, async () => {
    const page = await open(query);
    // The friend alone, waving, until the body tracker has locked onto them. Then you sit down.
    await page.evaluate((p) => { peopleCam.show(p); app.settings.tracking.mirror = false; return app.startCamera(); }, [BEHIND]);
    await page.waitForFunction(() => app.tracker.running && app.tracker.poseMs > 0, null, { timeout: 60000 });
    await page.waitForTimeout(3000);
    await page.evaluate((p) => peopleCam.show(p), [BEHIND, ME]);
    await page.waitForFunction(() => app.tracker.landmarks && Math.abs(app.tracker.landmarks[1].x - 0.655) < 0.03, null, { timeout: 20000 });
    await page.waitForTimeout(500);
    const seen = [];
    for (let i = 0; i < 25; i++) { seen.push(await state(page)); await page.waitForTimeout(150); }
    const last = JSON.stringify(seen.at(-1));
    const other = seen.filter((s) => s.noseX !== null && Math.abs(s.noseX - s.faceX) > 0.12).length;
    assert.equal(other, 0, `someone else's body: ${last}`);
    assert.ok(seen.slice(-5).every((s) => s.noseX !== null), `your body was found: ${last}`);
    // Raise your arms, with the friend still there: those count.
    await page.evaluate((p) => peopleCam.show(p), [BEHIND, { ...ME, arms: 'up' }]);
    await page.waitForFunction(() => app.pose.arms.left.seen && app.pose.arms.right.seen, null, { timeout: 20000 });
    const s = await state(page);
    assert.ok(Math.abs(s.noseX - s.faceX) < 0.12, JSON.stringify(s));
    await page.close();
  });
}

test('your raised arms are followed', async () => {
  const page = await open();
  await start(page, [{ arms: 'up' }]);
  await page.waitForFunction(() => app.pose.arms.left.seen && app.pose.arms.right.seen, null, { timeout: 20000 });
  await page.close();
});

test('arms that are not in view stay at rest', async () => {
  const page = await open();
  await start(page, [{ arms: 'up', hideLeft: true }]);
  for (const [name, people, opts, side] of [
    ['no left arm', [{ arms: 'up', hideLeft: true }], {}, 'left'],
  ]) {
    await page.evaluate(([p, o]) => peopleCam.show(p, o), [people, opts]);
    await page.waitForTimeout(2500);
    let left = 0, right = 0, s;
    for (let i = 0; i < 20; i++) { s = await state(page); left += s.left; right += s.right; await page.waitForTimeout(100); }
    assert.equal({ left, right }[side], 0, `${name}: ${JSON.stringify(s)}`);
  }
  await page.close();
});

test('the avatar\'s arms point where yours do; hidden behind a desk they hang down', async () => {
  const page = await open();
  await start(page, [{ arms: 'up' }]);
  await page.waitForFunction(() => app.pose.arms.left.w > 0.95 && app.pose.arms.right.w > 0.95, null, { timeout: 20000 });
  await page.waitForTimeout(1000);
  const measure = () => page.evaluate(async () => {
    const { Vector3 } = await import('three');
    const deg = (a, b) => a.angleTo(b) * 57.3, out = {};
    for (const [side, s] of [['left', 1], ['right', -1]]) {
      const a = app.pose.arms[side], down = () => new Vector3(0, -1, 0);
      const u = down().applyQuaternion(a.q), f = down().applyQuaternion(a.qe).applyQuaternion(a.q);
      out[side] = { w: a.w, upper: deg(u, new Vector3(s * 0.23, -0.12, 0.05)), fore: deg(f, new Vector3(s * 0.03, 0.27, 0.05)), drop: f.y };
    }
    return out;
  });
  const up = await measure();
  for (const side of ['left', 'right']) {
    assert.ok(up[side].upper < 15, `${side} upper arm: ${JSON.stringify(up)}`);
    assert.ok(up[side].fore < 20, `${side} forearm: ${JSON.stringify(up)}`);
  }
  await page.evaluate(() => peopleCam.show([{ arms: 'down' }], { desk: true }));
  await page.waitForTimeout(3500);
  const desk = await measure();
  for (const side of ['left', 'right']) assert.ok(desk[side].w < 0.05 || desk[side].drop < -0.7, `${side}: ${JSON.stringify(desk)}`);
  await page.close();
});

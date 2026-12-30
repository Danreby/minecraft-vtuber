// Features brought in from the original project (v1.0.5): preset poses, hair motion, camera follow.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { launch, watchErrors } = require('../helpers/browser.js');

let b, page, errors;
before(async () => {
  b = await launch();
  page = await b.context.newPage();
  errors = watchErrors(page);
  await page.goto(`${b.base}/`);
  await page.waitForSelector('#home', { state: 'visible', timeout: 30000 });
  await page.waitForFunction(() => window.app?.pose, null, { timeout: 30000 });
});
after(async () => { await b?.close(); });

test('key 1 waves, the Início button shows it, and pressing again lets go', async () => {
  await page.locator('#stage').click({ position: { x: 900, y: 300 } }).catch(() => {});
  await page.keyboard.press('1');
  await page.waitForTimeout(600);
  const on = await page.evaluate(() => ({
    active: app.poses.active,
    pressed: document.querySelector('#home-poses [data-pose="wave"]').getAttribute('aria-pressed'),
    rightW: app.pose.arms.right.w, roll: app.pose.headRoll,
    key: document.querySelector('#home-poses [data-pose="wave"] kbd').textContent,
  }));
  assert.strictEqual(on.active, 'wave');
  assert.strictEqual(on.pressed, 'true');
  assert.strictEqual(on.key, '1');
  assert.ok(on.rightW > 0.9, `right arm raised: w ${on.rightW}`);
  await page.click('#home-poses [data-pose="wave"]');
  await page.waitForTimeout(600);
  const off = await page.evaluate(() => ({ active: app.poses.active, w: app.pose.arms.right.w }));
  assert.strictEqual(off.active, null);
  assert.ok(off.w < 0.05, `arm back down: w ${off.w}`);
});

test('a pose reaches the overlay without a hop, and lets go of its button by itself', async () => {
  const overlay = await b.context.newPage();
  await overlay.goto(`${b.base}/overlay`);
  await overlay.waitForFunction(() => window.app?.avatar?.groups, null, { timeout: 30000 });
  await page.bringToFront();
  await page.click('#home-poses [data-pose="cheer"]');
  await overlay.waitForFunction(() => app.remotePose?.arms?.right?.w > 0.9, null, { timeout: 15000, polling: 20 });
  assert.ok(await overlay.evaluate(() => Math.abs(app.avatar.groups.torso.position.y - 12) < 0.3), 'hips stay at 12');
  // The eyes smile there too, and the mouth stays shut.
  await overlay.waitForFunction(() => app._rp?.eyes?.happy > 0.8 && app._rp.mouthLevel === 0, null, { timeout: 15000, polling: 20 });
  await page.click('#home-poses [data-pose="bow"]');
  assert.strictEqual(await page.getAttribute('#home-poses [data-pose="bow"]', 'aria-pressed'), 'true');
  await page.waitForFunction(() => document.querySelector('#home-poses [data-pose="bow"]').getAttribute('aria-pressed') === 'false', null, { timeout: 20000 });
  await page.waitForFunction(() => !app.pose.body, null, { timeout: 10000 });
  await overlay.waitForFunction(() => Math.abs(app.avatar.groups.torso.position.y - 12) < 0.3, null, { timeout: 10000 });
  await overlay.close();
});

test('hair motion: the outer layer trails a head turn and settles', async () => {
  const r = await page.evaluate(async () => {
    app.settings.model.hair = true;
    app.rebuildModel();
    const av = app.avatar, bones = av.hairBones;
    if (!bones?.length) return { bones: 0 };
    const pose = { ...app.pose, headYaw: 0, t: 0 };
    let maxBend = 0;
    for (let i = 0; i < 30; i++) { pose.t = i / 60; pose.headYaw = i < 5 ? 0 : 0.8; av.update(pose, app.settings); maxBend = Math.max(maxBend, Math.abs(bones.at(-1).rotation.y)); }
    for (let i = 30; i < 400; i++) { pose.t = i / 60; av.update(pose, app.settings); }
    return { bones: bones.length, skinned: av.meshes.head.isSkinnedMesh, maxBend, rest: Math.abs(bones.at(-1).rotation.y) };
  });
  assert.ok(r.bones > 0 && r.skinned, JSON.stringify(r));
  assert.ok(r.maxBend > 0.01, `hair should trail the turn: ${r.maxBend}`);
  assert.ok(r.rest < 0.002, `hair should settle: ${r.rest}`);
});

test('camera follow keeps the camera on the face as the head turns', async () => {
  const r = await page.evaluate(() => {
    app.settings.scene.follow = true;
    app.anchorFollow({ headYaw: 0, headPitch: 0 });
    app.followCamera({ headYaw: 0, headPitch: 0 });
    const a = app.stage.camera.position.clone();
    app.followCamera({ headYaw: 0.6, headPitch: 0 });
    const c = app.stage.camera.position.clone();
    app.settings.scene.follow = false;
    return { moved: a.distanceTo(c) };
  });
  assert.ok(r.moved > 1, `camera moved with the head: ${r.moved}`);
});

test('face editor: paint the back of the head with "Edit the whole head"', async () => {
  const box = await page.evaluate(() => {
    app.editor.toggle(true);
    const el = app.editor.el;
    const whole = el.querySelector('.fe-whole');
    whole.checked = true; whole.dispatchEvent(new Event('change'));
    el.querySelector('[data-side="back"]').click();
    const c = app.editor.canvas.getBoundingClientRect();
    const front = JSON.stringify(app.settings.face.patches[app.editor.tab] || null);
    return { x: c.left, y: c.top, sidesShown: !el.querySelector('.fe-sides').hidden, front };
  });
  assert.ok(box.sidesShown, 'side buttons show');
  await page.mouse.click(box.x + 3, box.y + 3);
  const r = await page.evaluate(() => {
    const back = app.settings.face.sides?.[app.editor.tab]?.back;
    app.editor.toggle(false);
    return { painted: !!back?.[0], front: JSON.stringify(app.settings.face.patches[app.editor.tab] || null) };
  });
  assert.ok(r.painted, JSON.stringify(r));
  assert.strictEqual(r.front, box.front, 'the face itself is untouched');
});

test('no page errors', () => {
  assert.deepStrictEqual(errors.filter((e) => !/404|XNNPACK/.test(e)), []);   // 404: no saved state yet
});

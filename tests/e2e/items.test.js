// Accessories and hand items on the avatar, in the control page and the overlay.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { launch, watchErrors } = require('../helpers/browser.js');

let b, control, overlay;
before(async () => {
  b = await launch();
  overlay = await b.context.newPage();
  watchErrors(overlay);
  await overlay.goto(`${b.base}/overlay?testhooks`);
  control = await b.context.newPage();
  watchErrors(control);
  await control.goto(`${b.base}/?testhooks`);
  await control.waitForFunction(() => window.__mcvt?.rig && window.app?.link?.connected, null, { timeout: 30000 });
  await overlay.waitForFunction(() => window.__mcvt?.rig, null, { timeout: 30000 });
});
after(async () => { await b?.close(); });

test('a head accessory shows on the control page and on the overlay', async () => {
  await control.evaluate(() => { app.settings.items.head = ['cartola']; return app.applyItems(); });
  assert.strictEqual(await control.evaluate(() => __mcvt.rig.nodes.head.length), 1);
  await overlay.waitForFunction(() => __mcvt.rig.nodes.head.length === 1, null, { timeout: 5000 });
  const parentIsHead = await overlay.evaluate(() => __mcvt.rig.nodes.head[0].parent === app.avatar.groups.head);
  assert.strictEqual(parentIsHead, true);
});

test('the hand item stays on the hand after the model is rebuilt', async () => {
  await control.evaluate(() => { app.settings.items.hand = 'microfone'; app.settings.items.handSide = 'right'; return app.applyItems(); });
  for (const elbows of [false, true]) {
    const ok = await control.evaluate((e) => {
      app.settings.model.elbows = e;
      app.rebuildModel();
      const n = __mcvt.rig.nodes.hand.right;
      return !!n && n.parent === app.avatar.handAnchor('right');
    }, elbows);
    assert.strictEqual(ok, true, `elbows ${elbows}`);
  }
});

test('the item shows only in the chosen hand, and only while it is closed', async () => {
  const vis = () => control.evaluate(() => ({ left: __mcvt.rig.nodes.hand.left.visible, right: __mcvt.rig.nodes.hand.right.visible }));
  assert.deepStrictEqual(await vis(), { left: false, right: false });
  await control.evaluate(() => __mcvt.setHand('left', true));
  assert.deepStrictEqual(await vis(), { left: false, right: false }, 'left hand is not the chosen one');
  await control.evaluate(() => __mcvt.setHand('right', true));
  assert.deepStrictEqual(await vis(), { left: false, right: true });
  await control.evaluate(() => __mcvt.setHand('right', false));
  assert.deepStrictEqual(await vis(), { left: false, right: false });
});

test('the closed hand reaches the overlay', async () => {
  await control.evaluate(() => __mcvt.setHand('right', true));
  await overlay.waitForFunction(() => __mcvt.rig.nodes.hand.right?.visible === true, null, { timeout: 5000 });
  await control.evaluate(() => __mcvt.setHand('right', false));
  await overlay.waitForFunction(() => __mcvt.rig.nodes.hand.right?.visible === false, null, { timeout: 5000 });
});

test('choosing no hand item removes the hand nodes', async () => {
  await control.evaluate(() => { app.settings.items.hand = null; return app.applyItems(); });
  assert.deepStrictEqual(await control.evaluate(() => [__mcvt.rig.nodes.hand.left, __mcvt.rig.nodes.hand.right]), [null, null]);
});

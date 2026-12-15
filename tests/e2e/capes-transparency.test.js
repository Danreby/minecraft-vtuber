// Capes and transparent skin pixels in the real app (both from the original project).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { launch, watchErrors } = require('../helpers/browser.js');

let b, page, errors;
before(async () => {
  b = await launch();
  page = await b.context.newPage();
  errors = watchErrors(page);
  await page.route('**/api/capes', (r) => r.fulfill({ json: { offline: true, capes: [{ name: 'Saved', group: 'x', hash: 'a', cached: true }, { name: 'Remote', group: 'x', hash: 'b', cached: false }] } }));
  await page.route('**/api/cape/*', async (r) => r.fulfill({ contentType: 'image/png', body: await capePng() }));
  await page.goto(`${b.base}/`);
  await page.waitForFunction(() => window.app?.pose, null, { timeout: 30000 });
});
after(async () => { await b?.close(); });

const capePng = async () => Buffer.from(await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 32;
  const g = c.getContext('2d'); g.fillStyle = '#b02e26'; g.fillRect(0, 0, 64, 32);
  return c.toDataURL('image/png').split(',')[1];
}), 'base64');

test('transparent pixels leave holes until the setting is turned off', async () => {
  const r = await page.evaluate(async () => {
    const { skinFromDataURL } = await import('/src/skin.js');
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'); g.drawImage(app.skin.canvas, 0, 0);
    g.clearRect(20, 20, 8, 4);   // a window through the chest
    g.clearRect(16, 32, 24, 16);
    const keep = app.skin;
    app.skin = await skinFromDataURL(c.toDataURL('image/png'));
    const faces = (on) => { app.settings.model.transparent = on; app.rebuildModel(); return app.avatar.meshes.body.geometry.index.count / 6; };
    const out = { off: faces(false), on: faces(true) };
    app.skin = keep; app.rebuildModel();
    return out;
  });
  assert.strictEqual(r.off - r.on, 32);
});

test('cape menu: usable offline, on top of the panel in a narrow window, and thickness applies', async () => {
  await page.setViewportSize({ width: 560, height: 700 });
  await page.evaluate(() => { app.showAdvanced(true); app.capePicker.toggle(true); });
  await page.waitForFunction(() => [...document.querySelectorAll('#cape-picker .cp-tile:not(:disabled)')].some((e) => /Saved/.test(e.textContent)), null, { timeout: 10000 });
  const r = await page.evaluate(() => {
    const el = document.getElementById('cape-picker'), box = el.getBoundingClientRect();
    return { text: el.textContent, left: box.left, right: box.right, onTop: el.contains(document.elementFromPoint(box.right - 20, box.top + 60)) };
  });
  assert.ok(!/Remote/.test(r.text), 'capes not saved are hidden offline');
  assert.match(r.text, /No internet connection/);
  assert.ok(r.left >= 0 && r.right <= 560 && r.onTop, JSON.stringify({ ...r, text: '' }));
  await page.click('#cape-picker .cp-tile:has-text("Saved")');
  await page.waitForFunction(() => app.avatar.meshes.cape, null, { timeout: 10000 });
  await page.evaluate(() => { app.settings.cape.thickness = 2; });
  await page.waitForFunction(() => app.avatar.meshes.cape.scale.z === 2, null, { timeout: 5000 });
  await page.setViewportSize({ width: 1400, height: 860 });
});

test('no page errors', () => {
  assert.deepStrictEqual(errors.filter((e) => !/404|XNNPACK/.test(e)), []);
});

// The Portuguese home screen: guided setup and the Streamlabs card. Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { launch, watchErrors } = require('../helpers/browser.js');
const zlib = require('node:zlib');

/** A w×h RGBA PNG (opaque magenta with a transparent corner), built by hand. */
function png(w, h) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([255, 0, 255, x === 0 && y === 0 ? 0 : 255], y * (w * 4 + 1) + 1 + x * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('mcvt.settings.v1')));

let b, page, errors;

before(async () => {
  b = await launch();
  page = await b.context.newPage();
  errors = watchErrors(page);
  await page.goto(`${b.base}/`);
  await page.waitForSelector('#home', { state: 'visible', timeout: 30000 });
});
after(async () => { await b?.close(); });

test('shows the setup steps', async () => {
  const titles = await page.$$eval('#home .home-step h2', (els) => els.map((e) => e.textContent.trim()));
  assert.deepStrictEqual(titles, ['Skin', 'Câmera', 'Microfone', 'Rosto', 'Itens', 'Poses', 'Já volto', 'Streamlabs', 'Alertas', 'Chat']);
});

test('the advanced panel starts hidden and toggles', async () => {
  assert.strictEqual(await page.isVisible('#advanced-panel'), false);
  await page.click('#home-advanced');
  assert.strictEqual(await page.isVisible('#advanced-panel'), true);
  assert.strictEqual(await page.getAttribute('#home-advanced', 'aria-pressed'), 'true');
  await page.click('#home-advanced');
  assert.strictEqual(await page.isVisible('#advanced-panel'), false);
});

test('copy link puts the overlay URL on the clipboard', async () => {
  await page.click('#home-copy');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  assert.strictEqual(text, `${b.base}/overlay`);
});

test('opening the overlay marks Streamlabs as connected', async () => {
  const overlay = await b.context.newPage();
  await overlay.goto(`${b.base}/overlay`);
  await page.waitForFunction(() => document.querySelector('#home-obs-state')?.textContent.includes('Streamlabs conectado'), null, { timeout: 5000 });
  assert.strictEqual(await overlay.isVisible('#home'), false);
  const bg = await overlay.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.strictEqual(bg, 'rgba(0, 0, 0, 0)');
  await overlay.close();
});

test('choosing Leve saves the light performance settings', async () => {
  await page.selectOption('#home-tier', 'leve');
  await page.waitForTimeout(600);   // settings are saved with a short delay
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('mcvt.settings.v1')));
  assert.strictEqual(saved.perf.bodyEvery, 3);
  assert.strictEqual(saved.perf.tier, 'leve');
  assert.strictEqual(saved.arms.quality, 'lite');
});

test('calibrating without a face explains what to do', async () => {
  assert.strictEqual(await page.isDisabled('#home-calibrate'), true);
});

test('H hides the home screen', async () => {
  await page.click('canvas#stage', { position: { x: 900, y: 400 } });
  await page.keyboard.press('h');
  assert.strictEqual(await page.isVisible('#home'), false);
  await page.keyboard.press('h');
  assert.strictEqual(await page.isVisible('#home'), true);
});

test('turning on a head accessory saves it', async () => {
  const tile = '#home-items [data-item="cartola"]';
  await page.click(tile);
  assert.strictEqual(await page.getAttribute(tile, 'aria-pressed'), 'true');
  await page.waitForTimeout(600);
  assert.ok((await saved()).items.head.includes('cartola'));
});

test('choosing a hand item and a hand saves them', async () => {
  await page.selectOption('#home-hand-item', 'microfone');
  await page.selectOption('#home-hand-side', 'left');
  await page.waitForTimeout(600);
  const it = (await saved()).items;
  assert.strictEqual(it.hand, 'microfone');
  assert.strictEqual(it.handSide, 'left');
  assert.match(await page.textContent('#home-hand-state'), /\S/);
});

test('a PNG that is too big is refused with a message', async () => {
  await page.selectOption('#home-png-slot', 'topo');
  await page.setInputFiles('#home-png-file', { name: 'grande.png', mimeType: 'image/png', buffer: png(64, 64) });
  await page.waitForFunction(() => /32/.test(document.getElementById('home-png-note').textContent), null, { timeout: 5000 });
  assert.strictEqual((await saved()).items.custom.length, 0);
});

test('a PNG the browser cannot read gets a message, not a silent failure', async () => {
  await page.evaluate(() => {
    const real = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function () {
      FileReader.prototype.readAsDataURL = real;   // only this once
      setTimeout(() => this.onerror?.(new Event('error')));
    };
  });
  await page.selectOption('#home-png-slot', 'topo');
  await page.setInputFiles('#home-png-file', { name: 'ilegivel.png', mimeType: 'image/png', buffer: png(16, 16) });
  await page.waitForFunction(() => /ler esse arquivo/.test(document.getElementById('home-png-note').textContent), null, { timeout: 5000 });
  assert.strictEqual((await saved()).items.custom.length, 0);
});

test('a small PNG becomes a new accessory, turned on', async () => {
  await page.selectOption('#home-png-slot', 'topo');
  await page.setInputFiles('#home-png-file', { name: 'chapeu.png', mimeType: 'image/png', buffer: png(16, 16) });
  await page.waitForFunction(() => document.querySelectorAll('#home-items [data-custom]').length === 1, null, { timeout: 5000 });
  const tile = '#home-items [data-custom]';
  assert.strictEqual(await page.getAttribute(tile, 'aria-pressed'), 'true');
  assert.match(await page.textContent(tile), /chapeu/);
  await page.waitForTimeout(600);
  const it = (await saved()).items;
  assert.strictEqual(it.custom.length, 1);
  assert.ok(it.head.includes(it.custom[0].id));
});

test('fine tuning moves the chosen item and can reset it', async () => {
  await page.click('#home-adjust');
  await page.selectOption('#home-adjust-item', 'cartola');
  await page.fill('#home-adjust-y', '3');
  await page.dispatchEvent('#home-adjust-y', 'input');
  await page.waitForTimeout(600);
  assert.strictEqual((await saved()).items.adjust.cartola.pos[1], 3);
  await page.click('#home-adjust-reset');
  await page.waitForTimeout(600);
  assert.strictEqual((await saved()).items.adjust.cartola, undefined);
});

test('no page errors', () => {
  assert.deepStrictEqual(errors.filter((e) => !/404|XNNPACK/.test(e)), []);
});

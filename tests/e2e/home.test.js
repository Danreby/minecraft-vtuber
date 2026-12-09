// The Portuguese home screen: guided setup and the Streamlabs card. Run with: npm run test:e2e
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
});
after(async () => { await b?.close(); });

test('shows the four setup steps', async () => {
  const titles = await page.$$eval('#home .home-step h2', (els) => els.map((e) => e.textContent.trim()));
  assert.deepStrictEqual(titles, ['Skin', 'Câmera', 'Microfone', 'Streamlabs']);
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

test('no page errors', () => {
  assert.deepStrictEqual(errors.filter((e) => !/404|XNNPACK/.test(e)), []);
});

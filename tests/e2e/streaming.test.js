// For the stream: alerts make the model react on the overlay, "Já volto", one link per scene, and the
// overlay's own report. Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, watchErrors } = require('../helpers/browser.js');

let b, page, overlay, errors;
const says = (p, text) => p.waitForFunction((t) => { const e = document.querySelector('#bubble'); return e.classList.contains('show') === !!t && (!t || e.textContent.includes(t)); }, text, { timeout: 15000 });

before(async () => {
  b = await launch();
  page = await b.context.newPage();
  errors = watchErrors(page);
  await page.goto(`${b.base}/`);
  await page.waitForFunction(() => window.app?.home && app.link.connected, null, { timeout: 30000 });
  await page.evaluate(() => { app.settings.stream.seconds = 3; app.save(); });
  overlay = await b.context.newPage();
  await overlay.goto(`${b.base}/overlay?cam=head&turn=left`);
  await page.waitForFunction(() => app.overlays === 1, null, { timeout: 30000 });
});
after(async () => { await b?.close(); });

test('a test alert plays its pose and thanks on the overlay, inside the picture, then ends', async () => {
  await page.click('[data-test="donation"]');
  await page.waitForFunction(() => app.poses.active === 'heart', null, { timeout: 5000 });
  await says(overlay, 'Valeu pela doação de R$ 10,00, Steve!');
  await overlay.waitForTimeout(400);
  const box = await overlay.evaluate(() => { const r = document.querySelector('#bubble').getBoundingClientRect(); return { l: r.left, t: r.top, r: innerWidth - r.right, b: innerHeight - r.bottom }; });
  assert.ok(Object.values(box).every((v) => v >= 0), JSON.stringify(box));
  await page.waitForFunction(() => app.poses.active === null, null, { timeout: 15000 });
  await says(overlay, '');
});

test('a real alert obeys the switches: another pose, or none of it', async () => {
  await page.selectOption('#home-alert-follow', 'dab');
  await page.evaluate(() => app.onLink({ type: 'alert', alert: { kind: 'follow', name: '<b>Ana</b>' } }));
  await says(page, '<b>Ana</b>');   // text, not markup
  assert.equal(await page.evaluate(() => app.poses.active), 'dab');
  await page.waitForFunction(() => !app.reactions.now, null, { timeout: 15000 });
  await page.uncheck('#home-react');
  await page.evaluate(() => app.onLink({ type: 'alert', alert: { kind: 'follow', name: 'Bia' } }));
  assert.equal(await page.evaluate(() => app.reactions.queue.length), 0);
  await page.check('#home-react');
});

test('"Já volto" sleeps with its own words, survives an alert, and wakes', async () => {
  await page.fill('#home-away-text', 'Fui tomar água');
  await page.click('#home-away');
  await says(overlay, 'Fui tomar água');
  assert.equal(await page.getAttribute('#home-away', 'aria-pressed'), 'true');
  await page.click('[data-test="bits"]');
  await says(overlay, 'bits');
  assert.equal(await page.getAttribute('#home-away', 'aria-pressed'), 'true', 'still away during the reaction');
  await says(overlay, 'Fui tomar água');
  await page.locator('#home-away').focus();
  await page.keyboard.press('b');
  await says(overlay, '');
  assert.equal(await page.evaluate(() => app.away), false);
});

test('each link keeps its own framing while the app\'s camera moves', async () => {
  await page.selectOption('#home-frame', 'head');
  await page.selectOption('#home-turn', 'left');
  await page.click('#home-copy');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `${b.base}/overlay?cam=head&turn=left`);
  const cam = () => overlay.evaluate(() => app.stage.getCamera().pos);
  const was = await cam();
  assert.ok(Math.abs(was[0]) > 5, `turned: ${was}`);
  await page.evaluate(() => app.setView('full'));
  await overlay.waitForFunction(() => app.settings.scene.camera?.pos[2] === 100, null, { timeout: 10000 });
  assert.deepEqual(await cam(), was);
  await page.selectOption('#home-frame', '');
  assert.equal(await page.isDisabled('#home-turn'), true);
  assert.equal(await page.inputValue('#home-url'), `${b.base}/overlay`);
});

test('the overlay reports its frame rate, and being live without a camera is pointed out', async () => {
  await page.waitForFunction(() => /conectado · \d+ fps/.test(document.querySelector('#home-obs-state').textContent), null, { timeout: 15000 });
  await overlay.evaluate(() => window.dispatchEvent(new CustomEvent('obsStreamingStarted')));
  await page.waitForFunction(() => document.querySelector('#home-obs-state').textContent === 'Ao vivo sem câmera', null, { timeout: 15000 });
});

test('a pasted token is cleared from the screen and never reaches the settings', async () => {
  const seen = [];
  await page.route('**/api/streamlabs', (route) => { seen.push([route.request().method(), route.request().postData()]); return route.fulfill({ status: 204 }); });
  await page.fill('#home-token', '  fake-token-1234567890 ');
  await page.click('#home-token-form button');
  await page.waitForFunction(() => document.querySelector('#home-token').value === '');
  assert.deepEqual(seen, [['PUT', '{"token":"fake-token-1234567890"}']]);
  assert.ok(!(await page.evaluate(() => JSON.stringify(app.settings) + JSON.stringify(localStorage))).includes('fake-token'));
  await page.evaluate(() => app.onLink({ type: 'streamlabs', status: 'on' }));
  assert.equal(await page.isVisible('#home-token-form'), false);
  assert.equal(await page.isVisible('#home-token-forget'), true);
  await page.evaluate(() => app.onLink({ type: 'streamlabs', status: 'bad-token' }));
  assert.equal(await page.textContent('#home-alerts-state'), 'Token recusado');
  assert.equal(await page.isVisible('#home-token-form'), true);
});

test('your own words show in the bubble', async () => {
  await page.click('[data-step="alerts"] summary');
  await page.fill('#home-text-raid', 'Invasão de {nome}: {quantidade}!');
  await page.click('[data-test="raid"]');
  await says(overlay, 'Invasão de Steve: 25!');
  await page.waitForFunction(() => !app.reactions.now && !app.poses.def, null, { timeout: 20000 });
});

test('a link from another program plays a pose, once', async () => {
  await page.selectOption('#home-action', 'aplaudir');
  await page.click('#home-action-copy');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(link, `${b.base}/api/acao/aplaudir`);
  assert.equal((await fetch(link)).status, 204);
  await page.waitForFunction(() => app.poses.active === 'clap', null, { timeout: 5000 });
  await page.waitForFunction(() => app.poses.active === null, null, { timeout: 15000 });
});

test('the chat asks for poses, but not over an alert or a nap', async () => {
  await page.evaluate(() => { app.chat.url = 'ws://127.0.0.1:9/'; });   // never the real Twitch
  await page.fill('#home-channel', 'https://www.twitch.tv/MeuCanal');
  await page.click('#home-chat-toggle');
  assert.equal(await page.evaluate(() => app.settings.stream.chatChannel), 'meucanal');
  assert.equal(await page.textContent('#home-chat-toggle'), 'Desligar');
  const say = (cmd) => page.evaluate((c) => { app.chat.lastAt = -Infinity; app.chat.read(`:ana!ana@x PRIVMSG #meucanal :!${c}`); return app.poses.active; }, cmd);
  assert.equal(await say('dab'), 'dab');
  assert.equal(await say('acenar'), 'dab', 'one at a time');
  await page.waitForFunction(() => !app.poses.active, null, { timeout: 15000 });
  await page.click('#home-away');
  assert.equal(await say('acenar'), 'away');
  await page.click('#home-away');
  await page.click('#home-chat-toggle');
  assert.deepEqual(await page.evaluate(() => [app.settings.stream.chatChannel, app.chat.status]), ['', 'off']);
});

test('no page errors', () => { assert.deepEqual(errors.filter((e) => !/404|XNNPACK|127\.0\.0\.1:9/.test(e)), []); });

test('no two elements share an id', async () => {
  assert.deepEqual(await page.evaluate(() => { const ids = [...document.querySelectorAll('[id]')].map((e) => e.id); return ids.filter((id, i) => ids.indexOf(id) !== i); }), []);
});

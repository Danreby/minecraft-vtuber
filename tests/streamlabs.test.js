// Streamlabs alerts: reading events, and the connection against a stand-in for its socket server.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const { start } = require('../server.js');
const { readAlerts, createStreamlabs } = require('../streamlabs.js');

const TOKEN = 'good-token-1234567890';
const cleanups = [];
after(async () => { for (const c of cleanups.reverse()) await c(); });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mcvt-sl-')); cleanups.push(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const until = async (fn, what) => { for (let i = 0; i < 200; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); } throw new Error(`never happened: ${what}`); };

/** Speaks the frames sockets.streamlabs.com does (the open and refusal frames are copied from the real one). */
async function fakeStreamlabs() {
  const wss = new WebSocket.Server({ port: 0, host: '127.0.0.1' });
  await new Promise((r) => wss.once('listening', r));
  const each = (fn) => { for (const c of wss.clients) fn(c); };
  const fake = {
    pings: 0, joins: 0, url: `ws://127.0.0.1:${wss.address().port}/`,
    send: (data) => each((c) => c.send(`42${JSON.stringify(['event', data])}`)),
    drop: () => each((c) => c.terminate()),
  };
  wss.on('connection', (ws, req) => {
    fake.joins++;
    ws.on('message', (m) => { if (String(m) === '2') { fake.pings++; ws.send('3'); } });
    ws.send('0{"sid":"x","upgrades":[],"pingInterval":1000,"pingTimeout":5000}');
    ws.send(new URL(req.url, 'http://x').searchParams.get('token') === TOKEN ? '40' : '44"Authentication error"');
  });
  cleanups.push(() => new Promise((r) => { fake.drop(); wss.close(r); }));
  return fake;
}

async function serve(options) {
  const dataDir = tmp();
  const srv = await start({ port: 0, dataDir, quiet: true, ...options });
  cleanups.push(() => srv.close());
  const join = async (role) => {
    const ws = new WebSocket(`ws://localhost:${srv.port}/ws`), got = [];
    ws.on('message', (m) => got.push(JSON.parse(m)));
    await new Promise((r) => ws.once('open', r));
    ws.send(JSON.stringify({ type: 'hello', role }));
    return { ws, got };
  };
  return { srv, dataDir, join, base: `http://localhost:${srv.port}` };
}

test('reads the documented events', () => {
  const one = (e) => { const [{ key, ...a }] = readAlerts(e); return a; };
  assert.deepEqual(one({ type: 'follow', for: 'twitch_account', message: [{ name: 'Ana', _id: '1' }] }), { kind: 'follow', name: 'Ana', amount: '', count: 0, gift: false });
  assert.deepEqual(one({ type: 'subscription', message: [{ name: 'Ana', months: 7, sub_type: 'resub' }] }), { kind: 'sub', name: 'Ana', amount: '', count: 7, gift: false });
  assert.deepEqual(one({ type: 'donation', message: [{ name: 'Ana', amount: '13.37', formatted_amount: '$13.37' }] }), { kind: 'donation', name: 'Ana', amount: '$13.37', count: 0, gift: false });
  assert.equal(one({ type: 'superchat', message: [{ name: 'Ana', amount: '2000000', displayString: '$2.00' }] }).amount, '$2.00');
  assert.equal(one({ type: 'bits', message: [{ name: 'Ana', amount: '100' }] }).count, 100);
  assert.equal(one({ type: 'raid', message: [{ name: 'Ana', raiders: 138 }] }).count, 138);
  assert.equal(one({ type: 'subscription', message: [{ name: 'Bia', gifter: 'Ana', months: 1 }] }).name, 'Ana');
});

test('ignores other events, and cleans what goes on stream', () => {
  for (const e of [null, 'x', {}, { type: 'streamlabels', message: [{ name: 'x' }] }, { type: 'constructor', message: [{ name: 'x' }] }, { type: 'follow' }, { type: 'follow', message: [null, {}] }]) assert.deepEqual(readAlerts(e), []);
  const [a] = readAlerts({ type: 'donation', message: [{ name: `a\u202e\n${'b'.repeat(99)}`, amount: 1, currency: 'BRL', message: 'something rude' }] });
  assert.equal(a.name.length, 32);
  assert.ok(!/[\u202e\n]/.test(a.name));
  assert.ok(!JSON.stringify(a).includes('rude'));
});

test('the server connects, passes alerts to the control page only, and never gives the token back', async () => {
  const fake = await fakeStreamlabs();
  const { dataDir, join, base } = await serve({ streamlabs: { url: fake.url, retryMin: 50 } });
  const api = (method, token, origin = base) => fetch(`${base}/api/streamlabs`, { method, headers: { Origin: origin }, body: token === undefined ? undefined : JSON.stringify({ token }) });
  const status = async () => (await api('GET')).json();
  const control = await join('control'), overlay = await join('overlay');
  await until(() => control.got.some((m) => m.type === 'streamlabs' && m.status === 'off'), 'first status');

  assert.equal((await api('PUT', TOKEN, 'https://evil.example')).status, 403);
  assert.equal((await api('PUT', 'short')).status, 400);
  assert.equal((await api('PUT', TOKEN)).status, 204);
  await until(() => control.got.some((m) => m.status === 'on'), 'connected');
  assert.deepEqual(await status(), { status: 'on' });

  const follow = { type: 'follow', message: [{ name: 'Ana', _id: 'e1' }] };
  fake.send(follow); fake.send(follow);   // sent twice: one reaction
  fake.send({ type: 'raid', message: [{ name: 'Bia', raiders: 5, _id: 'e2' }] });
  await until(() => control.got.some((m) => m.alert?.name === 'Bia'), 'the raid');
  assert.deepEqual(control.got.filter((m) => m.type === 'alert').map((m) => m.alert.name), ['Ana', 'Bia']);
  assert.ok(!overlay.got.some((m) => m.type === 'alert' || m.type === 'streamlabs'));
  assert.ok(!JSON.stringify([control.got, overlay.got]).includes(TOKEN));

  await until(() => fake.pings > 0, 'a ping');
  const joins = fake.joins;
  fake.drop();
  await until(() => fake.joins > joins, 'a reconnection');

  assert.equal((await api('PUT', 'wrong-token-1234567890')).status, 204);
  await until(async () => (await status()).status === 'bad-token', 'refusal');
  const tries = fake.joins;
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(fake.joins, tries, 'a refused token is not tried again');

  assert.equal((await api('DELETE')).status, 204);
  assert.ok(!fs.existsSync(path.join(dataDir, 'streamlabs.json')));
  assert.deepEqual(await status(), { status: 'off' });
});

test('the token is saved encrypted when the app can, and used again next time', async () => {
  const fake = await fakeStreamlabs(), dataDir = tmp();
  const secret = { encrypt: (s) => Buffer.from(s).toString('base64'), decrypt: (s) => Buffer.from(s, 'base64').toString() };
  const first = createStreamlabs({ dataDir, secret, url: fake.url });
  assert.ok(first.setToken(TOKEN));
  await until(() => first.status() === 'on', 'connected');
  first.close();
  assert.ok(!fs.readFileSync(path.join(dataDir, 'streamlabs.json'), 'utf8').includes(TOKEN));
  const again = createStreamlabs({ dataDir, secret, url: fake.url });
  again.connect();
  await until(() => again.status() === 'on', 'connected again');
  again.close();
  const broken = createStreamlabs({ dataDir, secret: { decrypt() { throw new Error('other user'); } }, url: fake.url });
  broken.connect();
  assert.equal(broken.status(), 'off');
});

test('what an overlay reports reaches the control page, trimmed to known fields', async () => {
  const { join } = await serve();
  const control = await join('control'), overlay = await join('overlay');
  overlay.ws.send(JSON.stringify({ type: 'overlay-status', fps: 59.6, live: true, junk: 'x' }));
  const { id, ...rest } = await until(() => control.got.find((x) => x.type === 'overlay-status'), 'the report');
  assert.ok(id > 0);
  assert.deepEqual(rest, { type: 'overlay-status', fps: 60, live: true });
});

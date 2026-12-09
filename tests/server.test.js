// Server routes and hardening. Run with: node --test tests/
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const { start } = require('../server.js');

let srv, port, dataDir;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcvt-test-'));
  fs.writeFileSync(path.join(dataDir, 'state.json'), '{"secret":1}');
  fs.mkdirSync(path.join(dataDir, 'browser'));
  fs.writeFileSync(path.join(dataDir, 'browser', 'x'), 'cookie');
  srv = await start({ port: 0, dataDir, quiet: true });
  port = srv.port;
});
after(async () => { await srv.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

/** Raw GET: the path is sent exactly as given (no normalisation). */
function get(p, host = `localhost:${port}`) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: p, method: 'GET', headers: { Host: host } }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '', body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('serves the control page', async () => {
  const r = await get('/');
  assert.strictEqual(r.status, 200);
  assert.match(r.type, /text\/html/);
});

test('serves the overlay page', async () => {
  assert.strictEqual((await get('/overlay')).status, 200);
});

test('serves app modules', async () => {
  assert.strictEqual((await get('/src/main.js')).status, 200);
});

test('state is served through the API', async () => {
  assert.strictEqual((await get('/api/state')).status, 200);
});

test('malformed URL gives 400 and the server survives', async () => {
  assert.strictEqual((await get('/%E0')).status, 400);
  assert.strictEqual((await get('/')).status, 200);
});

for (const p of ['/data/state.json', '/DATA/state.json', '/x/../data/state.json', '/Data/browser/x', '/src/../data/state.json']) {
  test(`blocks data folder: ${p}`, async () => {
    const r = await get(p);
    assert.strictEqual(r.status, 404);
    assert.ok(!r.body.includes('secret') && !r.body.includes('cookie'));
  });
}

test('blocks .git', async () => {
  assert.strictEqual((await get('/.git/config')).status, 404);
});

test('only serves the app folders', async () => {
  assert.strictEqual((await get('/package.json')).status, 404);
  assert.strictEqual((await get('/server.js')).status, 404);
});

test('rejects a foreign Host header (DNS rebinding)', async () => {
  assert.strictEqual((await get('/', `evil.example:${port}`)).status, 403);
});

test('accepts 127.0.0.1 as Host', async () => {
  assert.strictEqual((await get('/', `127.0.0.1:${port}`)).status, 200);
});

test('rejects a WebSocket with a foreign Host', async () => {
  const ok = await new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { Host: 'evil.example' } });
    ws.on('open', () => { ws.close(); resolve(true); });
    ws.on('error', () => resolve(false));
    ws.on('unexpected-response', () => resolve(false));
  });
  assert.strictEqual(ok, false);
});

test('accepts a WebSocket from the app', async () => {
  const ok = await new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { Host: `localhost:${port}` }, origin: `http://localhost:${port}` });
    ws.on('open', () => { ws.close(); resolve(true); });
    ws.on('error', () => resolve(false));
  });
  assert.strictEqual(ok, true);
});

test('start rejects with EADDRINUSE when the port is taken', async () => {
  await assert.rejects(start({ port, dataDir, quiet: true }), (e) => e.code === 'EADDRINUSE');
});

test('a background upload that cannot be saved answers 500 instead of crashing', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mcvt-bg-'));
  fs.mkdirSync(path.join(d, 'background.bin'));   // the rename onto it will fail
  const s = await start({ port: 0, dataDir: d, quiet: true });
  let uncaught = null;
  const onUncaught = (e) => { uncaught = e; };
  process.prependListener('uncaughtException', onUncaught);
  try {
    const status = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: s.port, path: '/api/background', method: 'PUT',
        headers: { Host: `localhost:${s.port}`, Origin: `http://localhost:${s.port}`, 'Content-Type': 'image/png' } }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end(Buffer.from([1, 2, 3]));
    });
    assert.strictEqual(uncaught, null);
    assert.strictEqual(status, 500);
  } finally {
    process.removeListener('uncaughtException', onUncaught);
    await s.close();
    fs.rmSync(d, { recursive: true, force: true });
  }
});

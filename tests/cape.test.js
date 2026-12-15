// Capes: which images count as one, and the server's cape list with and without internet.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { start } = require('../server.js');

test('cape formats are recognised, and big 2:1 photos are never capes', async () => {
  const { capeScale, capeFromDataURL } = await import('../src/cape.js');
  for (const [w, h, scale] of [[64, 32, 1], [128, 64, 2], [1024, 512, 16], [46, 22, 1], [92, 44, 2], [22, 17, 1],
    [1920, 960, 0], [4096, 2048, 0], [1920, 1080, 0], [64, 64, 0], [0, 0, 0]]) assert.equal(capeScale(w, h), scale, `${w}x${h}`);
  assert.equal(await capeFromDataURL('https://example.com/cape.png'), null, 'only embedded images');
});

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
async function withServer(capeGet, run) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcvt-cape-'));
  const srv = await start({ port: 0, dataDir, quiet: true, capeGet });
  try { await run(`http://localhost:${srv.port}`, dataDir); } finally { await srv.close(); fs.rmSync(dataDir, { recursive: true, force: true }); }
}
const [first, second] = require('../src/capes.json').capes;

test('offline: one failed request, then the list still opens and says which capes are saved', async () => {
  let calls = 0;
  const get = () => { calls++; return Promise.reject(Object.assign(new Error('ENOTFOUND'), { network: true })); };
  await withServer(get, async (base, dataDir) => {
    fs.writeFileSync(path.join(dataDir, 'capes', `${first.hash}.png`), PNG);
    const list = await (await fetch(`${base}/api/capes`)).json();
    assert.equal(list.offline, true);
    assert.equal(list.capes.find((c) => c.hash === first.hash).cached, true);
    assert.equal(list.capes.find((c) => c.hash === second.hash).cached, false);
    assert.equal((await fetch(`${base}/api/cape/${first.hash}`)).status, 200, 'saved cape works offline');
    assert.equal((await fetch(`${base}/api/cape/${second.hash}`)).status, 503);
    assert.equal(calls, 1, 'no more requests while offline');
  });
});

test('online: capes are downloaded once and only from the list', async () => {
  const urls = [];
  const get = (url) => { urls.push(url); return Promise.resolve(url.includes('mineskin') ? { status: 200, body: Buffer.from('{"capes":[]}') } : { status: 200, body: PNG }); };
  await withServer(get, async (base) => {
    for (let i = 0; i < 2; i++) assert.equal((await fetch(`${base}/api/cape/${first.hash}`)).status, 200);
    assert.equal(urls.length, 1);
    assert.equal((await fetch(`${base}/api/cape/${'a'.repeat(64)}`)).status, 404);
    assert.equal((await (await fetch(`${base}/api/capes`)).json()).offline, false);
  });
});

// Desktop app smoke tests: it opens, serves the overlay, and refuses to start twice on
// the same port. Run with: npm run test:e2e
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { _electron: electron } = require('playwright');
const { start } = require('../../server.js');

const ROOT = path.join(__dirname, '..', '..');
const env = (extra = {}) => ({ ...process.env, MCVT_TEST: '1', ...extra });

test('the app opens the control page and serves the overlay', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mcvt-app-'));
  const app = await electron.launch({ args: [path.join(ROOT, 'electron', 'main.js'), `--user-data-dir=${userData}`], env: env() });
  try {
    const win = await app.firstWindow();
    await win.waitForLoadState('domcontentloaded');
    await win.waitForFunction(() => !!window.app, null, { timeout: 30000 });
    assert.strictEqual(await win.title(), 'Minecraft VTuber');
    assert.strictEqual(await win.evaluate(() => window.desktop?.isApp), true);
    const r = await fetch('http://127.0.0.1:8417/overlay', { headers: { Host: 'localhost:8417' } });
    assert.strictEqual(r.status, 200);
  } finally {
    await app.close();
    fs.rmSync(userData, { recursive: true, force: true });
  }
});

test('the app exits with an error when port 8417 is taken', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcvt-busy-'));
  const srv = await start({ port: 8417, dataDir, quiet: true });
  try {
    const electronPath = require('electron');
    const code = await new Promise((resolve) => {
      const p = spawn(electronPath, [path.join(ROOT, 'electron', 'main.js')], { env: env() });
      const t = setTimeout(() => { p.kill(); resolve('timeout'); }, 10000);
      p.on('exit', (c) => { clearTimeout(t); resolve(c); });
    });
    assert.notStrictEqual(code, 'timeout');
    assert.notStrictEqual(code, 0);
  } finally {
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

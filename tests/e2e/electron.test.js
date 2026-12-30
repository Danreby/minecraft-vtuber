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

test('shortcuts that work during a game, links per scene, and the token kept encrypted', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mcvt-app-'));
  // Port 9 refuses: the pretend token never leaves this computer.
  const app = await electron.launch({ args: [path.join(ROOT, 'electron', 'main.js'), `--user-data-dir=${userData}`], env: env({ MCVT_STREAMLABS_URL: 'ws://127.0.0.1:9/' }) });
  const registered = (keys) => app.evaluate(({ globalShortcut }, ks) => ks.map((k) => globalShortcut.isRegistered(`Control+Alt+${k}`)), keys);
  try {
    const win = await app.firstWindow();
    await win.waitForFunction(() => window.app?.home && window.app.link.connected, null, { timeout: 30000 });
    assert.deepStrictEqual(await registered(['1', 'B', 'C']), [false, false, false]);   // off until asked for
    await win.check('#home-global');
    await win.waitForTimeout(500);
    const refused = await win.evaluate(() => document.querySelector('#toast')?.textContent || '');
    const on = await registered(['1', 'B', 'C']);
    // Another program on this computer may hold one of them; the app then has to say which.
    ['1', 'B', 'C'].forEach((k, i) => assert.ok(on[i] || refused.includes(`Ctrl+Alt+${k}`), `${k}: ${refused}`));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('hotkey', 'away'));
    await win.waitForFunction(() => window.app.away, null, { timeout: 5000 });
    await win.uncheck('#home-global');
    await win.waitForTimeout(500);
    assert.deepStrictEqual(await registered(['1', 'B', 'C']), [false, false, false]);

    // A stand-in for the clipboard: yours is left alone, and a locked screen doesn't matter.
    await app.evaluate(({ clipboard }) => { clipboard.writeText = (t) => { globalThis.copied = t; }; });
    const copied = () => app.evaluate(() => globalThis.copied);
    await win.selectOption('#home-frame', 'head');
    await win.click('#home-copy');
    await win.waitForTimeout(300);
    assert.strictEqual(await copied(), 'http://localhost:8417/overlay?cam=head');
    await win.selectOption('#home-action', 'aplaudir');
    await win.click('#home-action-copy');
    await win.waitForTimeout(300);
    assert.strictEqual(await copied(), 'http://localhost:8417/api/acao/aplaudir');
    await win.evaluate(() => window.desktop.copyOverlayUrl('https://evil.example/overlay'));
    assert.strictEqual(await copied(), 'http://localhost:8417/overlay');

    await win.fill('#home-token', 'pretend-token-1234567890');
    await win.click('#home-token-form button');
    await win.waitForFunction(() => document.querySelector('#home-alerts-state').textContent === 'Conectando…', null, { timeout: 5000 });
    const find = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? find(path.join(dir, e.name)) : e.name === 'streamlabs.json' ? [path.join(dir, e.name)] : []));
    const [file] = find(userData);
    assert.ok(file, 'the token was saved');
    const saved = fs.readFileSync(file, 'utf8');
    assert.strictEqual(JSON.parse(saved).encrypted, true);
    assert.ok(!saved.includes('pretend-token'));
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
      const p = spawn(electronPath, [path.join(ROOT, 'electron', 'main.js'), `--user-data-dir=${path.join(dataDir, 'profile')}`], { env: env() });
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

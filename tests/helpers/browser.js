// Shared Playwright setup: the installed Chrome with a fake webcam and mic, against a
// server started on a free port with a throwaway data folder.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { start } = require('../../server.js');

async function launch() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcvt-e2e-'));
  const srv = await start({ port: 0, dataDir, quiet: true });
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(process.env.MCVT_GPU ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--enable-unsafe-swiftshader'])],
  });
  const context = await browser.newContext({ viewport: { width: 1400, height: 860 } });
  const base = `http://localhost:${srv.port}`;
  await context.grantPermissions(['camera', 'microphone', 'clipboard-read', 'clipboard-write'], { origin: base });
  return {
    base, context, srv,
    async close() { await browser.close(); await srv.close(); fs.rmSync(dataDir, { recursive: true, force: true }); },
  };
}

/** Collects uncaught page errors and console errors. */
function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}

module.exports = { launch, watchErrors };

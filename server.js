// Local server: serves the app, stores shared state, and relays live tracking
// from the control page (in your browser) to OBS / Streamlabs overlay pages.
//
//   http://localhost:8417/          control page (webcam, mic, settings)
//   http://localhost:8417/overlay   OBS/Streamlabs Browser Source (just the model, transparent)
//
// The webcam API only works on https:// or http://localhost, so the page has to be
// served, not opened as a file.
//
// `node server.js` starts it directly. The desktop app (electron/main.js) imports
// start() and runs it in its own process, with its own data folder.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const DEFAULT_PORT = 8417;
const ROOT = __dirname;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.map': 'application/json',
};
// Only these parts of the project folder are served. Everything else (data/, .git/,
// package.json, server.js…) is not reachable over HTTP.
const PUBLIC = ['index.html', 'src/', 'assets/', 'models/', 'node_modules/'];
const MAX_BACKGROUND = 200e6;

function send(res, code, body = '', type = 'text/plain') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

function serveFile(res, file, type) {
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) return send(res, 404, 'Not found');
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}

/** The Host header must name this server. Blocks DNS-rebinding pages from reading it. */
function allowedHost(host, port) {
  if (!host) return false;
  const m = /^(localhost|127\.0\.0\.1)(?::(\d+))?$/i.exec(host);
  return !!m && Number(m[2] || 80) === port;
}

/** Writes and WebSockets only from our own pages (blocks other websites from changing your setup). */
function allowedOrigin(origin, port, requirePresent = false) {
  if (!origin) return !requirePresent;   // OBS and same-page requests may omit it
  try {
    const u = new URL(origin);
    return (u.hostname === 'localhost' || u.hostname === '127.0.0.1') && Number(u.port || 80) === port;
  } catch { return false; }
}

/** Absolute file for a URL path, or null when it is outside the public folders. */
function publicFile(urlPath) {
  const file = path.normalize(path.join(ROOT, urlPath));
  if (!file.startsWith(ROOT + path.sep)) return null;
  const rel = path.relative(ROOT, file).split(path.sep).join('/').toLowerCase();
  return PUBLIC.some((p) => (p.endsWith('/') ? rel.startsWith(p) : rel === p)) ? file : null;
}

/**
 * Start the server. Resolves once it is listening; rejects with the listen error
 * (e.g. err.code === 'EADDRINUSE') if it can't.
 */
function start({ port = DEFAULT_PORT, dataDir = path.join(ROOT, 'data'), host = '127.0.0.1', quiet = false } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const STATE_FILE = path.join(dataDir, 'state.json');
  const BG_FILE = path.join(dataDir, 'background.bin');
  const BG_META = path.join(dataDir, 'background.json');
  let actualPort = port;
  let wss;

  function broadcast(msg, except, role) {
    const data = typeof msg === 'string' ? msg : JSON.stringify(msg);
    for (const c of wss.clients) {
      if (c !== except && c.readyState === 1 && (!role || c.role === role)) c.send(data);
    }
  }
  function overlayCount() { let n = 0; for (const c of wss.clients) if (c.role === 'overlay') n++; return n; }
  function announceOverlays() { broadcast({ type: 'overlays', count: overlayCount() }, null, 'control'); }

  // ---- Shared background image/video (raw bytes + content type) ---------------
  function handleBackground(req, res) {
    if (req.method === 'GET') {
      let meta;
      try { meta = JSON.parse(fs.readFileSync(BG_META, 'utf8')); } catch { return send(res, 404, 'No background'); }
      return serveFile(res, BG_FILE, meta.type);
    }
    if (req.method === 'PUT') {
      const type = String(req.headers['content-type'] || '');
      if (!/^(image|video)\/[\w.+-]+$/.test(type)) return send(res, 415, 'Only images and videos');
      const tmp = BG_FILE + '.tmp';
      const out = fs.createWriteStream(tmp);
      let size = 0, aborted = false;
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_BACKGROUND && !aborted) { aborted = true; req.unpipe(out); out.destroy(); fs.rm(tmp, () => {}); send(res, 413, 'Too large'); req.destroy(); }
      });
      req.pipe(out);
      out.on('finish', () => {
        if (aborted) return;
        // Can fail on Windows (EPERM) while the old file is open: answer 500, never throw here.
        fs.rename(tmp, BG_FILE, (err) => {
          if (err) { fs.rm(tmp, () => {}); return send(res, 500, 'Could not save the background'); }
          fs.writeFile(BG_META, JSON.stringify({ type, size, updated: Date.now() }), (err2) => {
            if (err2) return send(res, 500, 'Could not save the background');
            broadcast({ type: 'background' });
            send(res, 204);
          });
        });
      });
      return;
    }
    if (req.method === 'DELETE') {
      fs.rmSync(BG_FILE, { force: true });
      fs.rmSync(BG_META, { force: true });
      broadcast({ type: 'background' });
      return send(res, 204);
    }
    send(res, 405, 'Method not allowed');
  }

  const server = http.createServer((req, res) => {
    if (!allowedHost(req.headers.host, actualPort)) return send(res, 403, 'Forbidden');
    let urlPath;
    try { urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return send(res, 400, 'Bad request'); }
    if (req.method !== 'GET' && req.method !== 'HEAD' && !allowedOrigin(req.headers.origin, actualPort, true)) return send(res, 403, 'Forbidden');
    if (urlPath === '/api/state') {
      if (req.method !== 'GET') return send(res, 405);
      return serveFile(res, STATE_FILE, 'application/json');
    }
    if (urlPath === '/api/background') return handleBackground(req, res);
    if (urlPath === '/' || urlPath === '/overlay' || urlPath === '/overlay/') urlPath = '/index.html';
    const file = publicFile(urlPath);
    if (!file) return send(res, 404, 'Not found');
    serveFile(res, file, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
  });

  // ---- Live relay ------------------------------------------------------------------
  wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 32e6,
    verifyClient: ({ origin, req }) => allowedHost(req.headers.host, actualPort) && allowedOrigin(origin, actualPort),
  });

  // ws re-emits the HTTP server's errors (e.g. EADDRINUSE); start() reports those itself.
  wss.on('error', () => {});

  wss.on('connection', (ws) => {
    ws.role = 'unknown';
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      switch (msg.type) {
        case 'hello':
          ws.role = msg.role === 'overlay' ? 'overlay' : 'control';
          announceOverlays();
          break;
        case 'state':           // full settings + skin from the control page: save and pass on
          if (ws.role !== 'control' || !msg.state) return;
          fs.writeFile(STATE_FILE + '.tmp', JSON.stringify(msg.state), (err) => {
            if (!err) fs.rename(STATE_FILE + '.tmp', STATE_FILE, () => {});
          });
          broadcast(raw.toString(), ws, 'overlay');
          break;
        case 'pose':            // live tracking, many times a second: just pass on
        case 'camera':
          if (ws.role === 'control') broadcast(raw.toString(), ws, 'overlay');
          break;
      }
    });
    ws.on('close', () => { if (ws.role === 'overlay') announceOverlays(); });
  });

  return new Promise((resolve, reject) => {
    const onError = (err) => { wss.close(); reject(err); };
    server.once('error', onError);
    server.listen(port, host, () => {
      server.off('error', onError);
      actualPort = server.address().port;
      if (!quiet) {
        console.log(`\n  Minecraft VTuber running`);
        console.log(`    Control page (open in Chrome/Edge):  http://localhost:${actualPort}`);
        console.log(`    OBS/Streamlabs Browser Source URL:   http://localhost:${actualPort}/overlay`);
        console.log(`  (Ctrl+C to stop)\n`);
      }
      resolve({
        server,
        port: actualPort,
        close: () => new Promise((done) => {
          for (const c of wss.clients) c.terminate();
          wss.close();
          server.close(() => done());
          server.closeAllConnections?.();
        }),
      });
    });
  });
}

module.exports = { start, allowedHost };

if (require.main === module) {
  start({ port: Number(process.env.PORT) || DEFAULT_PORT }).catch((err) => {
    if (err.code === 'EADDRINUSE') console.error(`\n  Port ${err.port || DEFAULT_PORT} is already in use. Is another copy running?\n`);
    else console.error(err);
    process.exit(1);
  });
}

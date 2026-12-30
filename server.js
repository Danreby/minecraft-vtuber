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
const https = require('https');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { createStreamlabs } = require('./streamlabs.js');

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
const PUBLIC = ['index.html', 'src/', 'models/', 'node_modules/'];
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

// ---- Capes ------------------------------------------------------------------------
// Official cape textures live on textures.minecraft.net, which sends no CORS headers,
// so the server fetches them (once) and caches them in <data>/capes/.
const CAPE_LIST = path.join(ROOT, 'src', 'capes.json');
const CATALOG_MAX_AGE = 24 * 3600e3;

function httpsGet(url, headers = {}, redirects = 2) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'minecraft-vtuber', ...headers }, timeout: 5000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(httpsGet(new URL(res.headers.location, url).href, headers, redirects - 1));
      }
      const chunks = []; let size = 0;
      res.on('data', (c) => { size += c.length; if (size > 2e6) req.destroy(new Error('Response too large')); else chunks.push(c); });
      res.on('end', () => resolve({ status: res.statusCode, type: String(res.headers['content-type'] || ''), body: Buffer.concat(chunks) }));
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('Timed out'), { network: true })));
    req.on('error', (e) => { if (e.message !== 'Response too large') e.network = true; reject(e); });
  });
}

const HASH_RE = /^[0-9a-f]{32,64}$/;
const MISSING_TTL = 10 * 60e3;        // remember capes Mojang didn't serve for 10 minutes
const CATALOG_RETRY = 5 * 60e3;       // after a failed MineSkin lookup, wait 5 minutes before trying again
const OFFLINE_RETRY = 30e3;           // after a network error, fail downloads at once for this long
const LIST_WAIT = 1500;               // the cape menu waits at most this long (ms) for MineSkin

/** Cape catalog and downloads for one server, cached in dataDir/capes. get: how to download (tests replace it). */
function capeService(dataDir, get = httpsGet) {
  const CAPE_DIR = path.join(dataDir, 'capes');
  const CATALOG_CACHE = path.join(CAPE_DIR, 'catalog.json');
  fs.mkdirSync(CAPE_DIR, { recursive: true });
  const capeFetches = new Map();        // hash -> in-flight download, so parallel requests share one
  const capeMissing = new Map();        // hash -> time until which it isn't retried

  // Official capes are the one thing here that needs the network. After a network error (no
  // connection, DNS failure, timeout) downloads fail straight away for a while, so an offline
  // cape menu opens without a wave of slow requests.
  let offlineUntil = 0;
  const isOffline = () => Date.now() < offlineUntil;
  function netGet(url, headers) {
    if (isOffline()) return Promise.reject(new Error('Offline'));
    return get(url, headers).then(
      (r) => { offlineUntil = 0; return r; },
      (e) => { if (e.network) offlineUntil = Date.now() + OFFLINE_RETRY; throw e; });
  }

  async function handleCape(res, hash) {
    if (!HASH_RE.test(hash)) return send(res, 400, 'Bad cape id');
    const file = path.join(CAPE_DIR, `${hash}.png`);
    if (!fs.existsSync(file)) {
      // Only capes from the catalog are downloaded, so data/capes/ can't grow past the
      // list of official capes (a few dozen ~1 KB files) however many ids are requested.
      // Checked against the list already in memory or on disk, so this never waits on MineSkin.
      if (!knownCapes().some((c) => c.hash === hash)) return send(res, 404, 'Unknown cape');
      if ((capeMissing.get(hash) || 0) > Date.now()) return send(res, 502, 'Cape unavailable (failed recently)');
      if (isOffline()) return send(res, 503, 'Offline');
      if (!capeFetches.has(hash)) {
        capeFetches.set(hash, netGet(`https://textures.minecraft.net/texture/${hash}`).then((r) => {
          // PNG signature check: never cache anything that isn't an image.
          if (r.status !== 200 || r.body.subarray(0, 4).toString('hex') !== '89504e47') throw new Error(`HTTP ${r.status}`);
          fs.writeFileSync(file, r.body);
          capeMissing.delete(hash);
        }).catch((e) => {
          // Only a real "not served" is remembered per cape; being offline isn't the cape's fault.
          if (!e.network && e.message !== 'Offline') capeMissing.set(hash, Date.now() + MISSING_TTL);
          throw e;
        })
          .finally(() => capeFetches.delete(hash)));
      }
      try { await capeFetches.get(hash); } catch (e) { return send(res, 502, `Cape unavailable: ${e.message}`); }
    }
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' });
    fs.createReadStream(file).pipe(res);
  }

  const builtinCapes = () => JSON.parse(fs.readFileSync(CAPE_LIST, 'utf8')).capes;

  // MineSkin's live list, kept in memory. Parallel callers share one lookup, and a failed
  // lookup is remembered for a few minutes (falling back to the last saved copy, if any),
  // so an unreachable MineSkin costs one request, not one per cape.
  let liveCapes = null;     // { capes, until }
  let liveLookup = null;    // in-flight lookup
  function mineskinCapes() {
    if (liveCapes && Date.now() < liveCapes.until) return Promise.resolve(liveCapes.capes);
    if (liveLookup) return liveLookup;
    liveLookup = (async () => {
      let saved = null;
      try { saved = JSON.parse(fs.readFileSync(CATALOG_CACHE, 'utf8')); } catch {}
      if (saved && Date.now() - saved.fetched < CATALOG_MAX_AGE) {
        liveCapes = { capes: saved.capes, until: saved.fetched + CATALOG_MAX_AGE };
        return liveCapes.capes;
      }
      try {
        const r = await netGet('https://api.mineskin.org/v2/capes', { Accept: 'application/json' });
        const json = JSON.parse(r.body.toString('utf8'));
        const capes = (json.capes || []).map((c) => ({ name: String(c.alias || ''), hash: String(c.url || '').split('/').pop() }))
          .filter((c) => c.name && HASH_RE.test(c.hash));
        fs.writeFileSync(CATALOG_CACHE, JSON.stringify({ fetched: Date.now(), capes }));
        liveCapes = { capes, until: Date.now() + CATALOG_MAX_AGE };
      } catch {
        // Offline: the built-in list (plus any older saved copy) still works.
        liveCapes = { capes: saved?.capes || [], until: Date.now() + CATALOG_RETRY };
      }
      return liveCapes.capes;
    })().finally(() => { liveLookup = null; });
    return liveLookup;
  }

  /** MineSkin's list as last seen (memory, else the saved copy), without any network request. */
  function savedLiveCapes() {
    if (liveCapes) return liveCapes.capes;
    try { return JSON.parse(fs.readFileSync(CATALOG_CACHE, 'utf8')).capes || []; } catch { return []; }
  }

  /** Built-in list + the known part of MineSkin's. */
  function knownCapes() {
    const builtin = builtinCapes(), live = savedLiveCapes();
    const seen = new Set(builtin.map((c) => c.hash));
    const names = new Set(builtin.map((c) => c.name.toLowerCase().replace(/[^a-z0-9]/g, '')));
    const extra = live.filter((c) => !seen.has(c.hash) && !names.has(c.name.toLowerCase().replace(/[^a-z0-9]/g, '')))
      .map((c) => ({ ...c, group: 'More' }));
    return [...builtin, ...extra];
  }

  /**
   * The cape menu's list. Waits at most a moment for MineSkin (not at all when offline); a slow
   * lookup keeps going and shows up the next time. cached: works offline.
   */
  async function capeCatalog() {
    if (!isOffline()) {
      let timer;
      await Promise.race([mineskinCapes(), new Promise((r) => { timer = setTimeout(r, LIST_WAIT); })]);
      clearTimeout(timer);
    }
    return { offline: isOffline(), capes: knownCapes().map((c) => ({ ...c, cached: fs.existsSync(path.join(CAPE_DIR, `${c.hash}.png`)) })) };
  }

  return { capeCatalog, handleCape };
}

// The names in src/chat.js (ACTIONS).
const ACTIONS = new Set(['acenar', 'susto', 'comemorar', 'coracao', 'pensar', 'facepalm', 'seila', 'aplaudir', 'dab', 'dancar', 'muque', 'reverencia', 'javolto', 'calibrar']);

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
 * streamlabs: options for createStreamlabs (secret: how the desktop app encrypts the token).
 */
function start({ port = DEFAULT_PORT, dataDir = path.join(ROOT, 'data'), host = '127.0.0.1', quiet = false, capeGet, streamlabs = {} } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const STATE_FILE = path.join(dataDir, 'state.json');
  const BG_FILE = path.join(dataDir, 'background.bin');
  const BG_META = path.join(dataDir, 'background.json');
  const capes = capeService(dataDir, capeGet);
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

  // ---- Streamlabs alerts: the control page reacts to them, and overlays see the result as poses
  const alerts = createStreamlabs({
    ...streamlabs,
    dataDir,
    onStatus: (status) => broadcast({ type: 'streamlabs', status }, null, 'control'),
    onAlert: (alert) => broadcast({ type: 'alert', alert }, null, 'control'),
  });

  function handleStreamlabs(req, res) {
    if (req.method === 'GET') return send(res, 200, JSON.stringify({ status: alerts.status() }), 'application/json');
    const save = (token) => {
      let ok;
      try { ok = alerts.setToken(token); } catch { return send(res, 500, 'Could not save the token'); }
      send(res, ok ? 204 : 400);
    };
    if (req.method === 'DELETE') return save(null);
    if (req.method !== 'PUT') return send(res, 405, 'Method not allowed');
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 8000) { send(res, 413, 'Too large'); req.destroy(); } });
    req.on('end', () => {
      let token;
      try { token = JSON.parse(body).token; } catch { /* refused by save */ }
      save(typeof token === 'string' ? token : '');
    });
  }

  /** /api/acao/aplaudir, for Stream Deck, Streamer.bot and the like. A website you visit can't use it. */
  function handleAction(req, res, name) {
    const from = req.headers['sec-fetch-site'];
    if ((from && from !== 'none' && from !== 'same-origin') || !allowedOrigin(req.headers.origin, actualPort)) return send(res, 403, 'Forbidden');
    if (!ACTIONS.has(name)) return send(res, 404, `Ações: ${[...ACTIONS].join(', ')}`, 'text/plain; charset=utf-8');
    if (![...wss.clients].some((c) => c.role === 'control')) return send(res, 503, 'O app está fechado', 'text/plain; charset=utf-8');
    broadcast({ type: 'action', name }, null, 'control');
    send(res, 204);
  }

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
    if (urlPath.startsWith('/api/acao/')) return handleAction(req, res, urlPath.slice('/api/acao/'.length));
    if (urlPath === '/api/streamlabs') return handleStreamlabs(req, res);
    if (urlPath === '/api/background') return handleBackground(req, res);
    if (urlPath === '/api/capes') {
      capes.capeCatalog().then((list) => send(res, 200, JSON.stringify(list), 'application/json'))
        .catch((e) => send(res, 500, e.message));
      return;
    }
    if (urlPath.startsWith('/api/cape/')) return capes.handleCape(res, urlPath.slice('/api/cape/'.length));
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

  let lastId = 0;
  wss.on('connection', (ws) => {
    ws.role = 'unknown';
    ws.id = ++lastId;
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      switch (msg.type) {
        case 'hello':
          ws.role = msg.role === 'overlay' ? 'overlay' : 'control';
          announceOverlays();
          if (ws.role === 'control') ws.send(JSON.stringify({ type: 'streamlabs', status: alerts.status() }));
          break;
        case 'overlay-status':  // how an overlay is doing, for the Início screen
          if (ws.role === 'overlay') broadcast({ type: 'overlay-status', id: ws.id, fps: Math.round(Number(msg.fps)) || 0, live: typeof msg.live === 'boolean' ? msg.live : null }, null, 'control');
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
      alerts.connect();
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
          alerts.close();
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

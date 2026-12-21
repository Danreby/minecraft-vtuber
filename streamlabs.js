// Streamlabs alerts (follows, subscriptions, donations, bits, raids) for the avatar to react to.
//
// One WebSocket to Streamlabs' Socket API, held by the server so it survives page reloads. The socket
// token is a secret: it lives in <data>/streamlabs.json (encrypted by the desktop app), never in the
// shared settings, and no route or message ever gives it back.
//
// The Socket API is socket.io 2 (Engine.IO 3) in text frames: "0{...}" open, "40" connected,
// "42[name, data]" event, "44..." refused (bad token). The client sends "2" and gets "3" back.
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');

const SOCKET_URL = 'wss://sockets.streamlabs.com/socket.io/';
const RETRY_MIN = 2000, RETRY_MAX = 60000;   // ms between reconnections, doubling
const SEEN_MAX = 500;                        // event ids remembered, so a repeated event reacts once
const TOKEN_RE = /^[\w.~+/=-]{10,4000}$/;

const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, max);
const count = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };

const KINDS = new Map(Object.entries({
  follow: 'follow', subscription: 'sub', resub: 'sub', donation: 'donation', superchat: 'donation',
  bits: 'bits', raid: 'raid', raids: 'raid', host: 'raid',
}));

/**
 * One Socket API event -> the alerts in it: { kind, name, amount, count, gift, key }.
 * kind: follow | sub | donation | bits | raid. amount: money, already formatted. count: months, gifts,
 * bits or viewers. What people wrote is left out on purpose: it would go on stream unmoderated.
 */
function readAlerts(data) {
  const kind = KINDS.get(data?.type);
  if (!kind) return [];
  const list = Array.isArray(data.message) ? data.message : [data.message];
  return list.filter((m) => m && typeof m === 'object').map((m) => {
    // Gifts aren't in the documentation; when an event names a gifter, that's who to thank.
    const gifter = kind === 'sub' ? text(m.gifter_display_name || m.gifter, 32) : '';
    const name = gifter || text(m.display_name || m.name || m.from, 32);
    const id = m._id || m.id || data.event_id;
    const out = { kind, name, amount: '', count: 0, gift: !!gifter, key: id ? `${data.type}|${name}|${id}` : '' };
    if (kind === 'donation') out.amount = text(m.displayString || m.formatted_amount || m.formattedAmount || `${m.amount ?? ''} ${m.currency ?? ''}`, 20);
    if (kind === 'bits') out.count = count(m.amount);
    if (kind === 'raid') out.count = count(m.raiders ?? m.viewers);
    if (kind === 'sub') out.count = out.gift ? count(m.amount) || 1 : count(m.months);
    return out;
  }).filter((a) => a.name);
}

/**
 * secret: { encrypt(string) -> string, decrypt(string) -> string }, or null to keep the token as plain text.
 * Status: off | connecting | on | bad-token.
 */
function createStreamlabs({ dataDir, secret = null, url = SOCKET_URL, onStatus = () => {}, onAlert = () => {}, retryMin = RETRY_MIN }) {
  const FILE = path.join(dataDir, 'streamlabs.json');
  let token = null, status = 'off', ws = null, retry = retryMin, retryTimer = 0, pingTimer = 0, closed = false;
  const seen = new Set();

  try {
    const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    token = saved.encrypted ? secret?.decrypt(saved.token) ?? null : saved.token || null;
  } catch { /* none saved, or encrypted by another Windows user: it has to be pasted again */ }

  function setStatus(next) { if (next !== status) { status = next; onStatus(next); } }

  function stop() {
    clearTimeout(retryTimer); clearInterval(pingTimer);
    const old = ws; ws = null;
    old?.terminate();
  }

  function connect() {
    stop();
    if (closed) return;
    if (!token) { setStatus('off'); return; }
    setStatus('connecting');
    const socket = ws = new WebSocket(`${url}?EIO=3&transport=websocket&token=${encodeURIComponent(token)}`, { handshakeTimeout: 10000, maxPayload: 1e6 });
    const mine = () => socket === ws;
    let heard = Date.now();
    socket.on('error', () => {});   // 'close' follows
    socket.on('close', () => {
      if (!mine()) return;
      clearInterval(pingTimer);
      if (status === 'bad-token') return;
      setStatus('connecting');
      retryTimer = setTimeout(connect, retry);
      retry = Math.min(RETRY_MAX, retry * 2);
    });
    socket.on('message', (raw) => {
      if (!mine()) return;
      heard = Date.now();
      const msg = raw.toString();
      if (msg[0] === '0') {
        let every = 25000, patience = 20000;
        try { const o = JSON.parse(msg.slice(1)); every = Math.max(1000, +o.pingInterval || every); patience = Math.max(1000, +o.pingTimeout || patience); } catch { /* defaults */ }
        clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (Date.now() - heard > every + patience) socket.terminate();   // dead connection: 'close' reconnects
          else if (socket.readyState === 1) socket.send('2');
        }, every);
      } else if (msg === '2') socket.send('3');
      else if (msg.startsWith('44')) { setStatus('bad-token'); socket.close(); }
      else if (msg.startsWith('40')) { retry = retryMin; setStatus('on'); }
      else if (msg.startsWith('42')) {
        let event;
        try { event = JSON.parse(msg.slice(2)); } catch { return; }
        if (!Array.isArray(event) || event[0] !== 'event') return;
        for (const { key, ...alert } of readAlerts(event[1])) {
          if (key) {
            if (seen.has(key)) continue;
            seen.add(key);
            if (seen.size > SEEN_MAX) seen.delete(seen.values().next().value);
          }
          onAlert(alert);
        }
      }
    });
  }

  /** Save a token and connect with it; null forgets it. False if it can't be a token. */
  function setToken(next) {
    if (next !== null && !(typeof next === 'string' && TOKEN_RE.test(next))) return false;
    if (next === null) fs.rmSync(FILE, { force: true });
    else fs.writeFileSync(FILE, JSON.stringify(secret ? { encrypted: true, token: secret.encrypt(next) } : { token: next }), { mode: 0o600 });
    token = next;
    retry = retryMin;
    connect();
    return true;
  }

  return { connect, setToken, status: () => status, close: () => { closed = true; stop(); } };
}

module.exports = { createStreamlabs, readAlerts };

// Chat commands (src/chat.js) and the links for other programs (/api/acao/...).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const { start } = require('../server.js');

let C, P;
const cleanups = [];
before(async () => { C = await import('../src/chat.js'); P = await import('../src/poses.js'); });
after(async () => { for (const c of cleanups.reverse()) await c(); });
const until = async (fn, what) => { for (let i = 0; i < 200; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); } throw new Error(`never happened: ${what}`); };
const says = (text) => `:ana!ana@ana.tmi.twitch.tv PRIVMSG #canal :${text}`;

test('every pose has one command', () => {
  assert.deepEqual(Object.keys(C.COMMANDS).sort(), P.POSES.map((p) => p.id).sort());
  assert.equal(new Set(Object.values(C.ACTIONS)).size, Object.keys(C.ACTIONS).length);
});

test('reads commands, with or without accents, and only as the first word', () => {
  assert.equal(C.readCommand(says('!aplaudir')), 'clap');
  assert.equal(C.readCommand(says('!Coração lindo')), 'heart');
  assert.equal(C.readCommand(`@badge-info=;color= ${says('!dab')}`), 'dab');
  for (const line of [says('manda um !dab'), says('!constructor'), says('!javolto'), says('!calibrar'), says('oi'), ':x 366 y #canal :!dab', '']) assert.equal(C.readCommand(line), null, line);
});

test('finds the channel in a name or link', () => {
  for (const s of ['MeuCanal', '@meucanal', 'https://www.twitch.tv/meucanal/about', 'twitch.tv/meucanal?x=1']) assert.equal(C.channelName(s), 'meucanal', s);
  for (const s of ['', null, 'meu canal', 'youtube.com/meucanal', 'a\r\nJOIN #b']) assert.equal(C.channelName(s), '', String(s));
});

test('waits between commands, but only after one that played', () => {
  let free = false;
  const played = [], chat = new C.ChatCommands({ onPose: (id) => free && !!played.push(id) });
  chat.wait = 10;
  chat.read(says('!dab'), 0);
  free = true;
  chat.read(says('!dab'), 1000);
  chat.read(says('!acenar'), 9000);
  chat.read(says('!acenar'), 11000);
  assert.deepEqual(played, ['dab', 'wave']);
});

test('joins without an account, answers pings, reconnects, and stops when turned off', async () => {
  const wss = new WebSocket.Server({ port: 0, host: '127.0.0.1' });
  await new Promise((r) => wss.once('listening', r));
  cleanups.push(() => new Promise((r) => { for (const c of wss.clients) c.terminate(); wss.close(r); }));
  const got = [];
  let joins = 0;
  wss.on('connection', (ws) => ws.on('message', (m) => {
    got.push(String(m));
    if (String(m) === 'JOIN #canal') { joins++; ws.send(':justinfan1.tmi.twitch.tv 366 justinfan1 #canal :End of /NAMES list\r\nPING :tmi.twitch.tv\r\n'); }
  }));
  globalThis.WebSocket ??= WebSocket;
  const played = [], chat = new C.ChatCommands({ url: `ws://127.0.0.1:${wss.address().port}`, onPose: (id) => !!played.push(id) });
  chat.set('canal', 0);
  await until(() => chat.status === 'on', 'joined');
  await until(() => got.includes('PONG :tmi.twitch.tv'), 'pong');
  assert.match(got[0], /^NICK justinfan\d+$/);
  for (const c of wss.clients) c.send(`${says('!dancar')}\r\n`);
  await until(() => played[0] === 'dance', 'the pose');
  chat.retry = 30;
  for (const c of wss.clients) c.terminate();
  await until(() => joins === 2, 'a reconnection');
  chat.set('', 0);
  assert.equal(chat.status, 'off');
});

test('an action link reaches the app, and websites cannot use it', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcvt-act-'));
  const srv = await start({ port: 0, dataDir, quiet: true });
  cleanups.push(async () => { await srv.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const go = (name, headers = {}) => fetch(`http://localhost:${srv.port}/api/acao/${name}`, { headers }).then((r) => r.status);
  assert.equal(await go('aplaudir'), 503, 'no app open');
  const ws = new WebSocket(`ws://localhost:${srv.port}/ws`), got = [];
  ws.on('message', (m) => got.push(JSON.parse(m)));
  await new Promise((r) => ws.once('open', r));
  ws.send(JSON.stringify({ type: 'hello', role: 'control' }));
  await until(() => got.length, 'hello');
  for (const name of Object.values(C.ACTIONS)) assert.equal(await go(name), 204, name);
  await until(() => got.filter((m) => m.type === 'action').length === Object.keys(C.ACTIONS).length, 'the actions');
  assert.deepEqual(got.filter((m) => m.type === 'action').map((m) => C.actionId(m.name)), Object.keys(C.ACTIONS));
  assert.equal(await go('nada'), 404);
  assert.equal(await go('aplaudir', { Origin: 'https://evil.example' }), 403);
});

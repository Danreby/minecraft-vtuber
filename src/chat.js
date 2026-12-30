// Chat commands: viewers type !aplaudir and the avatar claps. Twitch lets anyone read a channel's chat
// without an account ("justinfan" names), so there is no token here and nothing is ever sent to the chat.
import { AWAY } from './poses.js';

const CHAT_URL = 'wss://irc-ws.chat.twitch.tv:443';
const RETRY_MIN = 2000, RETRY_MAX = 60000, JOIN_TIMEOUT = 10000;   // ms

/** Pose id -> its name in the chat (!acenar) and in the links for other programs (/api/acao/acenar). */
export const COMMANDS = {
  wave: 'acenar', behindHead: 'susto', cheer: 'comemorar', heart: 'coracao', think: 'pensar', facepalm: 'facepalm',
  shrug: 'seila', clap: 'aplaudir', dab: 'dab', dance: 'dancar', flex: 'muque', bow: 'reverencia',
};
/** Only for the links: viewers can't put you to sleep. */
export const ACTIONS = { ...COMMANDS, [AWAY.id]: 'javolto', calibrate: 'calibrar' };

const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const idOf = (list, name) => Object.keys(list).find((id) => list[id] === plain(name)) || null;
export const actionId = (name) => idOf(ACTIONS, String(name));

/** The channel in what was typed: a name, @name or the channel's link. '' if there is none. */
export function channelName(typed) {
  const name = String(typed ?? '').trim().toLowerCase().replace(/^(https?:\/\/)?((www|m)\.)?twitch\.tv\//, '').replace(/^[@#]/, '').split(/[/?#]/)[0];
  return /^[a-z0-9_]{1,25}$/.test(name) ? name : '';
}

/** The pose a chat line asks for, or null. */
export function readCommand(line) {
  const m = /^(?:@\S+ )?:\S+ PRIVMSG #\S+ :!(\S+)/.exec(line);
  return m && idOf(COMMANDS, m[1]);
}

export class ChatCommands {
  /** onPose(id) returns true if the pose was played: only then does the wait start. */
  constructor({ onPose, onStatus = () => {}, url = CHAT_URL }) {
    Object.assign(this, { onPose, onStatus, url, channel: '', status: 'off', wait: 10, lastAt: -Infinity, retry: RETRY_MIN });
  }

  /** wait: seconds between two commands, whoever sends them. */
  set(channel, wait) {
    this.wait = wait;
    if (channel === this.channel) return;
    this.channel = channel;
    this.retry = RETRY_MIN;
    this.connect();
  }

  setStatus(s) { if (s !== this.status) { this.status = s; this.onStatus(s); } }

  connect() {
    clearTimeout(this.timer); clearTimeout(this.joinTimer);
    const old = this.ws; this.ws = null; old?.close();
    if (!this.channel) return this.setStatus('off');
    this.setStatus('connecting');
    const ws = this.ws = new WebSocket(this.url);
    ws.onopen = () => {
      ws.send(`NICK justinfan${10000 + Math.floor(Math.random() * 80000)}`);
      ws.send(`JOIN #${this.channel}`);
      // Twitch says nothing about a channel that doesn't exist.
      this.joinTimer = setTimeout(() => { if (ws === this.ws) this.setStatus('not-found'); }, JOIN_TIMEOUT);
    };
    ws.onmessage = (e) => { if (ws === this.ws) for (const line of String(e.data).split('\r\n')) this.read(line); };
    ws.onclose = () => {
      if (ws !== this.ws) return;
      clearTimeout(this.joinTimer);
      this.setStatus('connecting');
      this.timer = setTimeout(() => this.connect(), this.retry);
      this.retry = Math.min(RETRY_MAX, this.retry * 2);
    };
  }

  read(line, now = performance.now()) {
    if (line.startsWith('PING')) return this.ws?.send(line.replace('PING', 'PONG'));
    if (/^:\S+ RECONNECT/.test(line)) return this.ws?.close();
    if (/^:\S+ 366 /.test(line)) { clearTimeout(this.joinTimer); this.retry = RETRY_MIN; return this.setStatus('on'); }
    const id = readCommand(line);
    if (id && now - this.lastAt >= this.wait * 1000 && this.onPose(id)) this.lastAt = now;
  }
}

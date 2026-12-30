// The avatar's reactions to stream alerts: a preset pose and a thank-you in a speech bubble, one alert
// at a time. Alerts come from the server (streamlabs.js) or from the Início screen's test buttons.

import { AWAY } from './poses.js';

/** The alerts it reacts to. sample: what the test button sends. */
export const ALERTS = [
  { kind: 'follow', label: 'Novo seguidor', sample: { name: 'Steve', count: 0 } },
  { kind: 'sub', label: 'Inscrição', sample: { name: 'Alex', count: 3 } },
  { kind: 'donation', label: 'Doação', sample: { name: 'Steve', amount: 'R$ 10,00' } },
  { kind: 'bits', label: 'Bits', sample: { name: 'Alex', count: 100 } },
  { kind: 'raid', label: 'Raid', sample: { name: 'Steve', count: 25 } },
];
const KINDS = new Set(ALERTS.map((a) => a.kind));
const GAP = 500;         // ms at rest between two reactions
const MAX_QUEUE = 12;    // waiting reactions; past this, follows go first, then the oldest

/** The words in the bubble. others: how many more people followed at the same time. own: your words, with {nome}, {valor} and {quantidade}. */
export function thanks({ kind, name, amount, count = 0, gift }, others = 0, own = '') {
  if (own.trim() && !gift) {
    const words = { nome: others ? `${name} e mais ${others}` : name, valor: amount || '', quantidade: count || '' };
    return own.replace(/\{(nome|valor|quantidade)\}/g, (_, k) => words[k]).replace(/\s+/g, ' ').trim();
  }
  if (kind === 'follow') return others ? `Valeu pelo follow, ${name} e mais ${others}!` : `Valeu pelo follow, ${name}!`;
  if (kind === 'sub' && gift) return count > 1 ? `${name} deu ${count} inscrições de presente!` : `${name} deu uma inscrição de presente!`;
  if (kind === 'sub') return count > 1 ? `Valeu pelos ${count} meses de inscrição, ${name}!` : `Valeu pela inscrição, ${name}!`;
  if (kind === 'donation') return amount ? `Valeu pela doação de ${amount}, ${name}!` : `Valeu pela doação, ${name}!`;
  if (kind === 'bits') return count === 1 ? `Valeu pelo bit, ${name}!` : `Valeu pelos ${count ? `${count} ` : ''}bits, ${name}!`;
  return count ? `Raid de ${name} com ${count} ${count === 1 ? 'pessoa' : 'pessoas'}!` : `Raid de ${name}!`;
}

export class Reactions {
  /** poses: the PosePlayer the reactions play on. */
  constructor(poses) {
    this.poses = poses;
    this.queue = [];      // { alert, others }
    this.now = null;      // the reaction on screen: { text, pose, before, until }
    this.restUntil = 0;
  }

  /** Queue an alert. test: from a test button, shown even with reactions off. */
  push(alert, settings, test = false) {
    if (!alert || !KINDS.has(alert.kind) || (!test && !settings.stream.reactions)) return;
    // Follows that are still waiting become one thank-you, so a wave of them doesn't last minutes.
    const waiting = alert.kind === 'follow' && this.queue.find((q) => q.alert.kind === 'follow');
    if (waiting) { waiting.others++; return; }
    this.queue.push({ alert, others: 0 });
    if (this.queue.length > MAX_QUEUE) this.queue.splice(Math.max(0, this.queue.findIndex((q) => q.alert.kind === 'follow')), 1);
  }

  /** Start and end reactions. now: ms. Call once per tick, before the poses are applied. */
  update(now, settings) {
    const st = settings.stream;
    if (this.now && now >= this.now.until) {
      // Back to sleep if it woke the avatar up. A gesture still playing ends by itself.
      if (this.now.pose && this.now.before) this.poses.set(this.now.before);
      this.now = null;
      this.restUntil = now + GAP;
    }
    if (this.now || !this.queue.length || now < this.restUntil) return;
    const { alert, others } = this.queue.shift();
    const pose = st.poses[alert.kind] || null;
    this.now = { text: thanks(alert, others, st.texts[alert.kind]), pose, before: this.poses.active === AWAY.id ? AWAY.id : null, until: now + st.seconds * 1000 };
    if (pose) this.poses.set(pose);
  }

  /** You picked a pose yourself: the reaction leaves it alone (its bubble stays). */
  release() { if (this.now) this.now.pose = null; }

  /** What the bubble says now ('' = nothing). */
  text(settings) { return this.now && settings.stream.bubble ? this.now.text : ''; }
}

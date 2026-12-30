// Reactions to alerts, sleeping while you are away, and the settings behind them.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');

let R, A, S, P, THREE;
before(async () => {
  [R, A, S, P, THREE] = await Promise.all([import('../src/reactions.js'), import('../src/away.js'), import('../src/settings.js'), import('../src/poses.js'), import('three')]);
});
const setup = () => { const poses = new P.PosePlayer(); return { poses, r: new R.Reactions(poses), s: S.DEFAULTS() }; };
const follow = (name) => ({ kind: 'follow', name });

test('says thanks in Portuguese', () => {
  const t = R.thanks;
  assert.equal(t(follow('Ana')), 'Valeu pelo follow, Ana!');
  assert.equal(t({ kind: 'sub', name: 'Ana', count: 1 }), 'Valeu pela inscrição, Ana!');
  assert.equal(t({ kind: 'sub', name: 'Ana', count: 7 }), 'Valeu pelos 7 meses de inscrição, Ana!');
  assert.equal(t({ kind: 'sub', name: 'Ana', count: 5, gift: true }), 'Ana deu 5 inscrições de presente!');
  assert.equal(t({ kind: 'bits', name: 'Ana', count: 1 }), 'Valeu pelo bit, Ana!');
  assert.equal(t({ kind: 'raid', name: 'Ana', count: 0 }), 'Raid de Ana!');
});

test('an alert plays its pose and bubble, then goes back to sleep if you were away', () => {
  const { poses, r, s } = setup();
  poses.set('away');
  r.push({ kind: 'donation', name: 'Ana', amount: 'R$ 5' }, s);
  r.update(0, s);
  assert.equal(poses.active, 'heart');
  assert.match(r.text(s), /R\$ 5, Ana/);
  r.update(4999, s); assert.equal(poses.active, 'heart');
  r.update(5000, s);
  assert.equal(poses.active, 'away');
  assert.equal(r.text(s), '');
});

test('a reaction never replays the gesture it interrupted', () => {
  const { poses, r, s } = setup();
  poses.set('think');
  r.push(follow('Ana'), s); r.update(0, s);
  poses.set(null);   // the wave ended by itself
  r.update(5000, s);
  assert.equal(poses.active, null);
});

test('your own words fill in the name, amount and number', () => {
  assert.equal(R.thanks(follow('Ana'), 0, 'Chegou {nome}!'), 'Chegou Ana!');
  assert.equal(R.thanks(follow('Ana'), 2, 'Chegou {nome}!'), 'Chegou Ana e mais 2!');
  assert.equal(R.thanks({ kind: 'donation', name: '{valor}$&', amount: 'R$ 5' }, 0, '{nome} mandou {valor}'), '{valor}$& mandou R$ 5');
  assert.equal(R.thanks({ kind: 'sub', name: 'Ana', count: 5, gift: true }, 0, 'Oi {nome}'), 'Ana deu 5 inscrições de presente!');
  assert.equal(R.thanks(follow('Ana'), 0, '  '), 'Valeu pelo follow, Ana!');
});

test('a pose you pick during a reaction stays', () => {
  const { poses, r, s } = setup();
  r.push(follow('Ana'), s); r.update(0, s);
  r.release(); poses.set('dab');
  r.update(6000, s);
  assert.equal(poses.active, 'dab');
});

test('alerts wait their turn; waiting follows become one; the queue is capped', () => {
  const { r, s } = setup();
  r.push(follow('Ana'), s); r.update(0, s);
  for (const n of ['Bia', 'Caio', 'Duda']) r.push(follow(n), s);
  assert.equal(r.queue.length, 1);
  r.update(5000, s); assert.equal(r.now, null);   // a short rest first
  r.update(5500, s); assert.equal(r.text(s), 'Valeu pelo follow, Bia e mais 2!');
  r.push(follow('Eva'), s);
  for (let i = 0; i < 30; i++) r.push({ kind: 'bits', name: `u${i}`, count: 1 }, s);
  assert.equal(r.queue.length, 12);
  assert.ok(!r.queue.some((q) => q.alert.kind === 'follow'));
});

test('reactions can be off (tests still show), without a pose, or without a bubble', () => {
  const { poses, r, s } = setup();
  s.stream.reactions = false;
  r.push(follow('Ana'), s); assert.equal(r.queue.length, 0);
  s.stream.poses.follow = '';
  r.push(follow('Ana'), s, true); r.update(0, s);
  assert.equal(poses.active, null);
  assert.ok(r.text(s));
  s.stream.bubble = false;
  assert.equal(r.text(s), '');
  r.push({ kind: 'nope', name: 'x' }, s, true); assert.equal(r.queue.length, 0);
});

test('falls asleep when you leave and wakes when you are back; your own nap is left alone', () => {
  const w = new A.AwayWatch();
  const at = (t, seen, away, after = 10, tracking = true) => w.update(t, { tracking, seen, away, after });
  assert.equal(at(0, false, false), null);
  assert.equal(at(9999, false, false), null);
  assert.equal(at(10000, false, false), 'sleep');
  assert.equal(at(11000, true, true), null);
  assert.equal(at(11500, false, true), null);   // only passing by
  assert.equal(at(12000, true, true), null);
  assert.equal(at(12800, true, true), 'wake');
  w.reset();
  assert.equal(at(0, true, true), null);
  assert.equal(at(9000, true, true), null, 'you put it to sleep: it stays asleep');
  w.reset();
  assert.equal(at(0, false, false, 0), null); assert.equal(at(1e6, false, false, 0), null);
  w.reset();
  assert.equal(at(0, false, false, 10, false), null); assert.equal(at(1e6, false, false, 10, false), null, 'camera off');
});

test('waking it by hand while you are still away gives the full wait again', () => {
  const w = new A.AwayWatch();
  const at = (t, away) => w.update(t, { tracking: true, seen: false, away, after: 10 });
  at(0, false);
  assert.equal(at(10000, false), 'sleep');
  assert.equal(at(20000, true), null);
  assert.equal(at(20016, false), null, 'awake: not back to sleep at once');
  assert.equal(at(30000, false), null);
  assert.equal(at(30016, false), 'sleep');
});

test('the nap shuts the eyes and holds the head, and is not one of the listed poses', () => {
  const player = new P.PosePlayer();
  const joint = (k) => ({ q: new THREE.Quaternion(), [k]: new THREE.Quaternion(), w: 0, seen: false });
  const tracked = { headYaw: 0.6, headPitch: 0, headRoll: 0, mouthLevel: 0, lidL: 0, lidR: 0, arms: { left: joint('qe'), right: joint('qe') }, legs: { left: joint('qk'), right: joint('qk') } };
  player.toggle('away');
  let p;
  for (let i = 0; i < 180; i++) p = player.apply(tracked, S.DEFAULTS(), 1 / 60);
  assert.ok(p.lidL > 0.95 && p.lidR > 0.95);
  assert.ok(Math.abs(p.headYaw) < 0.05, `head turned ${p.headYaw}`);
  assert.ok(!P.POSES.some((x) => x.id === 'away'));
});

test('stream settings from a file are cleaned', () => {
  const d = S.DEFAULTS().stream;
  assert.deepEqual(S.mergeImported({}).stream, d);
  const s = S.mergeImported({ stream: { seconds: 999, awayAfter: 'x', awayText: 'y'.repeat(500), poses: { follow: 'nope', sub: '', raid: 'dab' }, texts: { follow: 'z'.repeat(99), sub: 5 }, chatChannel: 'https://twitch.tv/Ana', chatWait: -3 } }).stream;
  assert.deepEqual([s.texts.follow.length, s.texts.sub, s.chatChannel, s.chatWait], [80, '', 'ana', 0]);
  assert.equal(s.seconds, 15);
  assert.equal(s.awayAfter, 0);
  assert.equal(s.awayText.length, 60);
  assert.deepEqual([s.poses.follow, s.poses.sub, s.poses.raid], ['wave', '', 'dab']);
});

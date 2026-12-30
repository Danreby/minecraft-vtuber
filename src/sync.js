
// Talks to the local server: shared state (settings + skin), the shared background
// file, and a WebSocket that streams live tracking from the control page to OBS overlays.

export async function fetchState() {
  try {
    const r = await fetch('/api/state', { cache: 'no-store' });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

export async function fetchBackground() {
  try {
    const r = await fetch('/api/background', { cache: 'no-store' });
    return r.ok ? await r.blob() : null;
  } catch { return null; }
}

export async function uploadBackground(blob) {
  const r = await fetch('/api/background', { method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob });
  if (!r.ok) throw new Error(`Server refused the background (${r.status})`);
}

export async function deleteBackground() {
  await fetch('/api/background', { method: 'DELETE' }).catch(() => {});
}

/** Auto-reconnecting WebSocket link. role: 'control' | 'overlay'. */
export class Link {
  constructor(role, onMessage) {
    this.role = role;
    this.onMessage = onMessage;
    this.ws = null;
    this.connected = false;
    this.connect();
  }

  connect() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => { this.connected = true; ws.send(JSON.stringify({ type: 'hello', role: this.role })); this.onMessage({ type: 'open' }); };
    ws.onmessage = (e) => { try { this.onMessage(JSON.parse(e.data)); } catch (err) { console.warn(err); } };
    ws.onclose = () => {
      this.connected = false;
      this.onMessage({ type: 'closed' });
      setTimeout(() => this.connect(), 1500);   // server restarted? keep trying
    };
  }

  send(msg) {
    if (this.ws?.readyState === 1) this.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
}

/** Pose -> compact JSON-able object (quaternions as arrays). t: sender time (ms), for the overlay's interpolation. */
export function packPose(p, t) {
  const arm = (a) => a && {
    q: a.q.toArray(),
    qe: a.qe.toArray(),
    w: +a.w.toFixed(3),
    seen: a.seen
  };

  const leg = (l) => l && {
    q: l.q.toArray(),
    qk: l.qk.toArray(),
    w: +l.w.toFixed(3),
    seen: l.seen
  };

  const torso = (t) => t && {
    q: t.q.toArray(),
    w: +t.w.toFixed(3),
    seen: t.seen
  };

  return {
    type: 'pose',
    t: Number.isFinite(t) ? Math.round(t * 10) / 10 : undefined,
    headYaw: p.headYaw, headPitch: p.headPitch, headRoll: p.headRoll, lean: p.lean,
    blinkL: p.blinkL, blinkR: p.blinkR, mouthLevel: p.mouthLevel, gaze: p.gaze || 0, gazeX: +(p.gazeX || 0).toFixed(3), gazeY: +(p.gazeY || 0).toFixed(3), lidL: +(p.lidL || 0).toFixed(3), lidR: +(p.lidR || 0).toFixed(3), eyesTracked: !!p.eyesTracked,
    browL: +(p.browL || 0).toFixed(3), browR: +(p.browR || 0).toFixed(3), smile: +(p.smile || 0).toFixed(3), talk: p.talk,
    browTiltL: +(p.browTiltL || 0).toFixed(3), browTiltR: +(p.browTiltR || 0).toFixed(3),
    arms: p.arms && { left: arm(p.arms.left), right: arm(p.arms.right) },
    hands: p.hands && { left: { closed: !!p.hands.left.closed, seen: !!p.hands.left.seen }, right: { closed: !!p.hands.right.closed, seen: !!p.hands.right.seen } },
    legs: p.legs && { left: leg(p.legs.left), right: leg(p.legs.right) },
    torso: torso(p.torso),
    bubble: p.bubble || undefined,
    eyes: p.eyes && Object.fromEntries(Object.entries(p.eyes).map(([k, v]) => [k, +v.toFixed(3)])),
    body: p.body && { x: +p.body.x.toFixed(3), y: +p.body.y.toFixed(3), yaw: p.body.yaw, pitch: p.body.pitch, q: p.body.q.toArray() },
  };
}

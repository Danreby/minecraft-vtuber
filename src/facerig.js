// Designed face: eyes, pupils, eyebrows and a mouth as their own pixel-art parts, drawn on a layer
// just above the head's front and moved by face tracking (Face designer, studio.js). The layer is
// much finer than skin pixels, so parts move, stretch and resize smoothly instead of in pixel steps.
// Places and sizes are in skin pixels on the 8×8 face: x from the viewer's left (the character's
// right), y from the top. Side R is the character's right eye (on the viewer's left), L the other.
// The pupils and eyelids move like this fork's floating irises: the avatar's eye motion (eye-motion.js)
// drives them, so they glide, glance on their own, lead head turns and follow half-closed eyes.
import * as THREE from 'three';

export const RES = 64;   // layer texels per skin pixel (the layer is 8 × RES square)

const DARK = '#3b2a26';

/** A pixel-art part: w×h pixels, each '#rrggbb' or null. Made from rows of characters mapped by colors. */
export function sprite(rows, colors) {
  return { w: rows[0].length, h: rows.length, px: [...rows.join('')].map((ch) => colors[ch] ?? null) };
}
export const blankSprite = (w, h) => ({ w, h, px: Array(w * h).fill(null) });
export const isBlank = (s) => !s || s.px.every((v) => !v);

/** A w×h copy of s, keeping its middle. */
export function resizeSprite(s, w, h) {
  const out = blankSprite(w, h), ox = Math.floor((w - s.w) / 2), oy = Math.floor((h - s.h) / 2);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const X = x + ox, Y = y + oy;
    if (X >= 0 && X < w && Y >= 0 && Y < h) out.px[Y * w + X] = s.px[y * s.w + x];
  }
  return out;
}

/** A left-right mirrored copy of s. */
export function flipSprite(s) {
  const out = blankSprite(s.w, s.h);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) out.px[y * s.w + x] = s.px[y * s.w + s.w - 1 - x];
  return out;
}

// Every part has its own width and height (skin pixels), whatever its pixel count.
// The default face is made for the default skin (src/default-skin.png): its eyes are on row 6, its mouth on row 7.
const SKIN = '#d9c3c3', LIP = '#fdaabb', LIP_IN = '#f59eaf';
const rightEye = () => ({
  eye: { show: true, x: 2, y: 6.5, w: 2, h: 1, sprite: sprite(['#########', '#########', '#########', '#########', '#########'], { '#': SKIN }) },
  closed: { w: 2, h: 0.5, sprite: sprite(['........', '########'], { '#': '#cdaaa7' }) },   // centred on the eye
  pupil: { show: true, clip: true, dx: 0.5, dy: 0, w: 1, h: 1, rangeLeft: 0.5, rangeRight: 0.5, rangeY: 0.3,
    sprite: sprite(['#####', '#####', '#####', '#####', '#####'], { '#': '#9e6873' }) },
  brow: { show: true, dx: 0, dy: -1, w: 2, h: 0.65, raise: 0.7, lower: 0.5, tilt: 0.8,
    sprite: sprite(['####++++', '####++++', '####++++', '####++++'], { '#': '#694b51', '+': '#50323a' }) },
});

/** A pupil's look ranges, mirrored: looking left on one side of the face is looking right on the other. */
const swapRanges = (p) => ({ rangeLeft: p.rangeRight ?? p.rangeX, rangeRight: p.rangeLeft ?? p.rangeX });

/** The other eye: side R mirrored across the face. */
export function mirrorSide(R) {
  const flip = (p, dx) => ({ ...p, ...(dx ? { dx: -p.dx } : {}), sprite: flipSprite(p.sprite) });
  return { eye: { ...flip(R.eye), x: 8 - R.eye.x }, closed: flip(R.closed), pupil: { ...flip(R.pupil, true), ...swapRanges(R.pupil) }, brow: flip(R.brow, true) };
}
const mouthShape = (rows) => sprite(rows, { '#': LIP, '+': LIP_IN });

export const RIG_DEFAULTS = () => ({
  useEyes: false,          // animated eyes on the face layer (settings.js turns them on: they are the app's eyes)
  useMouth: false,         // the designed mouth replaces the simple one
  smooth: false,           // soften painted pixels instead of keeping them as hard blocks
  cover: false,            // hide the skin's own face under one colour
  coverColor: '',          // '' = the skin's own skin tone
  separate: { eye: false, pupil: false, closed: false, brow: false },   // parts the left eye has its own of; the rest mirror the right eye's
  hideEye: '',             // '' both eyes | 'R' | 'L': that eye isn't drawn at all (eyepatches)
  blink: 'lid',            // lid (closes from the top, then the closed eye) | swap (closed eye at once) | none
  lash: true,              // lid: a darker line along the bottom of the closing eyelid, like the floating eyes'
  browBlink: 0.35,         // skin pixels the eyebrows drop when the eye closes
  sides: { R: rightEye(), L: mirrorSide(rightEye()) },
  mouth: {
    style: 'paint',        // shape (built from the settings below) | paint (painted shapes)
    x: 4, y: 7.55, w: 1.55,   // centre and width, skin pixels
    h: 0.3,                // painted: height of the closed / smile / frown shapes
    widen: 0.3,            // extra width at a full smile
    widenTalk: 0.15,       // extra width when talking loudest (grows with how open the mouth is)
    lineWidth: 0.25,       // built: line thickness, skin pixels
    restWidth: 0,          // built: thickness of the closed mouth (0: the line thickness), e.g. as thick as the skin's mouth
    curve: 0.4,            // how far the corners rise (smile) or drop (frown)
    openMin: 0.05, openMax: 1.5,   // height while talking quietly .. loudly
    line: DARK, inside: '#5a1a22', teeth: '#f4f1ea', showTeeth: true,
    exprAt: 0.05,          // painted: how much smile / frown switches shape (closed or talking)
    shapes: {
      closed: mouthShape(['.########.', '##++++++##', '##++++++##', '.########.']),
      smile: mouthShape(['#........#', '##########', '.#++++++#.', '..######..', '..........']),
      frown: mouthShape(['..........', '..######..', '.########.', '.##....##.', '..........']),
      open: mouthShape(['............', '............', '.##########.', '##++++++++##', '.##########.', '............', '............']),
      // Talking while smiling / frowning (empty: the plain Open shape).
      openSmile: mouthShape(['............', '............', '############', '#++++++++++#', '.##########.', '............', '............']),
      openFrown: mouthShape(['............', '............', '.##########.', '#++++++++++#', '############', '............', '............']),
    },
  },
});

/** Is this still the default design (made for the default skin), on or off? */
export const isDefaultRig = (rig) => { const { unfitted, ...r } = rig; return JSON.stringify({ ...r, useEyes: false, useMouth: false }) === JSON.stringify(RIG_DEFAULTS()); };

/** The first skin row (0-7) that belongs to the mouth: the rows nearer the mouth than the eyes. Splits the face when only one is designed. */
export const mouthRow = (rig) => Math.ceil(((sideOf(rig, 'R').eye.y + sideOf(rig, 'L').eye.y) / 2 + rig.mouth.y) / 2 - 0.5);

/**
 * The face-tracking values the designed face uses (all -1..1 or 0..1). gx + = towards the viewer's right,
 * gy + = up, brows + = raised, smile + = smiling, lids 0 open .. 1 shut (L / R: the avatar's own eyes).
 * eyes: the avatar's eye motion ({ x, y, lid: { L, R } }, eye-motion.js), which moves the floating irises:
 * with it the pupils glide and blink exactly like them. Without it, the pose's own gaze and lids.
 */
export function rigInput(pose, eyes) {
  const num = (v) => (Number.isFinite(v) ? v : 0), clamp = (v) => Math.max(-1, Math.min(1, num(v)));
  const lid = (s) => (eyes ? num(eyes.lid?.[s]) : Math.max(num(pose['lid' + s]), pose['blink' + s] ? 1 : 0));
  return {
    gx: clamp(eyes ? eyes.x : pose.gazeX), gy: -clamp(eyes ? eyes.y : pose.gazeY) || 0,   // || 0: no -0
    browL: clamp(pose.browL), browR: clamp(pose.browR), tiltL: clamp(pose.browTiltL), tiltR: clamp(pose.browTiltR), smile: clamp(pose.smile),
    lidL: lid('L'), lidR: lid('R'),
    // The expression of a preset pose (poses.js).
    wide: Math.max(0, clamp(pose.eyes?.wide)), happy: Math.max(0, clamp(pose.eyes?.happy)), heart: Math.max(0, clamp(pose.eyes?.heart)), slant: clamp(pose.eyes?.slant),
    level: pose.mouthLevel || 0, open: Math.max(num(pose.talk), pose.mouthLevel === 2 ? 0.75 : 0),
  };
}

// ---- Drawing --------------------------------------------------------------------------------

const cache = new WeakMap();
/** A sprite as a canvas (cached; call spriteChanged after editing its pixels). */
export function spriteCanvas(s) {
  let c = cache.get(s);
  if (c) return c;
  c = document.createElement('canvas');
  // Sprites come from settings files too: a bad size or pixel list must not throw on every frame.
  const size = (v) => Math.min(128, Math.max(1, v | 0));
  c.width = size(s.w); c.height = size(s.h);
  const ctx = c.getContext('2d'), img = ctx.createImageData(c.width, c.height);
  (Array.isArray(s.px) ? s.px : []).forEach((col, i) => {
    if (typeof col !== 'string' || i >= c.width * c.height) return;
    const n = parseInt(col.slice(1), 16);
    img.data.set([n >> 16, (n >> 8) & 255, n & 255, 255], i * 4);
  });
  ctx.putImageData(img, 0, 0);
  cache.set(s, c);
  return c;
}
export const spriteChanged = (s) => cache.delete(s);

/** The layer rectangle [x, y, w, h] (texels) of a box centred at (cx, cy), w × h skin pixels. */
export function box(cx, cy, w, h) {
  const W = Math.max(1, Math.round(w * RES)), H = Math.max(1, Math.round(h * RES));
  return [Math.round(cx * RES - W / 2), Math.round(cy * RES - H / 2), W, H];
}

/** Draw sprite s centred at (cx, cy), w × h skin pixels, mirrored if flip. */
function put(ctx, s, cx, cy, w, h, flip) {
  const [x, y, W, H] = box(cx, cy, w, h);
  if (!flip) return ctx.drawImage(spriteCanvas(s), x, y, W, H);
  ctx.save();
  ctx.translate(x + W, y);
  ctx.scale(-1, 1);
  ctx.drawImage(spriteCanvas(s), 0, 0, W, H);
  ctx.restore();
}

const layers = [];
/** Scratch layer i, cleared in rect r only (the rest is never copied out). */
function layer(i, smooth, r) {
  const c = (layers[i] ||= document.createElement('canvas'));
  if (c.width !== 8 * RES) c.width = c.height = 8 * RES;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = smooth;
  ctx.clearRect(...r);
  return ctx;
}

/** One side's parts, each with flip (draw mirrored): side L's parts are side R's reflected, except those edited separately (rig.separate). */
export function sideOf(rig, s) {
  const own = (k) => ({ ...rig.sides[s][k], flip: false });
  if (s === 'R') return { eye: own('eye'), closed: own('closed'), pupil: own('pupil'), brow: own('brow') };
  const R = rig.sides.R, sep = rig.separate || {};
  const mir = (k, at) => (sep[k] ? own(k) : { ...R[k], flip: true, ...at });
  return { eye: mir('eye', { x: 8 - R.eye.x }), closed: mir('closed'), pupil: mir('pupil', { dx: -R.pupil.dx, ...swapRanges(R.pupil) }), brow: mir('brow', { dx: -R.brow.dx }) };
}

/** Where a part is drawn, as { x, y, w, h } in skin pixels (centre and size) at rest. */
export function partBox(rig, s, part) {
  const S = sideOf(rig, s), e = S.eye;
  const at = (p, x, y) => ({ x, y, w: p.w, h: p.h });
  if (part === 'pupil') return at(S.pupil, e.x + S.pupil.dx, e.y + S.pupil.dy);
  if (part === 'brow') return at(S.brow, e.x + S.brow.dx, e.y + S.brow.dy);
  return at(part === 'closed' ? S.closed : e, e.x, e.y);
}

const HEART = sprite(['.##.##.', '#o#####', '#######', '.#####.', '..###..', '...#...'], { '#': '#ff3b5c', o: '#ffd0d8' });
const STEPS = 8;   // blocks across a slanted lid or a smiling eye, so they stay pixel art

/** An eye smiled shut: a dark ^ as wide as the eye. */
function drawSmile(ctx, eye) {
  const [x, y, w, h] = box(eye.x, eye.y, eye.w, Math.min(1, Math.max(0.6, eye.h * 0.5))), t = Math.round(RES * 0.4);
  ctx.fillStyle = DARK;
  for (let i = 0; i < STEPS; i++) {
    const a = Math.round((w * i) / STEPS), b = Math.round((w * (i + 1)) / STEPS), side = Math.abs(((i + 0.5) / STEPS) * 2 - 1);
    ctx.fillRect(x + a, y + Math.round((h - t) * side ** 1.5), b - a, t);
  }
}

function drawEye(ctx, rig, s, input) {
  const S = sideOf(rig, s), { pupil: P0, brow, closed } = S, { wide = 0, happy = 0, heart = 0, slant = 0 } = input;
  const lid = input['lid' + s];
  // Wide open: a taller eye around a smaller pupil.
  const eye = { ...S.eye, w: S.eye.w * (1 + 0.1 * wide), h: S.eye.h * (1 + 0.35 * wide) };
  const small = (1 - 0.3 * wide) * (1 - heart), pupil = { ...P0, show: P0.show && small > 0.05, w: P0.w * small, h: P0.h * small };
  const eyeLid = rig.blink === 'none' ? 0 : lid;
  if (happy > 0.6 && rig.blink !== 'none') drawSmile(ctx, S.eye);
  else if (rig.blink === 'swap' ? eyeLid > 0.5 : eyeLid > 0.95) put(ctx, closed.sprite, eye.x, eye.y, closed.w, closed.h, closed.flip);
  else {
    // Work only in the area the eye and its pupil cover (plus a texel for softened edges), not the whole layer.
    // A pupil may have more room on one side of its eye than the other (as the floating irises do).
    const rx = (input.gx < 0 ? pupil.rangeLeft : pupil.rangeRight) ?? pupil.rangeX ?? 0;
    const px = eye.x + pupil.dx + input.gx * rx, py = eye.y + pupil.dy - input.gy * pupil.rangeY;
    const e = box(eye.x, eye.y, eye.w, eye.h), p = box(px, py, pupil.w, pupil.h);
    const x0 = Math.min(e[0], p[0]) - 2, y0 = Math.min(e[1], p[1]) - 2;
    const r = [x0, y0, Math.max(e[0] + e[2], p[0] + p[2]) + 2 - x0, Math.max(e[1] + e[3], p[1] + p[3]) + 2 - y0];
    const L = layer(0, rig.smooth, r);
    if (eye.show) put(L, eye.sprite, eye.x, eye.y, eye.w, eye.h, eye.flip);
    if (pupil.show) {
      const P = pupil.clip ? layer(1, rig.smooth, r) : L;
      put(P, pupil.sprite, px, py, pupil.w, pupil.h, pupil.flip);
      if (pupil.clip) {
        // Keep the pupil inside the eye's shape, drawn or not (clipped to r: the rest of the layer is left alone).
        P.save();
        P.beginPath(); P.rect(...r); P.clip();
        P.globalCompositeOperation = 'destination-in';
        put(P, eye.sprite, eye.x, eye.y, eye.w, eye.h, eye.flip);
        P.restore();
        L.drawImage(P.canvas, ...r, ...r);
      }
    }
    if (rig.blink === 'lid' && (eyeLid > 0 || Math.abs(slant) > 0.02)) {
      const n = Math.abs(slant) > 0.02 ? STEPS : 1;
      for (let i = 0; i < n; i++) {
        // A slanted lid hangs lower at the nose (determined) or at the outer end (worried).
        const xn = ((i + 0.5) / n) * 2 - 1, toNose = (s === 'R' ? 1 + xn : 1 - xn) / 2;
        const down = Math.round(e[3] * Math.min(1, eyeLid + (n > 1 ? 0.55 * Math.abs(slant) * (slant < 0 ? toNose : 1 - toNose) : 0)));
        const x = e[0] + Math.round((e[2] * i) / n), w = e[0] + Math.round((e[2] * (i + 1)) / n) - x;
        L.clearRect(x, e[1], w, down);
        // The lid's edge, like the floating eyes' lash: a dark line just above what is still open, inside the eye's shape.
        if (rig.lash !== false && down > 0 && down < e[3]) {
          const t = Math.min(e[3] - down, Math.max(1, Math.round(RES * 0.2)));
          L.save();
          L.globalCompositeOperation = 'source-atop';   // only over the eye and pupil that are drawn
          L.fillStyle = DARK;
          L.fillRect(x, e[1] + down, w, t);
          L.restore();
        }
      }
    }
    ctx.drawImage(L.canvas, ...r, ...r);
    if (heart > 0.05) { const size = Math.min(2.2, 1.1 * Math.max(eye.w, eye.h)) * heart; put(ctx, HEART, S.eye.x, S.eye.y, size, size * 0.86 * (1 - eyeLid)); }
  }
  if (brow.show) drawBrow(ctx, rig, s, S.eye, brow, input, lid);
}

/**
 * An eyebrow: raised or lowered whole (input.brow*), then tilted about its middle (input.tilt*): + lifts
 * the end nearest the nose (worried, surprised), - drops it (angry). The tilt shears the brow column by
 * column, the way pixel-art brows are drawn at an angle, instead of rotating (and blurring) the sprite.
 */
function drawBrow(ctx, rig, s, eye, brow, input, lid) {
  const lim = (v) => Math.max(-1, Math.min(1, v));
  const b = lim((input['brow' + s] || 0) + 0.8 * (input.wide || 0)), tilt = lim((input['tilt' + s] || 0) + (input.slant || 0)) * (brow.tilt ?? 0.8);
  const y = eye.y + brow.dy - b * (b > 0 ? brow.raise : brow.lower) + lid * rig.browBlink;
  const x = eye.x + brow.dx;
  if (Math.abs(tilt) * RES < 0.5) return put(ctx, brow.sprite, x, y, brow.w, brow.h, brow.flip);
  const r = box(x, y, brow.w, brow.h), pad = Math.ceil(Math.abs(tilt) * RES / 2) + 1;
  const area = [r[0], r[1] - pad, r[2], r[3] + 2 * pad];
  const L = layer(2, rig.smooth, area);
  put(L, brow.sprite, x, y, brow.w, brow.h, brow.flip);
  // The inner end is the one nearer the middle of the face: the right side of side R's brow, the left of side L's.
  const inner = s === 'R' ? 1 : -1;
  for (let i = 0; i < r[2]; i++) {
    const xn = ((i + 0.5) / r[2]) * 2 - 1;   // -1 .. 1 across the brow, left to right
    const off = Math.round(-tilt * RES * (xn * inner) / 2);
    ctx.drawImage(L.canvas, r[0] + i, area[1], 1, area[3], r[0] + i, area[1] + off, 1, area[3]);
  }
}

/** Mouth height in skin pixels for these inputs (0 = closed). */
const mouthOpen = (m, input) => (input.level > 0 ? m.openMin + (m.openMax - m.openMin) * Math.min(1, input.open) : 0);

function drawMouth(ctx, m, input) {
  const e = Math.max(-1, Math.min(1, input.smile));
  const open = mouthOpen(m, input);
  const w = m.w + Math.max(0, e) * m.widen + (input.level > 0 ? Math.min(1, input.open) * m.widenTalk : 0);
  if (m.style === 'paint') {
    const S = m.shapes, smiling = e > m.exprAt, frowning = e < -m.exprAt;
    let s = input.level > 0
      ? (smiling && !isBlank(S.openSmile) ? S.openSmile : frowning && !isBlank(S.openFrown) ? S.openFrown : S.open)
      : smiling ? S.smile : frowning ? S.frown : S.closed;
    if (isBlank(s)) s = S.closed;
    put(ctx, s, m.x, m.y, w, input.level > 0 && s !== S.closed ? Math.max(open, 0.05) : m.h);   // open shapes stretch
    return;
  }
  // Built: a line bent by smile / frown that opens into a lens shape, one texel column at a time.
  const W = Math.max(2, Math.round(w * RES)), x0 = Math.round(m.x * RES - W / 2), t = Math.max(1, Math.round(m.lineWidth * RES));
  const lift = e * m.curve * RES, hh = (open * RES) / 2;
  const fill = (color, x, y, h) => { ctx.fillStyle = color; ctx.fillRect(x, y, 1, h); };
  for (let i = 0; i < W; i++) {
    const xn = ((i + 0.5) / W) * 2 - 1;
    const yc = m.y * RES - lift * xn * xn;
    const h = hh * Math.sqrt(1 - xn * xn);
    if (h < 0.5) { const r = Math.max(t, Math.round((m.restWidth || 0) * RES)); fill(m.line, x0 + i, Math.round(yc - r / 2), r); continue; }
    const top = Math.round(yc - h), bot = Math.round(yc + h);
    fill(m.inside, x0 + i, top, bot - top);
    if (m.showTeeth && bot - top > 2 * t + 1) fill(m.teeth, x0 + i, top + t, Math.max(1, Math.round((bot - top) * 0.25)));
    fill(m.line, x0 + i, top, t);
    fill(m.line, x0 + i, bot - t, t);
  }
}

/** Draw the designed face (its eyes, its mouth or both) on ctx (an 8·RES square canvas). tone: the skin tone for cover. */
export function drawFace(ctx, rig, input, tone, parts = { eyes: true, mouth: true }) {
  const N = 8 * RES;
  ctx.imageSmoothingEnabled = rig.smooth;
  ctx.clearRect(0, 0, N, N);
  if (rig.cover) {   // only over the rows of the parts drawn, so a simple eye or mouth still shows
    const y = mouthRow(rig) * RES, top = parts.eyes ? 0 : y, bottom = parts.mouth ? N : y;
    ctx.fillStyle = rig.coverColor || tone;
    ctx.fillRect(0, top, N, bottom - top);
  }
  if (parts.eyes) for (const s of ['R', 'L']) if (rig.hideEye !== s) drawEye(ctx, rig, s, input);
  if (parts.mouth) drawMouth(ctx, rig.mouth, input);
}

/** Bump after editing the designed face in place, so the model redraws it. */
export const rigEdits = { n: 0 };

/** The designed face on the model: a plane just in front of the head, under the hat layer. */
export class FaceRig {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = 8 * RES;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);   // mipmapped: no shimmer from afar
    // Up close, hard texel edges like the skin's own pixels (rig.smooth softens them instead).
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.key = '';
    // Pulled towards the camera in the depth test so it never flickers against the face.
    const opts = { map: this.texture, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 };
    this.lit = new THREE.MeshStandardMaterial({ ...opts, metalness: 0 });
    this.unlit = new THREE.MeshBasicMaterial(opts);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), this.lit);
    this.mesh.position.set(0, 4, 4.005);   // the head's front is at z = 4, its hat layer starts there
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
  }

  /** eyes: draw the eyes (default: rig.useEyes; the model passes false when this skin's eyes could not be read). */
  update(rig, input, tone, model, noMouth = false, eyes = !!rig?.useEyes) {
    const parts = { eyes: !!eyes, mouth: !!rig?.useMouth && !noMouth };
    const mag = rig?.smooth ? THREE.LinearFilter : THREE.NearestFilter;
    if (this.texture.magFilter !== mag) { this.texture.magFilter = mag; this.texture.needsUpdate = true; this.key = ''; }
    this.mesh.visible = parts.eyes || parts.mouth;
    if (!this.mesh.visible) return;
    this.mesh.material = model.shading === 'unlit' ? this.unlit : this.lit;
    this.lit.roughness = model.roughness;
    // Redraw (and re-upload the texture) only when something visible changed.
    // Steps of 1/50 move a part less than one texel at the default ranges; tracking jitter below that is skipped.
    const key = `${Object.values(input).map((v) => Math.round(v * 50)).join()}|${rigEdits.n}|${tone}|${parts.eyes}${parts.mouth}`;
    if (key === this.key && rig === this.rig) return;
    this.key = key; this.rig = rig;
    drawFace(this.ctx, rig, input, tone, parts);
    this.texture.needsUpdate = true;
  }
}

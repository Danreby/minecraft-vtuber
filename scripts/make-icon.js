// Draws the app icon: a blocky voxel head seen from above at an angle, like a 3D block render, with a
// dark chiselled outline and a small red "live" badge. Writes electron/icon.png (256×256, the installer
// turns it into the .ico) and prints the 8×8 front face for the browser tab icon in index.html.
//   node scripts/make-icon.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZE = 256, SS = 4;   // output size and supersampling per axis

// Palette (an original character: copper hair, green eyes).
const C = {
  H: [214, 146, 74], h: [176, 112, 52], k: [138, 84, 36],      // hair light / mid / dark
  S: [244, 196, 142], s: [222, 166, 110],                       // skin / skin shade
  W: [246, 246, 246], G: [38, 178, 70], g: [14, 104, 36],       // eye white / iris / iris shade
  M: [150, 78, 62], E: [206, 150, 100],                         // mouth / ear
};
const FRONT = [
  'HhHHkHhH',
  'hHHhHHHk',
  'kSSSSSSh',
  'SSSSSSSS',
  'SWGSSGWS',
  'SWgSSgWS',
  'SSSMMSSS',
  'SsSSSSsS',
];
const TOP = [
  'HhHHkHhH',
  'hHkHHhHH',
  'HHHhHHkH',
  'kHhHHHHh',
  'HHHHkHhH',
  'HhHHHhHk',
  'hHkHhHHH',
  'HHHhHHkh',
];
const SIDE = [   // the head's right side, front edge on the left
  'hHHkHhHH',
  'HhHHhHkH',
  'SkHhHHhH',
  'SSkHHkHh',
  'SSSEEhHk',
  'SSSEEShH',
  'SSSSSSSh',
  'sSSSSSSs',
];

// A tiny fixed per-texel brightness wobble, so flat faces read as a crafted surface.
const wobble = (face, r, c) => 1 + (((r * 37 + c * 91 + face * 53) % 17) / 16 - 0.5) * 0.08;

// Projection: x to the right and down, z (towards the viewer) to the left and down, y up.
// The front face (z = 1) is turned a little more towards the viewer than the side.
const EX = [0.94, 0.20], EZ = [-0.46, 0.30], EY = [0, -0.96];
const SCALE = 132;
const ORIGIN = [140, 62];   // screen position of the cube's top-back corner (x = 0, y = 1, z = 0) before centring

const P = (x, y, z) => [
  ORIGIN[0] + (x * EX[0] + z * EZ[0] + (y - 1) * EY[0]) * SCALE,
  ORIGIN[1] + (x * EX[1] + z * EZ[1] + (y - 1) * EY[1]) * SCALE,
];
// Faces: origin corner, u axis, v axis (texture row 0 at v = 0), texture, shade.
const faces = [
  { o: P(0, 1, 0), u: P(1, 1, 0), v: P(0, 1, 1), tex: TOP, shade: 1.12, id: 0 },          // top: back edge is row 0
  { o: P(0, 1, 1), u: P(1, 1, 1), v: P(0, 0, 1), tex: FRONT, shade: 1.0, id: 1 },         // front: the face
  { o: P(1, 1, 1), u: P(1, 1, 0), v: P(1, 0, 1), tex: SIDE, shade: 0.74, id: 2 },         // right side
];
for (const f of faces) {
  const a = [f.u[0] - f.o[0], f.u[1] - f.o[1]], b = [f.v[0] - f.o[0], f.v[1] - f.o[1]];
  const det = a[0] * b[1] - a[1] * b[0];
  f.inv = (x, y) => { const dx = x - f.o[0], dy = y - f.o[1]; return [(dx * b[1] - dy * b[0]) / det, (a[0] * dy - a[1] * dx) / det]; };
}

// Centre the cube (and badge) in the icon.
const corners = [];
for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) corners.push(P(x, y, z));
const minX = Math.min(...corners.map((p) => p[0])), maxX = Math.max(...corners.map((p) => p[0]));
const minY = Math.min(...corners.map((p) => p[1])), maxY = Math.max(...corners.map((p) => p[1]));
const shift = [SIZE / 2 - (minX + maxX) / 2, SIZE / 2 - (minY + maxY) / 2 + 4];

/** Which face and texel a screen point hits, or null. */
function hit(x, y) {
  x -= shift[0]; y -= shift[1];
  for (const f of faces) {
    const [u, v] = f.inv(x, y);
    if (u >= 0 && u < 1 && v >= 0 && v < 1) return { f, u, v };
  }
  return null;
}

const OUTLINE = [28, 20, 16];
const W = SIZE * SS;
// Coverage of the cube at supersampled resolution, for the outline.
const cover = new Uint8Array(W * W);
for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) cover[y * W + x] = hit((x + 0.5) / SS, (y + 0.5) / SS) ? 1 : 0;
// Distance to the cube, in output pixels, by a coarse chamfer pass (good enough for an outline).
const dist = new Float32Array(W * W).fill(1e9);
for (let i = 0; i < W * W; i++) if (cover[i]) dist[i] = 0;
const pass = (order) => {
  for (const y of order(W)) for (const x of order(W)) {
    const i = y * W + x;
    for (const [dx, dy, d] of [[-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1], [-1, -1, 1.414], [1, 1, 1.414], [-1, 1, 1.414], [1, -1, 1.414]]) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= W) continue;
      const n = dist[yy * W + xx] + d;
      if (n < dist[i]) dist[i] = n;
    }
  }
};
const fwd = (n) => Array.from({ length: n }, (_, i) => i), back = (n) => fwd(n).reverse();
pass(fwd); pass(back);
const OUTLINE_PX = 7 * SS;

// Live badge: a pixel-rounded red square with a white centre dot, top right.
const BADGE = { x: 212, y: 30, r: 22 };
function badge(x, y) {
  const dx = Math.abs(x - BADGE.x), dy = Math.abs(y - BADGE.y), r = BADGE.r;
  const cell = 6, qx = Math.floor(dx / cell), qy = Math.floor(dy / cell), n = Math.ceil(r / cell);
  const inside = (q, rr) => qx < rr && qy < rr && !(qx === rr - 1 && qy === rr - 1);
  if (inside(0, n - 1) && qx < 1 && qy < 1) return [255, 255, 255];
  if (inside(0, n)) return [222, 44, 44];
  if (inside(0, n + 1)) return OUTLINE;
  return null;
}

function texel(h) {
  const r = Math.min(7, Math.floor(h.v * 8)), c = Math.min(7, Math.floor(h.u * 8));
  const base = C[h.f.tex[r][c]];
  let k = h.f.shade * wobble(h.f.id, r, c);
  // Bevel: darken a thin band along each face's edges, like chiselled stone.
  const e = Math.min(h.u, 1 - h.u, h.v, 1 - h.v);
  if (e < 0.018) k *= 0.62; else if (e < 0.035) k *= 0.86;
  return base.map((v) => Math.max(0, Math.min(255, v * k)));
}

const out = Buffer.alloc(SIZE * SIZE * 4);
for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
  let r = 0, g = 0, b = 0, a = 0;
  for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
    const px = x + (sx + 0.5) / SS, py = y + (sy + 0.5) / SS;
    const X = x * SS + sx, Y = y * SS + sy;
    let col = badge(px, py);
    if (!col) {
      const h = hit(px, py);
      if (h) col = texel(h);
      else if (dist[Y * W + X] <= OUTLINE_PX) col = OUTLINE;
    }
    if (col) { r += col[0]; g += col[1]; b += col[2]; a += 1; }
  }
  const n = SS * SS, i = (y * SIZE + x) * 4;
  out[i] = a ? Math.round(r / a) : 0; out[i + 1] = a ? Math.round(g / a) : 0; out[i + 2] = a ? Math.round(b / a) : 0;
  out[i + 3] = Math.round((a / n) * 255);
}

// PNG encoding (RGBA, no filter).
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0); ihdr.writeUInt32BE(SIZE, 4); ihdr[8] = 8; ihdr[9] = 6;
const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y++) out.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
const file = process.argv[2] || path.join(__dirname, '..', 'electron', 'icon.png');
fs.writeFileSync(file, png);
console.log('wrote', file);

// The browser tab icon: the front face, flat.
const hex = (rgb) => '%23' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
let svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8' shape-rendering='crispEdges'>`;
FRONT.forEach((row, r) => [...row].forEach((ch, c) => { svg += `<rect x='${c}' y='${r}' width='1' height='1' fill='${hex(C[ch])}'/>`; }));
console.log(`data:image/svg+xml,${svg}</svg>`);

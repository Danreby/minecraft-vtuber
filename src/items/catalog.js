// Built-in items, drawn as voxel layers (see voxelsFromLayers in voxels.js).
// Units are skin pixels: the head is 8 wide. slot says where the item sits:
//   topo  = on top of the head      rosto = on the face (eye height)
//   nuca  = back of the head        mao   = in the hand (shown when the hand closes)
// adjust is the default fine-tuning: position in pixels, rotation in degrees, scale.

/** One layer: a w×d block of `ch`, centred in a W×D layer. */
function rect(w, d, ch, W, D) {
  const x0 = Math.floor((W - w) / 2), z0 = Math.floor((D - d) / 2);
  return Array.from({ length: D }, (_, z) => Array.from({ length: W }, (_, x) =>
    (x >= x0 && x < x0 + w && z >= z0 && z < z0 + d) ? ch : '.').join(''));
}

/** Like rect, but only the outline of the block. `pick(i)` can colour border cells. */
function ring(w, d, ch, W, D, pick = () => ch) {
  const x0 = Math.floor((W - w) / 2), z0 = Math.floor((D - d) / 2);
  let i = 0;
  return Array.from({ length: D }, (_, z) => Array.from({ length: W }, (_, x) => {
    const inX = x >= x0 && x < x0 + w, inZ = z >= z0 && z < z0 + d;
    if (!inX || !inZ) return '.';
    const edge = x === x0 || x === x0 + w - 1 || z === z0 || z === z0 + d - 1;
    return edge ? pick(i++, x - x0, z - z0) : '.';
  }).join(''));
}

const repeat = (n, layer) => Array.from({ length: n }, () => layer);
const adj = (pos = [0, 0, 0], rot = [0, 0, 0], scale = 1) => ({ pos, rot, scale });

// Hand items are drawn standing up (handle at the bottom); the default rotation tips
// them forward out of the fist (70°, so they still read from the front while the arm hangs down).
const HAND = adj([0, 0, 0], [70, 0, 0], 0.8);

export const CATALOG = [
  {
    id: 'cartola', name: 'Cartola', slot: 'topo',
    palette: { b: '#1d1d22', r: '#b3262e' },
    layers: [rect(10, 10, 'b', 10, 10), rect(6, 6, 'r', 10, 10), ...repeat(4, rect(6, 6, 'b', 10, 10))],
    adjust: adj([0, -0.5, 0]),
  },
  {
    id: 'bone', name: 'Boné', slot: 'topo',
    palette: { a: '#2f6fd1', w: '#f2f2f2' },
    // 8×8 cap plus a 3-row visor sticking out at the front (last rows).
    layers: [
      rect(8, 11, 'a', 8, 11),
      [...rect(8, 8, 'a', 8, 8), '........', '........', '........'],
      [...rect(6, 6, 'a', 8, 8), '........', '........', '........'],
      [...rect(1, 1, 'w', 8, 8), '........', '........', '........'],
    ],
    adjust: adj([0, -1, 1.5]),
  },
  {
    id: 'coroa', name: 'Coroa', slot: 'topo',
    palette: { g: '#f2c14e', r: '#d63447', b: '#3f6fd8' },
    layers: [
      ring(8, 8, 'g', 8, 8),
      ring(8, 8, 'g', 8, 8, (i, x, z) => ((x === 3 || x === 4) && (z === 0 || z === 7) ? 'r' : (z === 3 || z === 4) && (x === 0 || x === 7) ? 'b' : 'g')),
      ring(8, 8, 'g', 8, 8, (i, x, z) => ((x + z) % 2 === 0 ? 'g' : '.')),
      ring(8, 8, 'g', 8, 8, (i, x, z) => ((x === 0 || x === 7) && (z === 0 || z === 7) ? 'g' : '.')),
    ],
    adjust: adj([0, -0.5, 0], [0, 0, 0], 1.05),
  },
  {
    id: 'chifres', name: 'Chifres', slot: 'topo',
    palette: { h: '#e9dfc8', k: '#8f8575' },
    layers: [
      ['..hh....hh..', '..hh....hh..'],
      ['..hh....hh..', '..hh....hh..'],
      ['.hh......hh.', '.hh......hh.'],
      ['hh........hh', '.h........h.'],
      ['k..........k', '............'],
    ],
    adjust: adj([0, -0.5, 0]),
  },
  {
    id: 'orelhas-gato', name: 'Orelhas de gato', slot: 'topo',
    palette: { f: '#3a3a40', p: '#f29bb3' },
    layers: [
      ['fff..fff', 'fpf..fpf'],
      ['ff....ff', 'ff....ff'],
      ['f......f', '........'],
    ],
    adjust: adj([0, -0.5, 0], [0, 0, 0], 1),
  },
  {
    id: 'oculos', name: 'Óculos', slot: 'rosto',
    palette: { k: '#1b1b1f', l: '#a8d8f0' },
    layers: [['kkkk.kkkk'], ['kllkkkllk'], ['kkkk.kkkk']],
    adjust: adj([0, 0, 1]),
  },
  {
    id: 'oculos-escuros', name: 'Óculos escuros', slot: 'rosto',
    palette: { k: '#1b1b1f', d: '#2c3440' },
    layers: [['.kkk.kkk.'], ['kdddkdddk'], ['kkkkkkkkk']],
    adjust: adj([0, 0, 1]),
  },
  {
    id: 'aureola', name: 'Auréola', slot: 'topo',
    palette: { y: '#ffe27a' },
    layers: [ring(8, 8, 'y', 8, 8)],
    adjust: adj([0, 2.5, 0]),
  },
  {
    id: 'microfone', name: 'Microfone', slot: 'mao',
    palette: { k: '#26262b', g: '#9aa0a8', m: '#5d636b' },
    layers: [
      ...repeat(4, rect(2, 2, 'k', 4, 4)),
      rect(4, 4, 'm', 4, 4),
      ...repeat(2, rect(4, 4, 'g', 4, 4)),
      rect(2, 2, 'g', 4, 4),
    ],
    adjust: HAND,
  },
  {
    id: 'espada', name: 'Espada', slot: 'mao',
    palette: { w: '#7a4b25', k: '#3b3b44', s: '#d9e1e8' },
    layers: [
      ...repeat(3, ['..w..']),
      ['kkkkk'],
      ...repeat(8, ['..s..']),
      ['..s..'],
    ],
    adjust: HAND,
  },
  {
    id: 'varinha', name: 'Varinha', slot: 'mao',
    palette: { w: '#5b3a1e', y: '#ffd84d' },
    layers: [
      ...repeat(7, ['..w..']),
      ['..y..'],
      ['yyyyy'],
      ['..y..'],
    ],
    adjust: HAND,
  },
];

const BY_ID = new Map(CATALOG.map((it) => [it.id, it]));

/** The built-in item with this id, or undefined. */
export function catalogItem(id) { return BY_ID.get(id); }

// Voxel items: a small 3D grid of coloured cells turned into one mesh.
// Used by the item catalog (drawn as text layers) and by user PNGs (extruded).
import * as THREE from 'three';

/**
 * Text layers -> grid. layers[y][z] is a row of x cells; y = 0 is the bottom layer,
 * z = 0 the back row. '.' (or a space) is empty; other characters are palette keys.
 * cells holds 0 for empty, otherwise 0xRRGGBB + 1.
 */
export function voxelsFromLayers(layers, palette) {
  const h = layers.length;
  const d = Math.max(...layers.map((l) => l.length));
  const w = Math.max(...layers.flatMap((l) => l.map((r) => r.length)));
  const cells = new Uint32Array(w * h * d);
  const colors = {};
  for (const [k, hex] of Object.entries(palette)) colors[k] = parseInt(hex.replace('#', ''), 16) + 1;
  layers.forEach((layer, y) => layer.forEach((row, z) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '.' || ch === ' ') continue;
      if (!colors[ch]) throw new Error(`Colour '${ch}' is not in the palette`);
      cells[(y * d + z) * w + x] = colors[ch];
    }
  }));
  return { w, h, d, cells };
}

const _c = new THREE.Color();
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/**
 * Grid -> BufferGeometry, 1 unit per cell, only faces that touch empty space.
 * anchor 'bottom': origin at the centre of the base. 'center': origin at the centre.
 */
export function buildVoxelGeometry(grid, { anchor = 'bottom' } = {}) {
  const { w, h, d, cells } = grid;
  const at = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= w || y >= h || z >= d) ? 0 : cells[(y * d + z) * w + x];
  const ox = -w / 2, oz = -d / 2, oy = anchor === 'center' ? -h / 2 : 0;
  const pos = [], nor = [], col = [], idx = [];
  for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    const v = at(x, y, z);
    if (!v) continue;
    _c.setHex(v - 1, THREE.SRGBColorSpace);
    const cx = x + 0.5 + ox, cy = y + 0.5 + oy, cz = z + 0.5 + oz;
    for (const n of DIRS) {
      if (at(x + n[0], y + n[1], z + n[2])) continue;
      // Two axes across the face, ordered so the winding faces outwards.
      const axis = n[0] ? 0 : n[1] ? 1 : 2, sign = n[axis];
      const a1 = (axis + 1) % 3, a2 = (axis + 2) % 3;
      const corners = sign > 0 ? [[-1, -1], [1, -1], [1, 1], [-1, 1]] : [[-1, 1], [1, 1], [1, -1], [-1, -1]];
      const base = pos.length / 3;
      for (const [s1, s2] of corners) {
        const p = [cx, cy, cz];
        p[axis] += sign * 0.5; p[a1] += s1 * 0.5; p[a2] += s2 * 0.5;
        pos.push(p[0], p[1], p[2]);
        nor.push(n[0], n[1], n[2]);
        col.push(_c.r, _c.g, _c.b);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

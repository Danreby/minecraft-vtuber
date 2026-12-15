// Transparent base-layer pixels leave holes, and only when the setting is on.
const { test } = require('node:test');
const assert = require('node:assert');

test('transparent skin pixels leave holes', async () => {
  const { buildPart } = await import('../src/model.js');
  // An opaque 64×64 skin; the head's front face is the 8×8 block at (8, 8).
  const skin = () => ({ scale: 1, data: { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4).fill(255) } });
  const clear = (s, x, y) => { s.data.data[(y * 64 + x) * 4 + 3] = 0; };
  const HEAD = { size: [8, 8, 8], uv: [0, 0], outer: [32, 0], min: [-4, 0, -4], inflate: 0.5 };
  const faces = (s, opts) => buildPart(HEAD, s, { voxelSize: 1, showOuter: false, ...opts }).index.count / 6;
  const all = 6 * 64;
  assert.equal(faces(skin(), { transparent: true }), all, 'opaque head: every face');
  const holey = skin(); clear(holey, 11, 12);
  assert.equal(faces(holey, { transparent: false }), all, 'setting off: drawn as before');
  assert.equal(faces(holey, { transparent: true }), all - 1, 'one hole');
  // Gaps between voxels have a dark core behind them; a skin with holes goes without it.
  assert.equal(faces(skin(), { transparent: true, voxelSize: 0.8 }) - faces(holey, { transparent: true, voxelSize: 0.8 }), 11, "the voxel (5 sides) and the core (6)");
  const gone = skin();
  for (let y = 0; y < 16; y++) for (let x = 0; x < 32; x++) clear(gone, x, y);
  assert.equal(faces(gone, { transparent: true }), 0, 'all transparent: nothing');
});

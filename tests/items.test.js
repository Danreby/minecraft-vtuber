const { test } = require('node:test');
const assert = require('node:assert');

const voxels = () => import('../src/items/voxels.js');
const catalog = () => import('../src/items/catalog.js');

const CUBE = [['aa', 'aa'], ['aa', 'aa']];
const PAL = { a: '#ff0000' };

test('voxelsFromLayers reads layers as y, rows as z, chars as x', async () => {
  const { voxelsFromLayers } = await voxels();
  const g = voxelsFromLayers(CUBE, PAL);
  assert.deepStrictEqual([g.w, g.h, g.d], [2, 2, 2]);
  assert.strictEqual([...g.cells].filter(Boolean).length, 8);
  const one = voxelsFromLayers([['.a']], PAL);
  assert.strictEqual([...one.cells].filter(Boolean).length, 1);
});

test('buildVoxelGeometry keeps only faces next to empty space', async () => {
  const { voxelsFromLayers, buildVoxelGeometry } = await voxels();
  assert.strictEqual(buildVoxelGeometry(voxelsFromLayers(CUBE, PAL)).index.count, 24 * 6);
  assert.strictEqual(buildVoxelGeometry(voxelsFromLayers([['a']], PAL)).index.count, 6 * 6);
});

test('anchor bottom puts the base at y = 0 and centres x/z; anchor center centres everything', async () => {
  const { voxelsFromLayers, buildVoxelGeometry } = await voxels();
  const grid = voxelsFromLayers([['aaaa'], ['aaaa']], PAL);   // 4 wide, 2 tall, 1 deep
  const b = buildVoxelGeometry(grid, { anchor: 'bottom' });
  b.computeBoundingBox();
  assert.strictEqual(b.boundingBox.min.y, 0);
  assert.strictEqual(b.boundingBox.min.x, -b.boundingBox.max.x);
  assert.strictEqual(b.boundingBox.min.z, -b.boundingBox.max.z);
  const c = buildVoxelGeometry(grid, { anchor: 'center' });
  c.computeBoundingBox();
  assert.strictEqual(c.boundingBox.min.y, -c.boundingBox.max.y);
});

test('every catalog item is valid and builds', async () => {
  const { CATALOG, catalogItem } = await catalog();
  const { voxelsFromLayers, buildVoxelGeometry } = await voxels();
  const ids = new Set();
  assert.ok(CATALOG.length >= 11);
  for (const it of CATALOG) {
    assert.ok(!ids.has(it.id), `duplicate id ${it.id}`); ids.add(it.id);
    assert.ok(['topo', 'rosto', 'nuca', 'mao'].includes(it.slot), `${it.id} slot`);
    for (const layer of it.layers) for (const row of layer) for (const ch of row) {
      if (ch !== '.') assert.ok(it.palette[ch], `${it.id} uses '${ch}' without a colour`);
    }
    assert.ok(buildVoxelGeometry(voxelsFromLayers(it.layers, it.palette)).index.count > 0, it.id);
    assert.ok(Array.isArray(it.adjust.pos) && Array.isArray(it.adjust.rot) && it.adjust.scale > 0, `${it.id} adjust`);
    assert.strictEqual(catalogItem(it.id), it);
  }
  for (const id of ['cartola', 'bone', 'coroa', 'chifres', 'orelhas-gato', 'oculos', 'oculos-escuros', 'aureola', 'microfone', 'espada', 'varinha']) {
    assert.ok(ids.has(id), `missing ${id}`);
  }
});

const png = () => import('../src/items/png.js');

/** w×h RGBA, every pixel opaque red unless `clear` lists [x, y] to make transparent. */
function rgba(w, h, clear = []) {
  const a = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) a.set([255, 0, 0, 255], i * 4);
  for (const [x, y] of clear) a[(y * w + x) * 4 + 3] = 0;
  return a;
}

test('gridFromRgba skips transparent pixels and is one voxel deep', async () => {
  const { gridFromRgba } = await png();
  const g = gridFromRgba(rgba(2, 2, [[1, 0]]), 2, 2);
  assert.deepStrictEqual([g.w, g.h, g.d], [2, 2, 1]);
  assert.strictEqual([...g.cells].filter(Boolean).length, 3);
  // The image stands upright: its top row is the highest layer.
  assert.strictEqual(g.cells[(1 * g.d + 0) * g.w + 1], 0, 'top-right pixel was transparent');
});

test('images bigger than 16 are halved', async () => {
  const { gridFromRgba } = await png();
  const g = gridFromRgba(rgba(32, 32), 32, 32);
  assert.deepStrictEqual([g.w, g.h, g.d], [16, 16, 1]);
  assert.deepStrictEqual([gridFromRgba(rgba(16, 8), 16, 8).w], [16]);
});

test('checkPngFile refuses other types and big files', async () => {
  const { checkPngFile, MAX_PNG_BYTES } = await png();
  assert.strictEqual(checkPngFile({ type: 'image/png', size: 900 }), null);
  assert.strictEqual(checkPngFile({ type: 'image/jpeg', size: 900 }), 'tipo');
  assert.strictEqual(checkPngFile({ type: 'image/png', size: 20000 }), 'tamanho');
  assert.strictEqual(MAX_PNG_BYTES, 16384);
});

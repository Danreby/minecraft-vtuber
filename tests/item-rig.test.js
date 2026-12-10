// The item rig keeps built geometry in a cache; geometry no longer shown must be freed.
const { test } = require('node:test');
const assert = require('node:assert');

async function rig() {
  const THREE = await import('three');
  const { ItemRig } = await import('../src/items/rig.js');
  const { cleanItems } = await import('../src/settings.js');
  const avatar = {
    groups: { head: new THREE.Group() }, itemMeshes: new Set(),
    currentMaterial: () => new THREE.MeshBasicMaterial(),
    handOffsetY: () => 0, handAnchor: () => new THREE.Group(),
  };
  return { r: new ItemRig(avatar), items: (o) => cleanItems(o) };
}

test('geometry of items taken off is disposed and dropped from the cache', async () => {
  const { r, items } = await rig();
  await r.apply(items({ head: ['cartola'] }));
  const old = r.geoCache.get('v:cartola');
  let disposed = false;
  old.addEventListener('dispose', () => { disposed = true; });
  await r.apply(items({ head: ['bone'] }));
  assert.ok(disposed, 'old geometry still allocated');
  assert.ok(!r.geoCache.has('v:cartola'));
  assert.ok(r.geoCache.has('v:bone'));
});

test('geometry still worn is kept', async () => {
  const { r, items } = await rig();
  await r.apply(items({ head: ['cartola'] }));
  const geo = r.geoCache.get('v:cartola');
  await r.apply(items({ head: ['cartola', 'bone'] }));
  assert.strictEqual(r.geoCache.get('v:cartola'), geo);
});

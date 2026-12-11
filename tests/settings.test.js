const { test } = require('node:test');
const assert = require('node:assert');

test('old saved settings keep their values and gain the new fields', async () => {
  const { mergeImported } = await import('../src/settings.js');
  const s = mergeImported({ tracking: { smoothing: 0.3 } });
  assert.strictEqual(s.tracking.smoothing, 0.3);
  assert.strictEqual(s.tracking.stability, 0.6);
  assert.strictEqual(s.tracking.response, 0.5);
  assert.deepStrictEqual(s.tracking.blinkBase, { L: 0, R: 0 });
  assert.strictEqual(s.arms.stability, 0.7);
  assert.strictEqual(s.arms.response, 0.3);
});

test('an empty settings file loads', async () => {
  const { mergeImported } = await import('../src/settings.js');
  assert.doesNotThrow(() => mergeImported({}));
});

test('settings without items get the item defaults', async () => {
  const { mergeImported } = await import('../src/settings.js');
  const s = mergeImported({ tracking: { smoothing: 0.3 } });
  assert.deepStrictEqual(s.items, { head: [], hand: null, handSide: 'right', adjust: {}, custom: [], handThreshold: 1.3 });
});

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

test('broken item data is cleaned when settings load', async () => {
  const { mergeImported } = await import('../src/settings.js');
  const s = mergeImported({ items: {
    head: ['cartola', 'xyz', 'meu'], hand: 'sumiu', handSide: 'cima',
    adjust: { cartola: { pos: [1, 2, 3], rot: [0, 0, 0], scale: 2 }, xyz: { scale: 2 } },
    custom: [
      { id: 'meu', name: 'Meu', slot: 'topo', png: PNG },
      { id: 'meu', name: 'Repetido', slot: 'topo', png: PNG },
      { id: 'mau', name: 'Mau', slot: 'topo', png: 'javascript:alert(1)' },
      { id: 'sem-encaixe', name: 'X', slot: 'joelho', png: PNG },
    ],
  } });
  assert.deepStrictEqual(s.items.head, ['cartola', 'meu']);
  assert.strictEqual(s.items.hand, null);
  assert.strictEqual(s.items.handSide, 'right');
  assert.deepStrictEqual(Object.keys(s.items.adjust), ['cartola']);
  assert.deepStrictEqual(s.items.custom.map((c) => c.id), ['meu']);
});

test('custom items are capped at 20', async () => {
  const { mergeImported } = await import('../src/settings.js');
  const custom = Array.from({ length: 25 }, (_, i) => ({ id: `c${i}`, name: `C${i}`, slot: 'mao', png: PNG }));
  assert.strictEqual(mergeImported({ items: { custom } }).items.custom.length, 20);
});

test('removeCustom drops the PNG and every reference to it', async () => {
  const { mergeImported, removeCustom } = await import('../src/settings.js');
  const s = mergeImported({ items: { head: ['meu', 'coroa'], hand: 'meu', adjust: { meu: { scale: 2 } },
    custom: [{ id: 'meu', name: 'Meu', slot: 'mao', png: PNG }] } });
  const it = removeCustom(s.items, 'meu');
  assert.deepStrictEqual(it.head, ['coroa']);
  assert.strictEqual(it.hand, null);
  assert.deepStrictEqual(it.adjust, {});
  assert.deepStrictEqual(it.custom, []);
});

test('itemsSignature changes only when the items change', async () => {
  const { mergeImported, itemsSignature } = await import('../src/settings.js');
  const a = mergeImported({ items: { head: ['cartola'] } }).items;
  const b = mergeImported({ items: { head: ['cartola'] } }).items;
  assert.strictEqual(itemsSignature(a), itemsSignature(b));
  b.adjust.cartola = { pos: [0, 1, 0], rot: [0, 0, 0], scale: 1 };
  assert.notStrictEqual(itemsSignature(a), itemsSignature(b));
  const c = { ...a, handThreshold: 1.5 };
  assert.strictEqual(itemsSignature(a), itemsSignature(c), 'sensitivity does not change geometry');
});

test('cleanItems repairs broken fine-tuning values', async () => {
  const { cleanItems } = await import('../src/settings.js');
  const it = cleanItems({ head: ['cartola', 'oculos'], adjust: { cartola: { pos: null, rot: [1], scale: 'x' }, oculos: { pos: [1, 2, 3], rot: [0, 0, 0], scale: 99 } } });
  assert.deepStrictEqual(it.adjust.cartola, { pos: [0, 0, 0], rot: [1, 0, 0], scale: 1 });
  assert.strictEqual(it.adjust.oculos.scale, 5);
});

test('cleanItems keeps each item in its own slot', async () => {
  const { cleanItems } = await import('../src/settings.js');
  const it = cleanItems({ head: ['cartola', 'microfone'], hand: 'cartola' });
  assert.deepStrictEqual(it.head, ['cartola']);   // a hand item is not a hat
  assert.strictEqual(it.hand, null);              // and a hat is not held
  assert.strictEqual(cleanItems({ hand: 'espada' }).hand, 'espada');
});

test('cleanItems keeps the closed-hand threshold inside the slider range', async () => {
  const { cleanItems } = await import('../src/settings.js');
  assert.strictEqual(cleanItems({ handThreshold: 50 }).handThreshold, 2);
  assert.strictEqual(cleanItems({ handThreshold: -1 }).handThreshold, 0.9);
  assert.strictEqual(cleanItems({ handThreshold: 1.5 }).handThreshold, 1.5);
});

test('a broken tracking processor setting falls back to auto', async () => {
  const { mergeImported } = await import('../src/settings.js');
  const s = mergeImported({ perf: { delegate: 'TPU', autoDelegate: 'quantum' } });
  assert.strictEqual(s.perf.delegate, 'auto');
  assert.strictEqual(s.perf.autoDelegate, null);
  assert.strictEqual(mergeImported({ perf: { delegate: 'CPU', autoDelegate: 'GPU' } }).perf.delegate, 'CPU');
});

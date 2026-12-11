// The pieces drawn for floating eyes: the iris cut to the eye's opening, and the upper eyelid.
const { test } = require('node:test');
const assert = require('node:assert');

// The 2×2 right-hand eye of a real skin (face columns 1-2, rows 4-5; iris on column 2).
const eye = { side: 'R', rows: [4, 5], cols: [1, 2], iris: [2], colors: [['#036810'], ['#1ce438']], slide: [-1, 0], lid: ['#ffce96', '#ffce96'] };
const area = (rs) => rs.reduce((s, r) => s + (r.x1 - r.x0) * (r.y1 - r.y0), 0);
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('the iris rectangles sit on its pixels in head space when centred', async () => {
  const { irisRects } = await import('../src/eye-shapes.js');
  const rs = irisRects(eye, 0, 0);
  // Column c spans x c-4 .. c-3; row r spans y 7-r .. 8-r.
  assert.deepStrictEqual(rs.map(({ x0, x1, y0, y1, color }) => [x0, x1, y0, y1, color]), [[-2, -1, 3, 4, '#036810'], [-2, -1, 2, 3, '#1ce438']]);
});

test('moved down half a pixel, the iris is cut at the bottom of the eye, not drawn on the cheek', async () => {
  const { irisRects } = await import('../src/eye-shapes.js');
  const rs = irisRects(eye, 0, 0.5);
  assert.ok(near(area(rs), 1.5), `area ${area(rs)}`);
  assert.ok(Math.min(...rs.map((r) => r.y0)) >= 2 - 1e-9, 'below the eye');
  assert.ok(near(Math.max(...rs.map((r) => r.y1)), 3.5), 'a white gap opens at the top');
});

test('moved sideways past its room, the iris is cut at the side of the eye', async () => {
  const { irisRects } = await import('../src/eye-shapes.js');
  const rs = irisRects(eye, 0.5, 0);   // this iris already touches the eye's right edge
  assert.ok(near(area(rs), 1));
  assert.ok(Math.max(...rs.map((r) => r.x1)) <= -1 + 1e-9);
});

test('the eyelid covers the top of the eye as it closes, with a darker lash edge', async () => {
  const { lidRects } = await import('../src/eye-shapes.js');
  assert.deepStrictEqual(lidRects(eye, 0), []);
  const half = lidRects(eye, 0.5);
  const lid = half.filter((r) => !r.edge), edge = half.filter((r) => r.edge);
  assert.ok(near(area(lid), 2), `lid area ${area(lid)}`);            // half of the 2×2 eye
  assert.ok(lid.every((r) => near(r.y1, 4) && near(r.y0, 3)));        // from the top of the eye down
  assert.strictEqual(lid[0].color, '#ffce96');                         // the skin right above the eye
  assert.ok(edge.length === 2 && edge.every((r) => near(r.y0, 3) && r.y1 > 3 && r.color !== '#ffce96'));
  assert.ok(near(area(lidRects(eye, 1).filter((r) => !r.edge)), 4));  // shut: the whole eye
});

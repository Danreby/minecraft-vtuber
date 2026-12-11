// The pieces drawn for floating eyes, as rectangles in head space (MC pixels; the head's front face
// spans x -4..4, y 0..8). Face column c covers x c-4..c-3 and face row r covers y 7-r..8-r.
// Like the pack's pupil pivots, anything that would leave the eye's opening is cut off, so an iris
// can move half a pixel up or down inside an eye no taller than itself and never spill onto the skin.

const LASH = 0.2;   // thickness of the darker edge along the bottom of the eyelid (pixels)

/** The eye's opening: { x0, x1, y0, y1 }. */
export function eyeBox(eye) {
  return { x0: eye.cols[0] - 4, x1: eye.cols.at(-1) - 3, y0: 7 - eye.rows.at(-1), y1: 8 - eye.rows[0] };
}

const clampTo = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * One rectangle per iris pixel, moved dx pixels right and dy pixels down, cut to the eye's opening.
 * Always the same count (a pixel moved fully out collapses to zero size), so geometry can be reused.
 */
export function irisRects(eye, dx, dy) {
  const box = eyeBox(eye), out = [];
  eye.rows.forEach((r, i) => eye.iris.forEach((c, j) => {
    const x0 = clampTo(c - 4 + dx, box.x0, box.x1), x1 = clampTo(c - 3 + dx, box.x0, box.x1);
    const y0 = clampTo(7 - r - dy, box.y0, box.y1), y1 = clampTo(8 - r - dy, box.y0, box.y1);
    out.push({ x0, x1, y0, y1, color: eye.colors[i][j] });
  }));
  return out;
}

const darker = (hex, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');

/**
 * The upper eyelid closed by `close` (0 open … 1 shut): one rectangle per column from the top of the
 * eye down, coloured like the skin right above the eye, plus a darker lash edge along its bottom.
 */
export function lidRects(eye, close) {
  if (!(close > 0.001)) return [];
  const box = eyeBox(eye), h = box.y1 - box.y0;
  const edgeY = box.y1 - Math.min(1, close) * h;
  const lash = Math.min(LASH, box.y1 - edgeY);
  const out = [];
  eye.cols.forEach((c, j) => out.push({ x0: c - 4, x1: c - 3, y0: edgeY, y1: box.y1, color: eye.lid[j] }));
  eye.cols.forEach((c, j) => out.push({ x0: c - 4, x1: c - 3, y0: edgeY, y1: edgeY + lash, color: darker(eye.lid[j], 0.62), edge: true }));
  return out;
}

// Fits the designed face (facerig.js) to a skin: its eyes, pupils, eyelids, eyebrows and mouth are made
// from the skin's own pixels, in the same places, the way the floating eyes read them (faces.js
// faceFeatures). Turned on, the face looks like the skin at rest and then moves: the pupils glide like
// the floating irises, the eyelids close from the top, the eyebrows rise and fall and the mouth talks.
import { RIG_DEFAULTS, mirrorSide } from './facerig.js';
import { emptyPatch } from './faces.js';

const EYE_EDGE = 0.3;     // how far past its eye's corner a pupil may look (the eye's shape cuts it off), as model.js
const EYE_RANGE_Y = 0.5;  // how far up or down it moves, as model.js

/** A sprite from rows of colours ('#rrggbb' or null). */
const grid = (rows) => ({ w: rows[0].length, h: rows.length, px: rows.flat() });
const darker = (hex, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');

/** One side's parts from an eye found on the skin. */
function sideFrom(e, base) {
  const x0 = e.cols[0], x1 = e.cols.at(-1) + 1, y0 = e.rows[0], y1 = e.rows.at(-1) + 1;
  const x = (x0 + x1) / 2, y = (y0 + y1) / 2, w = x1 - x0, h = y1 - y0;
  const irisX = (e.iris[0] + e.iris.at(-1) + 1) / 2;
  const lidRow = e.lid, lash = lidRow.map((c) => darker(c, 0.62));
  return {
    eye: { show: true, x, y, w, h, sprite: grid(e.white) },
    // Shut: the eyelid over the whole eye, its lashes along the bottom (as the floating eyes' blink).
    closed: { w, h, sprite: grid(Array.from({ length: Math.max(2, h * 2) }, (_, i, n = Math.max(2, h * 2)) => (i === n - 1 ? lash : lidRow))) },
    pupil: {
      show: true, clip: true, dx: irisX - x, dy: 0, w: e.iris.length, h,
      rangeLeft: -e.slide[0] + EYE_EDGE, rangeRight: e.slide[1] + EYE_EDGE, rangeY: EYE_RANGE_Y,
      sprite: grid(e.irisColors),
    },
    brow: e.brow
      ? { ...base.brow, show: true, dx: 0, dy: e.brow.row + 0.5 - y, w, h: 1, sprite: grid([e.brow.colors]) }
      : { ...base.brow, show: false },
  };
}

/**
 * The designed face for these skin features (faces.js faceFeatures), and the Default face patch that
 * hides the skin's own eyes, eyebrows and mouth under it. null when no eye could be read.
 * Keeps old's switches (which parts are on) when given.
 */
export function fitRig(features, old) {
  const base = RIG_DEFAULTS();
  const found = Object.fromEntries(features.eyes.map((e) => [e.side, e]));
  if (!found.R && !found.L) return null;
  const R = found.R ? sideFrom(found.R, base.sides.R) : null;
  const L = found.L ? sideFrom(found.L, base.sides.L) : null;
  const sides = { R: R || mirrorSide(L), L: L || mirrorSide(R) };
  // Eyes that are each other's mirror image are edited as one; others keep their own parts.
  const same = JSON.stringify(mirrorSide(sides.R)) === JSON.stringify(sides.L);
  const separate = Object.fromEntries(Object.keys(base.separate).map((k) => [k, !same]));

  const rig = {
    ...base, useEyes: !!old?.useEyes, useMouth: !!old?.useMouth,
    separate, sides, blink: 'lid', lash: true, browBlink: 0.25, autoFit: true,
  };
  const m = features.mouth;
  if (m) {
    const line = m.colors[Math.floor(m.colors.length / 2)];
    Object.assign(rig.mouth, {
      style: 'shape', x: (m.cols[0] + m.cols.at(-1) + 1) / 2, y: m.row + 0.5, w: m.cols.length,
      // At rest a line as thick as the skin's mouth, so nothing changes until you talk or smile.
      restWidth: 1, lineWidth: 0.3, line, inside: darker(line, 0.55), openMin: 0.7, openMax: 2.2, widen: 0.4, curve: 0.35,
    });
  }

  // Under the designed face: the skin's eyes become eyelid (so a closing lid uncovers lid, not an eye),
  // its eyebrows and mouth become skin.
  const patch = emptyPatch();
  for (const e of features.eyes) {
    e.rows.forEach((r) => e.cols.forEach((c, j) => { patch[r * 8 + c] = e.lid[j]; }));
    if (e.brow) e.cols.forEach((c, j) => { if (e.brow.colors[j]) patch[e.brow.row * 8 + c] = features.tone; });
  }
  if (m) for (const c of m.cols) patch[m.row * 8 + c] = features.tone;
  return { rig, patch };
}

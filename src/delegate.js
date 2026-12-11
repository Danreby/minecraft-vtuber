// Tracking processor ("delegate"): MediaPipe can run on the graphics card (GPU) or the processor (CPU).
// Which is faster depends on the PC: on integrated graphics, busy with the game, the CPU often wins.

/** Within this margin the CPU is chosen, leaving the graphics card to the game and the render. */
const GPU_MUST_WIN_BY = 1.15;

/** costs: { GPU, CPU } in ms per frame (null/undefined = could not be measured). */
export function pickDelegate({ GPU, CPU } = {}) {
  const g = Number.isFinite(GPU) ? GPU : null, c = Number.isFinite(CPU) ? CPU : null;
  if (g === null && c === null) return null;
  if (g === null) return 'CPU';
  if (c === null) return 'GPU';
  return g * GPU_MUST_WIN_BY < c ? 'GPU' : 'CPU';
}

/** Average tracking cost per camera frame: each detector weighted by how often it runs. */
export function frameCost({ faceMs, poseMs, handsMs, bodyOn, handsOn, bodyEvery, handEvery }) {
  return faceMs + (bodyOn ? poseMs / Math.max(1, bodyEvery) : 0) + (handsOn ? handsMs / Math.max(1, handEvery) : 0);
}

/** Average cost per camera frame from raw tracker results (null when there are none). */
export function costOf(rows, { bodyOn, handsOn, bodyEvery, handEvery }) {
  if (!rows.length) return null;
  const mean = (list) => (list.length ? list.reduce((s, v) => s + v, 0) / list.length : 0);
  return frameCost({
    faceMs: mean(rows.map((r) => r.faceMs || 0)),
    poseMs: mean(rows.filter((r) => r.poseRan).map((r) => r.poseMs || 0)),
    handsMs: mean(rows.filter((r) => r.handsRan).map((r) => r.handsMs || 0)),
    bodyOn, handsOn, bodyEvery, handEvery,
  });
}

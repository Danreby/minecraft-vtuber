// Render cap. Returns the new "last drawn" time when this frame should be drawn, or null to skip it.
export function capFrame(now, lastRender, interval) {
  const elapsed = now - lastRender;
  if (elapsed < interval - 0.5) return null;
  // Carrying the remainder keeps an even cadence on 120/144 Hz screens. After a stall it would
  // make the next frames draw back to back, so start the cadence again from now instead.
  return elapsed < interval * 2 ? now - Math.min(elapsed % interval, interval / 2) : now;
}

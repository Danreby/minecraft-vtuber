// Where the arm joints are, from MediaPipe's two answers for the same body.
//
// The image landmarks are precise sideways and up/down but have no usable depth. The world landmarks
// have depth, but their x and y are a model's idea of a body rather than what the camera saw: on poses
// with known angles they are about twice as far off. So: x and y from the image, depth from the world.
//
// Result: metres from the same side's shoulder, MediaPipe's axes (x right in the image, y down, z away
// from the camera). Relative to the shoulder, so swaying on your chair doesn't move the arms.

// Points that hardly move against each other: how big a metre is in the image is measured on them.
const STEADY = [0, 2, 5, 7, 8, 11, 12];   // nose, eyes, ears, shoulders
const MIN_SPREAD = 0.02;                  // image heights: smaller than this can't be measured

/** Metres per image height at the body's distance, or null when the image landmarks don't tell. */
export function metresPerHeight(image, world, aspect) {
  let ix = 0, iy = 0, wx = 0, wy = 0;
  for (const i of STEADY) { ix += image[i].x * aspect; iy += image[i].y; wx += world[i].x; wy += world[i].y; }
  const n = STEADY.length; ix /= n; iy /= n; wx /= n; wy /= n;
  let im = 0, wo = 0;
  for (const i of STEADY) {
    im += (image[i].x * aspect - ix) ** 2 + (image[i].y - iy) ** 2;
    wo += (world[i].x - wx) ** 2 + (world[i].y - wy) ** 2;
  }
  return Math.sqrt(im / n) < MIN_SPREAD || !(wo > 0) ? null : Math.sqrt(wo / im);
}

/** points[i] = landmark i for the arms (11..22), as described above. aspect: image width / height. */
export function armPoints(image, world, aspect) {
  const k = Number.isFinite(aspect) && aspect > 0 ? metresPerHeight(image, world, aspect) : null;
  const points = [];
  for (let i = 11; i <= 22; i++) {
    const s = i % 2 ? 11 : 12;   // odd: the person's left
    points[i] = k === null
      ? { x: world[i].x - world[s].x, y: world[i].y - world[s].y, z: world[i].z - world[s].z }
      : { x: (image[i].x - image[s].x) * aspect * k, y: (image[i].y - image[s].y) * k, z: world[i].z - world[s].z };
  }
  return points;
}

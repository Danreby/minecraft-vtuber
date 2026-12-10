// User items from PNGs: each opaque pixel becomes one voxel, one voxel deep,
// the way Minecraft draws items held in the hand.

export const MAX_PNG_BYTES = 16384;
export const MAX_PNG_SIDE = 32;
export const MAX_CUSTOM = 20;
const HALVE_ABOVE = 16;   // images wider or taller than this are halved, so items stay head-sized

/** null if the file is acceptable, otherwise why not: 'tipo' | 'tamanho'. */
export function checkPngFile({ type, size }) {
  if (type !== 'image/png') return 'tipo';
  if (!(size > 0) || size > MAX_PNG_BYTES) return 'tamanho';
  return null;
}

/**
 * RGBA pixels -> voxel grid (same shape as voxelsFromLayers). Alpha < 128 is empty.
 * The image stands upright: its bottom row is layer y = 0.
 */
export function gridFromRgba(rgba, w, h) {
  const step = Math.max(w, h) > HALVE_ABOVE ? 2 : 1;
  const gw = Math.ceil(w / step), gh = Math.ceil(h / step);
  const cells = new Uint32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const sx = gx * step, sy = (gh - 1 - gy) * step;   // flip: image row 0 is the top
      const i = (sy * w + sx) * 4;
      if (rgba[i + 3] < 128) continue;
      cells[gy * gw + gx] = ((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]) + 1;
    }
  }
  return { w: gw, h: gh, d: 1, cells };
}

/** Browser only: decode a PNG data URL. Throws on images larger than MAX_PNG_SIDE. */
export async function decodePng(dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  const bmp = await createImageBitmap(blob);
  try {
    const { width: w, height: h } = bmp;
    if (w > MAX_PNG_SIDE || h > MAX_PNG_SIDE) throw new Error(`A imagem tem ${w}×${h}; o máximo é ${MAX_PNG_SIDE}×${MAX_PNG_SIDE}`);
    const canvas = new OffscreenCanvas(w, h);
    const g = canvas.getContext('2d');
    g.drawImage(bmp, 0, 0);
    return { rgba: g.getImageData(0, 0, w, h).data, w, h };
  } finally {
    bmp.close();
  }
}

export async function gridFromPng(dataUrl) {
  const { rgba, w, h } = await decodePng(dataUrl);
  return gridFromRgba(rgba, w, h);
}

import type { Pt } from './types';

/** Orders four tapped corners as top-left, top-right, bottom-right, bottom-left. */
export function orderCorners(pts: Pt[]): Pt[] {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const around = [...pts].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let first = 0;
  around.forEach((p, i) => {
    if (p[0] + p[1] < around[first][0] + around[first][1]) first = i;
  });
  return [...around.slice(first), ...around.slice(0, first)];
}

/** Homography taking a w × h rectangle onto the quad `q` (same corner order as orderCorners). */
export function homography(w: number, h: number, q: Pt[]): number[] {
  const src: Pt[] = [[0, 0], [w, 0], [w, h], [0, h]];
  const m: number[][] = [];
  src.forEach(([x, y], i) => {
    const [u, v] = q[i];
    m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    m.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  });
  for (let c = 0; c < 8; c++) {
    let pivot = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r;
    [m[c], m[pivot]] = [m[pivot], m[c]];
    if (Math.abs(m[c][c]) < 1e-9) throw new Error('Those four points do not make a rectangle.');
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const k = m[r][c] / m[c][c];
      for (let j = c; j < 9; j++) m[r][j] -= k * m[c][j];
    }
  }
  return m.map((row, i) => row[8] / row[i]);
}

/**
 * Straightens the slab inside `corners` into a flat image with the slab's true proportions.
 * `lengthIn` runs along the top edge, `widthIn` down the side.
 */
export function straighten(img: HTMLImageElement, corners: Pt[], lengthIn: number, widthIn: number): string {
  const scale = 1400 / Math.max(lengthIn, widthIn); // output pixels per inch
  const outW = Math.round(lengthIn * scale);
  const outH = Math.round(widthIn * scale);
  const src = document.createElement('canvas');
  src.width = img.naturalWidth;
  src.height = img.naturalHeight;
  const sctx = src.getContext('2d', { willReadFrequently: true })!;
  sctx.drawImage(img, 0, 0);
  const from = sctx.getImageData(0, 0, src.width, src.height);
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d')!;
  const to = octx.createImageData(outW, outH);
  const [a, b, c, d, e, f, g, h] = homography(outW, outH, orderCorners(corners));
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const den = g * x + h * y + 1;
      const u = Math.max(0, Math.min(src.width - 1.001, (a * x + b * y + c) / den));
      const v = Math.max(0, Math.min(src.height - 1.001, (d * x + e * y + f) / den));
      const x0 = u | 0;
      const y0 = v | 0;
      const fx = u - x0;
      const fy = v - y0;
      const i = (y0 * src.width + x0) * 4;
      const j = i + src.width * 4;
      const o = (y * outW + x) * 4;
      for (let k = 0; k < 3; k++) {
        to.data[o + k] =
          (from.data[i + k] * (1 - fx) + from.data[i + 4 + k] * fx) * (1 - fy) +
          (from.data[j + k] * (1 - fx) + from.data[j + 4 + k] * fx) * fy;
      }
      to.data[o + 3] = 255;
    }
  }
  octx.putImageData(to, 0, 0);
  return out.toDataURL('image/jpeg', 0.82);
}

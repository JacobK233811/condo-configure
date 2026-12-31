// Kitchen photo preview: paints a piece's own patch of slab onto a counter marked in a photo.
import { fitsHost, cutoutsOn, outlineInHost } from './cutouts';
import { itemDepth, transformPt } from './geometry';
import { cutRows, outline, type CutRow } from './stone';
import type { Doc, Item, KitchenPhoto, PhotoArea, Pt } from './types';
import { homography, orderCorners } from './warp';

/** Stone pieces that have a spot on a slab, so there is something to paint with. */
export const photoPieces = (doc: Doc, plan: NonNullable<Doc['plan']>) => {
  const layout = doc.layouts.find((l) => l.id === doc.activeLayoutId) ?? doc.layouts[0];
  return cutRows(doc.items, layout, plan).filter((r) => r.placement && r.slab);
};

export function loadImg(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function pixels(img: HTMLImageElement) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  return { canvas: c, ctx, data: ctx.getImageData(0, 0, c.width, c.height) };
}

/**
 * Orders tapped corners as back-left, back-right, front-right, front-left. The back edge is the flatter
 * of the two highest sides in the photo, so perspective doesn't pass a side edge off as the back.
 */
export function counterCorners(pts: Pt[]): Pt[] {
  const q = orderCorners(pts);
  const sides = q.map((a, i) => {
    const b = q[(i + 1) % 4];
    return { i, height: a[1] + b[1], slope: Math.abs(b[1] - a[1]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1) };
  });
  const [s, t] = sides.sort((a, b) => a.height - b.height);
  const first = s.slope <= t.slope ? s.i : t.i;
  return [...q.slice(first), ...q.slice(0, first)];
}

/** True when four ordered corners make a shape a flat rectangle could look like. */
export function isConvex(q: Pt[]) {
  const turns = q.map((a, i) => {
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
  });
  return turns.every((t) => t > 1) || turns.every((t) => t < -1);
}

/** Quarter turns that best match the piece's long side to the marked shape's long side. */
export function bestTurn(item: Item, q: Pt[]) {
  const len = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const across = len(q[0], q[1]) + len(q[3], q[2]);
  const down = len(q[0], q[3]) + len(q[1], q[2]);
  return item.width >= itemDepth(item) === across >= down ? 0 : 1;
}

function inside(x: number, y: number, poly: Pt[]) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

/** Box average over a (2r+1) window, using a running-sum table. */
function boxBlur(v: Float32Array, w: number, h: number, r: number) {
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += v[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  return (x: number, y: number) => {
    const x0 = Math.max(0, x - r);
    const x1 = Math.min(w, x + r + 1);
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    return sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0];
  };
}

function paint(
  out: ImageData,
  original: ImageData,
  slab: ImageData,
  row: CutRow,
  items: Item[],
  area: PhotoArea,
  shading: boolean,
  through: boolean,
) {
  const item = row.item;
  const w = item.width;
  const d = itemDepth(item);
  // Turning hands the piece's back-left corner to the next marked corner round.
  const [pw, ph] = area.turn % 2 ? [d, w] : [w, d];
  const q = area.corners;
  const [a, b, c, e, f, g, h, i] = homography(pw, ph, q);
  // Inverse of [a b c; e f g; h i 1], to go from a photo pixel back to the counter.
  const inv = [f - g * i, c * i - b, b * g - c * f, g * h - e, a - c * h, c * e - a * g, e * i - f * h, b * h - a * i, a * f - b * e];
  const shape = outline(item);
  const openings = cutoutsOn(items, item.id)
    .filter((o) => fitsHost(o, item))
    .map(outlineInHost);
  const local = (x: number, y: number): Pt | null => {
    const den = inv[6] * x + inv[7] * y + inv[8];
    let u = (inv[0] * x + inv[1] * y + inv[2]) / den;
    let v = (inv[3] * x + inv[4] * y + inv[5]) / den;
    if (u < 0 || v < 0 || u > pw || v > ph) return null;
    // Undo each quarter turn so (u, v) is measured on the piece itself.
    let [cw, ch] = [pw, ph];
    for (let k = 0; k < area.turn % 4; k++) [u, v, cw, ch] = [v, cw - u, ch, cw];
    const x0 = (area.flip ? w - u : u) - w / 2;
    const y0 = v - d / 2;
    if (!inside(x0, y0, shape) || (through && openings.some((o) => inside(x0, y0, o)))) return null;
    return [x0, y0];
  };

  const W = out.width;
  const H = out.height;
  const bx0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p[0]))));
  const by0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p[1]))));
  const bw = Math.min(W, Math.ceil(Math.max(...q.map((p) => p[0])))) - bx0;
  const bh = Math.min(H, Math.ceil(Math.max(...q.map((p) => p[1])))) - by0;
  if (bw <= 0 || bh <= 0) return;

  const cover = new Float32Array(bw * bh);
  const lum = new Float32Array(bw * bh);
  let total = 0;
  let count = 0;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      let n = 0;
      for (const dx of [0.25, 0.75]) for (const dy of [0.25, 0.75]) if (local(bx0 + x + dx, by0 + y + dy)) n++;
      if (!n) continue;
      const k = y * bw + x;
      const o = ((by0 + y) * W + bx0 + x) * 4;
      cover[k] = n / 4;
      lum[k] = (0.299 * original.data[o] + 0.587 * original.data[o + 1] + 0.114 * original.data[o + 2]) * cover[k];
      total += lum[k];
      count += cover[k];
    }
  }
  if (!count) return;
  // The old counter's soft light and shadow, without its pattern.
  const r = Math.max(4, Math.round(W / 60));
  const lumAt = boxBlur(lum, bw, bh, r);
  const coverAt = boxBlur(cover, bw, bh, r);
  const mean = total / count;
  const rect = row.slab!.rect;
  const sx = slab.width / rect.w;
  const sy = slab.height / rect.h;

  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const k = y * bw + x;
      if (!cover[k]) continue;
      let p: Pt | null = null;
      for (const [dx, dy] of [[0.5, 0.5], [0.25, 0.25], [0.75, 0.75], [0.25, 0.75], [0.75, 0.25]]) {
        p = local(bx0 + x + dx, by0 + y + dy);
        if (p) break;
      }
      if (!p) continue;
      const o = ((by0 + y) * W + bx0 + x) * 4;
      // A cutout that isn't see-through reads as a dark opening, like in 3D.
      if (openings.some((hole) => inside(p[0], p[1], hole))) {
        for (let ch = 0; ch < 3; ch++) out.data[o + ch] = out.data[o + ch] * (1 - cover[k]) + [51, 48, 43][ch] * cover[k];
        continue;
      }
      const [px, py] = transformPt(p, row.placement!);
      const u = Math.max(0, Math.min(slab.width - 1.001, (px - rect.x) * sx));
      const v = Math.max(0, Math.min(slab.height - 1.001, (py - rect.y) * sy));
      const x0 = u | 0;
      const y0 = v | 0;
      const fx = u - x0;
      const fy = v - y0;
      const s = (y0 * slab.width + x0) * 4;
      const t = s + slab.width * 4;
      const light = shading && mean > 1 ? Math.max(0.65, Math.min(1.25, lumAt(x, y) / coverAt(x, y) / mean)) : 1;
      for (let ch = 0; ch < 3; ch++) {
        const stone =
          (slab.data[s + ch] * (1 - fx) + slab.data[s + 4 + ch] * fx) * (1 - fy) +
          (slab.data[t + ch] * (1 - fx) + slab.data[t + 4 + ch] * fx) * fy;
        out.data[o + ch] = out.data[o + ch] * (1 - cover[k]) + Math.min(255, stone * light) * cover[k];
      }
    }
  }
}

/** The photo with every marked counter filled in, as a JPEG data URL. */
export async function renderPhoto(doc: Doc, photo: KitchenPhoto): Promise<string> {
  const base = pixels(await loadImg(photo.image));
  const out = new ImageData(new Uint8ClampedArray(base.data.data), base.data.width, base.data.height);
  const rows = doc.plan ? photoPieces(doc, doc.plan) : [];
  const slabs = new Map<string, ImageData>();
  for (const area of photo.areas) {
    const row = rows.find((r) => r.item.id === area.itemId);
    if (!row) continue;
    let slab = slabs.get(row.slab!.id);
    if (!slab) slabs.set(row.slab!.id, (slab = pixels(await loadImg(row.slab!.image)).data));
    paint(out, base.data, slab, row, doc.items, area, photo.shading !== false, !!photo.through);
  }
  base.ctx.putImageData(out, 0, 0);
  return base.canvas.toDataURL('image/jpeg', 0.9);
}

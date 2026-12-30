import type { FloorPlan, Rect } from './types';

/**
 * Finds the walls and floor in an uploaded drawing, so it can be drawn like a
 * floor plan and pieces can't be pushed through its walls. Runs in the browser.
 */

type Mask = Uint8Array;

/** Sets a pixel when at least `need` of the (2r+1)² box around it is set. */
function boxFilter(src: Mask, w: number, h: number, r: number, need: number): Mask {
  const sum = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += src[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const n = sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0];
      if (n >= need) out[y * w + x] = 1;
    }
  }
  return out;
}

const dilate = (m: Mask, w: number, h: number, r: number) => boxFilter(m, w, h, r, 1);

/** Keeps only strokes thick enough to be a wall (drops text and fine detail). */
function thickStrokes(dark: Mask, w: number, h: number, r: number): Mask {
  const core = boxFilter(dark, w, h, r, (2 * r + 1) ** 2);
  return dilate(core, w, h, r);
}

/** Long straight thin lines: windows, railings, counters. */
function longLines(dark: Mask, w: number, h: number, minLen: number): Mask {
  const out = new Uint8Array(w * h);
  const scan = (outer: number, inner: number, at: (o: number, i: number) => number, beside: number) => {
    for (let o = 1; o < outer - 1; o++) {
      let start = 0;
      for (let i = 0; i <= inner; i++) {
        // Allow a pixel of drift, since scans are rarely perfectly square.
        const on = i < inner && (dark[at(o, i)] || dark[at(o, i) - beside] || dark[at(o, i) + beside]);
        if (on) continue;
        if (i - start >= minLen) for (let k = start; k < i; k++) if (dark[at(o, k)]) out[at(o, k)] = 1;
        start = i + 1;
      }
    }
  };
  scan(h, w, (y, x) => y * w + x, w);
  scan(w, h, (x, y) => y * w + x, 1);
  return out;
}

/** Drops marks that are too small to be part of the building (title text, symbols). */
function dropSmall(m: Mask, w: number, h: number, minSpan: number) {
  const seen = new Uint8Array(w * h);
  const near = dilate(m, w, h, 1);
  for (let s = 0; s < w * h; s++) {
    if (!near[s] || seen[s]) continue;
    const comp = [s];
    seen[s] = 1;
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    for (let n = 0; n < comp.length; n++) {
      const p = comp[n];
      const x = p % w;
      const y = (p - x) / w;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
        if (q >= 0 && q < w * h && near[q] && !seen[q]) {
          seen[q] = 1;
          comp.push(q);
        }
    }
    if (Math.max(x1 - x0, y1 - y0) < minSpan) for (const p of comp) m[p] = 0;
  }
}

/** Everything reachable from the image edge, treating doorways up to 2r wide as closed. */
function outsideOf(walls: Mask, w: number, h: number, r: number): Mask {
  const closed = dilate(walls, w, h, r);
  const out = new Uint8Array(w * h);
  const queue: number[] = [];
  const visit = (p: number) => {
    if (!out[p] && !closed[p]) {
      out[p] = 1;
      queue.push(p);
    }
  };
  for (let x = 0; x < w; x++) {
    visit(x);
    visit((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    visit(y * w);
    visit(y * w + w - 1);
  }
  for (let n = 0; n < queue.length; n++) {
    const p = queue[n];
    const x = p % w;
    if (x > 0) visit(p - 1);
    if (x < w - 1) visit(p + 1);
    if (p >= w) visit(p - w);
    if (p < w * (h - 1)) visit(p + w);
  }
  return dilate(out, w, h, r);
}

/** Covers a mask with rectangles, joining identical runs on consecutive rows. */
function toRects(m: Mask, w: number, h: number, scale: number): Rect[] {
  const out: Rect[] = [];
  let open = new Map<string, Rect>();
  const q = (v: number) => Math.round(v * scale * 100) / 100;
  for (let y = 0; y <= h; y++) {
    const next = new Map<string, Rect>();
    for (let x = 0; y < h && x < w; x++) {
      if (!m[y * w + x]) continue;
      const x0 = x;
      while (x < w && m[y * w + x]) x++;
      const key = `${x0}:${x}`;
      const rc = open.get(key) ?? { x: x0, y, w: x - x0, h: 0 };
      rc.h++;
      next.set(key, rc);
      open.delete(key);
    }
    for (const rc of open.values()) out.push({ x: q(rc.x), y: q(rc.y), w: q(rc.w), h: q(rc.h) });
    open = next;
  }
  return out;
}

/** Works on raw RGBA pixels; `ipp` is inches per pixel. Returns null if no walls are found. */
export function tracePixels(rgba: Uint8ClampedArray, w: number, h: number, ipp: number) {
  const px = (inches: number) => Math.max(1, Math.round(inches / ipp));
  const dark = new Uint8Array(w * h);
  // Window and railing lines are hairlines that scan as grey.
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = rgba[i * 4 + 3] / 255;
    const lum = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    const v = lum * a + 255 * (1 - a);
    dark[i] = v < 120 ? 1 : 0;
    ink[i] = v < 185 ? 1 : 0;
  }
  const walls = thickStrokes(dark, w, h, Math.max(1, Math.floor(px(2.2) / 2)));
  const lines = longLines(ink, w, h, px(30));
  for (let i = 0; i < w * h; i++) walls[i] = (dark[i] && walls[i]) || lines[i] ? 1 : 0;
  dropSmall(walls, w, h, px(24));

  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (walls[y * w + x]) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  if (x1 - x0 < px(60) || y1 - y0 < px(60)) return null;

  // Pad the drawing so a plan that runs to the image edge still has an outside.
  const r = px(21);
  const pad = r + 2;
  const pw = w + 2 * pad;
  const ph = h + 2 * pad;
  const padded = new Uint8Array(pw * ph);
  for (let y = 0; y < h; y++) padded.set(walls.subarray(y * w, (y + 1) * w), (y + pad) * pw + pad);
  const outside = outsideOf(padded, pw, ph, r);
  const floor = new Uint8Array(w * h);
  let area = 0;
  for (let i = 0; i < w * h; i++)
    if (!outside[(Math.floor(i / w) + pad) * pw + (i % w) + pad] || walls[i]) {
      floor[i] = 1;
      area++;
    }
  // A plan whose outline has a wide gap has no clear inside; keep the walls only.
  const enclosed = area > 0.3 * (x1 - x0) * (y1 - y0);

  const box = { x: x0 * ipp - 18, y: y0 * ipp - 18, w: (x1 - x0) * ipp + 36, h: (y1 - y0) * ipp + 60 };
  return { walls: toRects(walls, w, h, ipp), floor: enclosed ? toRects(floor, w, h, ipp) : null, box };
}

/** Returns the plan with walls and floor filled in from its drawing. */
export async function tracePlan(plan: FloorPlan): Promise<FloorPlan> {
  const src = plan.image!;
  const img = new Image();
  img.src = src.href;
  await img.decode();
  const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const found = tracePixels(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, src.width / c.width);
  if (!found) return { ...plan, detected: true };
  return {
    ...plan,
    detected: true,
    walls: found.walls,
    viewBounds: found.box,
    homeBounds: found.box,
    ...(found.floor && {
      bounds: found.floor,
      rooms: found.floor.map((rect) => ({ name: '', rect, floor: 'wood' as const, label: [0, 0] as [number, number] })),
    }),
  };
}

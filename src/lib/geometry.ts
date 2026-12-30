import { cutoutIssues } from './cutouts';
import { rectPoly } from './floorplan';
import { holes, slabIssues, slabUnder } from './stone';
import type { FloorPlan, Item, Layout, Placement, Pt, Rect } from './types';

export const EPS = 0.3;

export function itemDepth(item: Item) {
  return item.shape === 'circle' ? item.width : item.depth;
}

export function legSizes(item: Item) {
  const lw = Math.min(item.legWidth ?? Math.round(item.width / 3), item.width);
  const ld = Math.min(item.legDepth ?? Math.round(item.depth / 3), item.depth);
  return { lw, ld };
}

export function notchValues(item: Item) {
  if (!item.notch || item.shape !== 'rect') return null;
  const x = Math.max(0, Math.min(item.notch.x, item.width));
  const nw = Math.max(0, Math.min(item.notch.width, item.width - x));
  const nd = Math.max(0, Math.min(item.notch.depth, item.depth));
  if (nw <= 0 || nd <= 0) return null;
  return { x, w: nw, d: nd };
}

/** Convex polygons making up the piece, centred on the origin, unrotated. */
export function localPolys(item: Item): Pt[][] {
  const w = item.width;
  const d = itemDepth(item);
  if (item.shape === 'circle') {
    const n = 24;
    const pts: Pt[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push([(Math.cos(a) * w) / 2, (Math.sin(a) * w) / 2]);
    }
    return [pts];
  }
  if (item.shape === 'L') {
    const { lw, ld } = legSizes(item);
    const x0 = -w / 2;
    const y0 = -d / 2;
    if (item.flipX) {
      return [
        rectPoly({ x: w / 2 - lw, y: y0, w: lw, h: d }),
        rectPoly({ x: x0, y: d / 2 - ld, w: w - lw, h: ld }),
      ];
    }
    return [
      rectPoly({ x: x0, y: y0, w: lw, h: d }),
      rectPoly({ x: x0 + lw, y: d / 2 - ld, w: w - lw, h: ld }),
    ];
  }
  const n = notchValues(item);
  if (n) {
    const x0 = -w / 2;
    const y0 = -d / 2;
    const parts: Pt[][] = [];
    if (n.x > 0) parts.push(rectPoly({ x: x0, y: y0, w: n.x, h: d }));
    if (d - n.d > 0) parts.push(rectPoly({ x: x0 + n.x, y: y0 + n.d, w: n.w, h: d - n.d }));
    const rightW = w - (n.x + n.w);
    if (rightW > 0) parts.push(rectPoly({ x: x0 + n.x + n.w, y: y0, w: rightW, h: d }));
    return parts;
  }
  return [rectPoly({ x: -w / 2, y: -d / 2, w, h: d })];
}

/** Outline path of the piece in local coordinates (for rendering). */
export function localPath(item: Item): string {
  const w = item.width;
  const d = itemDepth(item);
  if (item.shape === 'circle') {
    const rr = w / 2;
    return `M ${-rr} 0 A ${rr} ${rr} 0 1 0 ${rr} 0 A ${rr} ${rr} 0 1 0 ${-rr} 0 Z`;
  }
  if (item.shape === 'L') {
    const { lw, ld } = legSizes(item);
    const x0 = -w / 2;
    const y0 = -d / 2;
    if (item.flipX) {
      return `M ${w / 2 - lw} ${y0} H ${w / 2} V ${d / 2} H ${x0} V ${d / 2 - ld} H ${w / 2 - lw} Z`;
    }
    return `M ${x0} ${y0} H ${x0 + lw} V ${d / 2 - ld} H ${w / 2} V ${d / 2} H ${x0} Z`;
  }
  const n = notchValues(item);
  if (n) {
    const x0 = -w / 2;
    const y0 = -d / 2;
    return `M ${x0} ${y0} H ${x0 + n.x} V ${y0 + n.d} H ${x0 + n.x + n.w} V ${y0} H ${w / 2} V ${d / 2} H ${x0} Z`;
  }
  return `M ${-w / 2} ${-d / 2} H ${w / 2} V ${d / 2} H ${-w / 2} Z`;
}

export function transformPt([px, y]: Pt, p: { x: number; y: number; rotation: number; mirror?: boolean }): Pt {
  const x = p.mirror ? -px : px;
  const a = (p.rotation * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [p.x + x * c - y * s, p.y + x * s + y * c];
}

export function worldPolys(item: Item, p: Placement): Pt[][] {
  return localPolys(item).map((poly) => poly.map((pt) => transformPt(pt, p)));
}

export function localClearanceRect(item: Item): Rect | null {
  if (item.clearanceFront <= 0) return null;
  const d = itemDepth(item);
  return { x: -item.width / 2, y: d / 2, w: item.width, h: item.clearanceFront };
}

export function clearancePoly(item: Item, p: Placement): Pt[] | null {
  const rc = localClearanceRect(item);
  return rc ? rectPoly(rc).map((pt) => transformPt(pt, p)) : null;
}

export function polysBounds(polys: Pt[][]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of polys)
    for (const [x, y] of poly) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function project(poly: Pt[], ax: number, ay: number): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const [x, y] of poly) {
    const v = x * ax + y * ay;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return [min, max];
}

/** Separating-axis test for two convex polygons; touching edges don't count. */
export function convexOverlap(a: Pt[], b: Pt[], eps = EPS): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];
      const nx = y1 - y2;
      const ny = x2 - x1;
      const len = Math.hypot(nx, ny);
      if (len === 0) continue;
      const [amin, amax] = project(a, nx / len, ny / len);
      const [bmin, bmax] = project(b, nx / len, ny / len);
      if (amax - bmin <= eps || bmax - amin <= eps) return false;
    }
  }
  return true;
}

export function polysOverlap(a: Pt[][], b: Pt[][], eps = EPS) {
  return a.some((pa) => b.some((pb) => convexOverlap(pa, pb, eps)));
}

type BlockerKind = 'wall' | 'built-in' | 'room';
interface Blocker {
  kind: BlockerKind;
  label: string;
  poly: Pt[];
}

function blockersOf(plan: FloorPlan): Blocker[] {
  return [
    ...(plan.walls ?? []).map((rc) => ({ kind: 'wall' as const, label: 'a wall', poly: rectPoly(rc) })),
    ...(plan.diagonals ?? []).map((poly) => ({ kind: 'wall' as const, label: 'a wall', poly })),
    ...(plan.glass ?? []).map((rc) => ({ kind: 'wall' as const, label: 'a window', poly: rectPoly(rc) })),
    ...(plan.railings ?? []).map((rc) => ({ kind: 'wall' as const, label: 'the railing', poly: rectPoly(rc) })),
    ...(plan.obstacles ?? []).map((o) => ({
      kind: 'built-in' as const,
      label: o.kind === 'counter' ? 'a counter' : o.kind === 'island' ? 'the island' : `the ${o.kind}`,
      poly: rectPoly(o.rect),
    })),
    ...(plan.zones ?? []).map((z) => ({
      kind: 'room' as const,
      label: z.name === 'P' ? 'the pantry' : `the ${z.name.toLowerCase()}`,
      poly: rectPoly(z.rect),
    })),
  ];
}

/** Axis-aligned rects pieces snap flush against. */
function magnetRects(plan: FloorPlan): Rect[] {
  return [
    ...(plan.walls ?? []),
    ...(plan.glass ?? []),
    ...(plan.railings ?? []),
    ...(plan.slabFrames ?? []),
    ...(plan.obstacles ?? []).map((o) => o.rect),
    ...(plan.zones ?? []).map((z) => z.rect),
  ];
}

function inBounds(polys: Pt[][], bounds: Rect[] | undefined) {
  if (!bounds?.length) return true;
  return polys.every((poly) =>
    poly.every(([x, y]) =>
      bounds.some((b) => x >= b.x - EPS && x <= b.x + b.w + EPS && y >= b.y - EPS && y <= b.y + b.h + EPS),
    ),
  );
}

export interface PieceReport {
  /** Hard problems: hits walls/built-ins, overlaps a piece, or leaves the floor. */
  invalid: boolean;
  issues: string[];
  /** Soft problem: the front clearance is blocked. */
  clearanceIssues: string[];
}

export function analyzeLayout(placements: Placement[], items: Map<string, Item>, plan: FloorPlan) {
  const blockers = blockersOf(plan);
  const out = new Map<string, PieceReport>();
  const entries = placements
    .map((p) => ({ p, item: items.get(p.itemId) }))
    // Openings sit inside a piece, so they never collide with anything else on the plan.
    .filter((e): e is { p: Placement; item: Item } => !!e.item && e.item.category !== 'cutout')
    .map((e) => ({ ...e, polys: worldPolys(e.item, e.p), clear: clearancePoly(e.item, e.p) }));

  for (const p of placements) {
    const item = items.get(p.itemId);
    if (item?.category !== 'cutout') continue;
    const { issues, warnings } = cutoutIssues(item, items);
    out.set(p.itemId, { invalid: issues.length > 0, issues, clearanceIssues: warnings });
  }

  for (const e of entries) {
    const issues: string[] = [];
    const clearanceIssues: string[] = [];
    const isRug = e.item.category === 'rug';
    const isStone = e.item.category === 'stone';
    // A cut piece is being arranged: the only problem is two pieces on top of each other.
    if (e.item.cut) {
      const found = entries
        .filter((o) => o !== e && o.item.cut && polysOverlap(e.polys, o.polys))
        .map((o) => `Overlaps ${o.item.name}`);
      out.set(e.p.itemId, { invalid: found.length > 0, issues: found, clearanceIssues });
      continue;
    }
    // With slabs loaded, a stone piece is either on a slab (cutting rules) or installed on the floor.
    if (isStone && plan.slabs?.length && (slabUnder(plan, e.p) || !plan.bounds?.length || !inBounds(e.polys, plan.bounds))) {
      const uncut = entries.filter((o) => !o.item.cut);
      const found = slabIssues(e.item, e.p, [...uncut, ...holes(items, plan)], plan);
      out.set(e.p.itemId, { invalid: found.length > 0, issues: found, clearanceIssues });
      continue;
    }
    if (!inBounds(e.polys, plan.bounds)) issues.push('Sits outside the floor');
    const hit = new Set<string>();
    for (const b of blockers) {
      if ((isRug || isStone) && b.kind === 'built-in') continue;
      if (polysOverlap(e.polys, [b.poly])) hit.add(b.label);
    }
    hit.forEach((l) => issues.push(`Hits ${l}`));
    for (const o of entries) {
      if (o === e || isRug || o.item.category === 'rug') continue;
      if (polysOverlap(e.polys, o.polys)) issues.push(`Overlaps ${o.item.name}`);
    }
    if (e.clear) {
      if (!inBounds([e.clear], plan.bounds)) clearanceIssues.push('Front clearance extends off the floor');
      const cHit = new Set<string>();
      for (const b of blockers) if (polysOverlap([e.clear], [b.poly])) cHit.add(b.label);
      for (const o of entries) {
        if (o === e || o.item.category === 'rug') continue;
        if (polysOverlap([e.clear], o.polys)) cHit.add(o.item.name);
      }
      cHit.forEach((l) => clearanceIssues.push(`Front clearance blocked by ${l}`));
    }
    out.set(e.p.itemId, { invalid: issues.length > 0, issues, clearanceIssues });
  }
  return out;
}

export function normAngle(a: number) {
  return ((Math.round(a * 100) / 100) % 360 + 360) % 360;
}

/**
 * Snap a piece's position: its bounding box corner to the grid, then flush
 * against nearby walls/built-ins/other pieces (only when square to the walls).
 */
export function snapPosition(
  item: Item,
  rotation: number,
  x: number,
  y: number,
  opts: { grid: number | null; others: Rect[]; plan: FloorPlan },
): [number, number] {
  const bounds = polysBounds(worldPolys(item, { itemId: item.id, x: 0, y: 0, rotation }));
  const hw = bounds.w / 2;
  const hh = bounds.h / 2;
  const offX = bounds.x + hw;
  const offY = bounds.y + hh;
  let left = x + offX - hw;
  let top = y + offY - hh;
  if (opts.grid) {
    left = Math.round(left / opts.grid) * opts.grid;
    top = Math.round(top / opts.grid) * opts.grid;
  } else {
    left = Math.round(left * 4) / 4;
    top = Math.round(top * 4) / 4;
  }
  const square = normAngle(rotation) % 90 === 0;
  if (opts.grid && square) {
    const M = 4;
    const rects = [...magnetRects(opts.plan), ...opts.others];
    let bestX = M + 1;
    let dx = 0;
    let bestY = M + 1;
    let dy = 0;
    for (const rc of rects) {
      const vOverlap = Math.min(top + bounds.h, rc.y + rc.h) - Math.max(top, rc.y);
      if (vOverlap > 0) {
        for (const d of [left - (rc.x + rc.w), left + bounds.w - rc.x]) {
          if (Math.abs(d) < bestX) {
            bestX = Math.abs(d);
            dx = d;
          }
        }
      }
      const hOverlap = Math.min(left + bounds.w, rc.x + rc.w) - Math.max(left, rc.x);
      if (hOverlap > 0) {
        for (const d of [top - (rc.y + rc.h), top + bounds.h - rc.y]) {
          if (Math.abs(d) < bestY) {
            bestY = Math.abs(d);
            dy = d;
          }
        }
      }
    }
    if (bestX <= M) left -= dx;
    if (bestY <= M) top -= dy;
  }
  return [left + hw - offX, top + hh - offY];
}

export function placedRects(layout: Layout, items: Map<string, Item>, exceptId?: string): Rect[] {
  return layout.placements
    .filter((p) => p.itemId !== exceptId)
    .map((p) => {
      const it = items.get(p.itemId);
      return it && it.category !== 'rug' && it.category !== 'cutout' ? polysBounds(worldPolys(it, p)) : null;
    })
    .filter((x): x is Rect => !!x);
}

/** Whether a piece at this spot would cross a wall or built-in, or leave the floor. */
function blockedTest(item: Item, rotation: number, plan: FloorPlan) {
  // Stone moves freely between slabs and the floor; problems are flagged, not blocked.
  if (item.category === 'cutout' || (item.category === 'stone' && plan.slabs?.length)) return () => false;
  // Rugs lie under built-ins and stone tops sit on them.
  const rug = item.category === 'rug' || item.category === 'stone';
  const solid = blockersOf(plan)
    .filter((b) => b.kind === 'wall' || (b.kind === 'built-in' && !rug))
    .map((b) => ({ poly: b.poly, box: polysBounds([b.poly]) }));
  return ([x, y]: Pt) => {
    const polys = worldPolys(item, { itemId: item.id, x, y, rotation });
    const a = polysBounds(polys);
    return (
      !inBounds(polys, plan.bounds) ||
      solid.some(
        ({ poly, box }) =>
          box.x < a.x + a.w && box.x + box.w > a.x && box.y < a.y + a.h && box.y + box.h > a.y && polysOverlap(polys, [poly]),
      )
    );
  };
}

export function isBlocked(item: Item, p: Placement, plan: FloorPlan) {
  return blockedTest(item, p.rotation, plan)([p.x, p.y]);
}

/**
 * Where a piece ends up when asked to go to `to`. A free spot is taken as is.
 * Otherwise it travels from `from` until it meets the wall and slides along it.
 * Without a clear starting point it takes the nearest free spot.
 */
export function stopAtWalls(item: Item, rotation: number, from: Pt | null, to: Pt, plan: FloorPlan): Pt {
  const blocked = blockedTest(item, rotation, plan);
  if (!blocked(to)) return to;
  if (from && !blocked(from)) {
    const travel = (a: Pt, b: Pt): Pt => {
      const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]));
      let last = a;
      for (let i = 1; i <= n; i++) {
        const q: Pt = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
        if (blocked(q)) {
          // Close the remaining gap so the piece sits flush.
          let lo = last;
          let hi = q;
          for (let k = 0; k < 4; k++) {
            const mid: Pt = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
            if (blocked(mid)) hi = mid;
            else lo = mid;
          }
          return lo;
        }
        last = q;
      }
      return last;
    };
    let at = travel(from, to);
    at = travel(at, [to[0], at[1]]);
    return travel(at, [at[0], to[1]]);
  }
  for (let r = 1; r <= 60; r += r < 12 ? 1 : 3) {
    const steps = Math.max(8, Math.ceil(r));
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const q: Pt = [to[0] + r * Math.cos(a), to[1] + r * Math.sin(a)];
      if (!blocked(q)) return q;
    }
  }
  return from ?? to;
}

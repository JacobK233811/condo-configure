import { itemDepth, legSizes, notchValues, polysOverlap, transformPt, worldPolys } from './geometry';
import type { FloorPlan, Item, Layout, Placement, Pt, SlabDef } from './types';
import { formatDims } from './units';

/** Inches. `gap` is left between pieces for the saw; `edge` is kept clear around the slab. */
export interface StoneRules {
  gap: number;
  edge: number;
}
export const DEFAULT_RULES: StoneRules = { gap: 0.25, edge: 1 };
export const rulesOf = (plan: FloorPlan): StoneRules => plan.stoneRules ?? DEFAULT_RULES;

export function slabUnder(plan: FloorPlan, p: { x: number; y: number }): SlabDef | undefined {
  return (plan.slabs ?? []).find(
    ({ rect: r }) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h,
  );
}

/** Slabs sit to the left of the floor plan so an uploaded drawing never covers them. */
export function addSlab(plan: FloorPlan, name: string, image: string, length: number, width: number): FloorPlan {
  const slabs = plan.slabs ?? [];
  const y = slabs.length ? Math.max(...slabs.map((s) => s.rect.y + s.rect.h)) + 36 : 0;
  const rect = { x: -(48 + length), y, w: length, h: width };
  const slab: SlabDef = {
    id: `slab-${Date.now().toString(36)}`,
    name,
    dims: formatDims(length, width),
    rect,
    image,
    label: [rect.x + length / 2, y - 12],
  };
  return { ...plan, slabs: [...slabs, slab] };
}

export function pieceArea(item: Item) {
  if (item.shape === 'circle') return (Math.PI * item.width * item.width) / 4;
  const d = itemDepth(item);
  if (item.shape === 'L') {
    const { lw, ld } = legSizes(item);
    return item.width * d - (item.width - lw) * (d - ld);
  }
  const n = notchValues(item);
  return item.width * d - (n ? n.w * n.d : 0);
}

/** The piece's outline in its own coordinates (circles are handled separately). */
export function outline(item: Item): Pt[] {
  const w = item.width / 2;
  const d = itemDepth(item) / 2;
  if (item.shape === 'circle') {
    return Array.from({ length: 48 }, (_, i) => [w * Math.cos((i / 48) * 2 * Math.PI), w * Math.sin((i / 48) * 2 * Math.PI)]);
  }
  if (item.shape === 'L') {
    const { lw, ld } = legSizes(item);
    return item.flipX
      ? [[w - lw, -d], [w, -d], [w, d], [-w, d], [-w, d - ld], [w - lw, d - ld]]
      : [[-w, -d], [-w + lw, -d], [-w + lw, d - ld], [w, d - ld], [w, d], [-w, d]];
  }
  const n = notchValues(item);
  if (n) {
    const x = -w + n.x;
    return [[-w, -d], [x, -d], [x, -d + n.d], [x + n.w, -d + n.d], [x + n.w, -d], [w, -d], [w, d], [-w, d]];
  }
  return [[-w, -d], [w, -d], [w, d], [-w, d]];
}

function segDist([px, py]: Pt, [ax, ay]: Pt, [bx, by]: Pt) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** Shortest distance between two outlines that don't overlap. */
function distance(a: Pt[], b: Pt[]) {
  let best = Infinity;
  for (const [from, to] of [[a, b], [b, a]])
    for (const p of from) for (let i = 0; i < to.length; i++) best = Math.min(best, segDist(p, to[i], to[(i + 1) % to.length]));
  return best;
}

/** Problems with a stone piece lying on a slab. */
export function slabIssues(
  item: Item,
  p: Placement,
  others: { item: Item; p: Placement }[],
  plan: FloorPlan,
): string[] {
  const slab = slabUnder(plan, p);
  if (!slab) return ['Not on a slab'];
  const { gap, edge } = rulesOf(plan);
  const pts = outline(item).map((q) => transformPt(q, p));
  const r = slab.rect;
  const room = Math.min(...pts.map(([x, y]) => Math.min(x - r.x, r.x + r.w - x, y - r.y, r.y + r.h - y)));
  const issues: string[] = [];
  if (room < -0.01) issues.push(`Hangs off ${slab.name}`);
  else if (room < edge - 0.01) issues.push(`Inside the ${edge}" edge margin`);
  for (const o of others) {
    if (o.item.category !== 'stone' || o.item.id === item.id || slabUnder(plan, o.p)?.id !== slab.id) continue;
    if (polysOverlap(worldPolys(item, p), worldPolys(o.item, o.p), 0.01)) issues.push(`Overlaps ${o.item.name}`);
    else if (distance(pts, outline(o.item).map((q) => transformPt(q, o.p))) < gap - 0.01)
      issues.push(`Under ${gap}" saw gap to ${o.item.name}`);
  }
  return issues;
}

/** First clean spot for a piece, scanning each slab in turn. */
export function findSpot(item: Item, layout: Layout, items: Map<string, Item>, plan: FloorPlan): Placement | null {
  const others = layout.placements
    .filter((p) => p.itemId !== item.id)
    .flatMap((p) => {
      const it = items.get(p.itemId);
      return it ? [{ item: it, p }] : [];
    });
  const { edge } = rulesOf(plan);
  for (const { rect } of plan.slabs ?? []) {
    for (const rotation of [0, 90]) {
      const w = rotation ? itemDepth(item) : item.width;
      const h = rotation ? item.width : itemDepth(item);
      for (let y = rect.y + edge + h / 2; y <= rect.y + rect.h - edge - h / 2 + 0.01; y += 0.5) {
        for (let x = rect.x + edge + w / 2; x <= rect.x + rect.w - edge - w / 2 + 0.01; x += 0.5) {
          const p = { itemId: item.id, x, y, rotation };
          if (!slabIssues(item, p, others, plan).length) return p;
        }
      }
    }
  }
  return null;
}

export interface CutRow {
  n: number;
  item: Item;
  placement?: Placement;
  slab?: SlabDef;
}

/** Every stone piece in the inventory, numbered the same way on screen, sheet, CSV and DXF. */
export function cutRows(inventory: Item[], layout: Layout, plan: FloorPlan): CutRow[] {
  return inventory
    .filter((i) => i.category === 'stone')
    .map((item, i) => {
      const placement = layout.placements.find((p) => p.itemId === item.id);
      return { n: i + 1, item, placement, slab: placement && slabUnder(plan, placement) };
    });
}

export function slabYield(rows: CutRow[], slab: SlabDef) {
  const used = rows.filter((r) => r.slab?.id === slab.id).reduce((s, r) => s + pieceArea(r.item), 0);
  const total = slab.rect.w * slab.rect.h;
  return { used: used / 144, total: total / 144, percent: Math.round((used / total) * 100) };
}

export function sizeText(item: Item) {
  if (item.shape === 'circle') return `${item.width}" round`;
  const base = formatDims(item.width, item.depth);
  if (item.shape === 'L') {
    const { lw, ld } = legSizes(item);
    return `${base} L (arms ${lw}" and ${ld}")`;
  }
  const n = notchValues(item);
  return n ? `${base}, ${n.w}" × ${n.d}" notch ${n.x}" from left` : base;
}

export function cutListCsv(rows: CutRow[]) {
  // A leading =, +, - or @ would be read as a formula by a spreadsheet.
  const cell = (v: string | number) => `"${String(v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
  const head = ['No', 'Piece', 'Width (in)', 'Depth (in)', 'Shape details', 'Area (sq ft)', 'Slab', 'Rotation', 'Notes'];
  const body = rows.map((r) => [
    r.n,
    r.item.name,
    r.item.width,
    itemDepth(r.item),
    r.item.shape === 'rect' && !notchValues(r.item) ? '' : sizeText(r.item),
    (pieceArea(r.item) / 144).toFixed(2),
    r.slab?.name ?? 'NOT PLACED',
    r.placement?.rotation ?? '',
    r.item.notes ?? '',
  ]);
  return [head, ...body].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** ASCII DXF (R12) in inches. Slabs are side by side; each piece is one closed polyline. */
export function toDxf(rows: CutRow[], plan: FloorPlan): string {
  const out: (string | number)[] = [0, 'SECTION', 2, 'ENTITIES'];
  const poly = (layer: string, pts: Pt[]) => {
    out.push(0, 'POLYLINE', 8, layer, 66, 1, 70, 1);
    for (const [x, y] of pts) out.push(0, 'VERTEX', 8, layer, 10, x.toFixed(4), 20, y.toFixed(4));
    out.push(0, 'SEQEND', 8, layer);
  };
  let offset = 0;
  for (const slab of plan.slabs ?? []) {
    const r = slab.rect;
    // DXF's y axis points up; the app's points down.
    const flip = ([x, y]: Pt): Pt => [x - r.x + offset, r.y + r.h - y];
    poly('SLAB', ([[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]] as Pt[]).map(flip));
    for (const row of rows) {
      if (row.slab?.id !== slab.id || !row.placement) continue;
      const p = row.placement;
      if (row.item.shape === 'circle') {
        const [x, y] = flip([p.x, p.y]);
        out.push(0, 'CIRCLE', 8, 'PIECES', 10, x.toFixed(4), 20, y.toFixed(4), 40, row.item.width / 2);
      } else poly('PIECES', outline(row.item).map((q) => flip(transformPt(q, p))));
      const [x, y] = flip([p.x, p.y]);
      out.push(0, 'TEXT', 8, 'LABELS', 10, x.toFixed(4), 20, y.toFixed(4), 40, 1.5, 1, String(row.n));
    }
    offset += r.w + 12;
  }
  out.push(0, 'ENDSEC', 0, 'EOF');
  return out.join('\n') + '\n';
}

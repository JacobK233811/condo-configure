import { cutoutsOn, edgeGaps, outlineInHost } from './cutouts';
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

/** Where a cut piece came from, in plan coordinates. */
export function cutPlacement(plan: FloorPlan, item: Item): Placement | undefined {
  const slab = item.cut && plan.slabs?.find((s) => s.id === item.cut!.slabId);
  if (!slab || !item.cut) return undefined;
  return { itemId: item.id, x: slab.rect.x + item.cut.x, y: slab.rect.y + item.cut.y, rotation: item.cut.rotation };
}

/** The holes already cut out of the slabs, which nothing else can use. */
export function holes(items: Map<string, Item>, plan: FloorPlan) {
  return [...items.values()].flatMap((item) => {
    const p = cutPlacement(plan, item);
    return p ? [{ item, p }] : [];
  });
}

/** Problems that stop a piece being cut at all. Margin and saw gap are warnings for a mock cut. */
export const blocksCut = (issues: string[] = []) => issues.some((s) => /^(Hangs off|Overlaps|Not on)/.test(s));

/** A cut piece is still checked against the spot it was cut from. */
export function cutIssues(item: Item, items: Map<string, Item>, plan: FloorPlan) {
  const p = cutPlacement(plan, item);
  return p ? slabIssues(item, p, holes(items, plan), plan) : [];
}

/** First clean spot for a piece, scanning each slab in turn. */
export function findSpot(item: Item, layout: Layout, items: Map<string, Item>, plan: FloorPlan): Placement | null {
  const others = [
    ...layout.placements
      .filter((p) => p.itemId !== item.id)
      .flatMap((p) => {
        const it = items.get(p.itemId);
        return it && !it.cut ? [{ item: it, p }] : [];
      }),
    ...holes(items, plan),
  ];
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

/**
 * A blank area for arranging cut pieces, clear of the floor plan and the slabs,
 * with a starting spot for each piece.
 */
export function layOutBoard(plan: FloorPlan, pieces: Item[]) {
  const left = plan.image ? plan.image.x + plan.image.width + 48 : 0;
  const top = plan.board ? plan.board.y + plan.board.h : 0;
  const wide = Math.max(180, ...pieces.map((i) => i.width + 24));
  let x = 12;
  let y = 24;
  let row = 0;
  const spots = pieces.map((item) => {
    const d = itemDepth(item);
    if (x + item.width > wide - 12) {
      x = 12;
      y += row + 10;
      row = 0;
    }
    const spot = { itemId: item.id, x: (plan.board?.x ?? left) + x + item.width / 2, y: top + y + d / 2, rotation: 0 };
    x += item.width + 10;
    row = Math.max(row, d);
    return spot;
  });
  const board = {
    x: plan.board?.x ?? left,
    y: plan.board?.y ?? 0,
    w: Math.max(plan.board?.w ?? 0, wide),
    h: top - (plan.board?.y ?? 0) + y + row + 60,
  };
  return { board, spots };
}

/** Lines up edges with a neighbouring cut piece, so seams meet cleanly. */
export function alignSeams(box: { x: number; y: number; w: number; h: number }, others: { x: number; y: number; w: number; h: number }[]) {
  let dx = 0;
  let dy = 0;
  const near = 3;
  for (const o of others) {
    const sideBySide = Math.abs(box.x - (o.x + o.w)) < 0.5 || Math.abs(box.x + box.w - o.x) < 0.5;
    const stacked = Math.abs(box.y - (o.y + o.h)) < 0.5 || Math.abs(box.y + box.h - o.y) < 0.5;
    if (sideBySide) for (const d of [o.y - box.y, o.y + o.h - box.y - box.h]) if (!dy && Math.abs(d) <= near) dy = d;
    if (stacked) for (const d of [o.x - box.x, o.x + o.w - box.x - box.w]) if (!dx && Math.abs(d) <= near) dx = d;
  }
  return { dx, dy };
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
      // Once cut, a piece belongs to its spot on the slab wherever it has been moved since.
      const placement = cutPlacement(plan, item) ?? layout.placements.find((p) => p.itemId === item.id);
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

export function cutListCsv(rows: CutRow[], inventory: Item[] = []) {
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
    [
      r.item.notes,
      ...cutoutsOn(inventory, r.item.id).map((c) => `${c.name} ${sizeText(c)}: ${edgeGaps(c, r.item)}`),
    ].filter(Boolean).join('; '),
  ]);
  return [head, ...body].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** ASCII DXF (R12) in inches. Slabs are side by side; each piece is one closed polyline. */
export function toDxf(rows: CutRow[], plan: FloorPlan, inventory: Item[] = []): string {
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
      for (const c of cutoutsOn(inventory, row.item.id)) {
        if (c.shape === 'circle') {
          const [x, y] = flip(transformPt([c.hole!.x, c.hole!.y], p));
          out.push(0, 'CIRCLE', 8, 'CUTOUTS', 10, x.toFixed(4), 20, y.toFixed(4), 40, c.width / 2);
        } else poly('CUTOUTS', outlineInHost(c).map((q) => flip(transformPt(q, p))));
      }
      const [x, y] = flip([p.x, p.y]);
      out.push(0, 'TEXT', 8, 'LABELS', 10, x.toFixed(4), 20, y.toFixed(4), 40, 1.5, 1, String(row.n));
    }
    offset += r.w + 12;
  }
  out.push(0, 'ENDSEC', 0, 'EOF');
  return out.join('\n') + '\n';
}

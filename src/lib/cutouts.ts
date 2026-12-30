// Negative space: sink, cooktop and faucet openings that live inside a stone piece.
import { itemDepth, polysBounds, polysOverlap, transformPt, worldPolys } from './geometry';
import { outline } from './stone';
import type { Doc, Item, Placement, Pt } from './types';

export const isCutout = (item?: Item) => item?.category === 'cutout';

/** Stone to keep around an opening before we warn. Fabricators and sink templates vary. */
export const MIN_RAIL = 2.5;

export const PRESETS = [
  { name: 'Sink cutout', shape: 'rect' as const, width: 30, depth: 16 },
  { name: 'Cooktop cutout', shape: 'rect' as const, width: 28.5, depth: 19.5 },
  { name: 'Faucet hole', shape: 'circle' as const, width: 1.375, depth: 1.375 },
];

export function newCutout(preset: (typeof PRESETS)[number], id: string, taken: string[]): Item {
  let name = preset.name;
  for (let n = 2; taken.includes(name); n++) name = `${preset.name} (${n})`;
  return {
    ...preset, id, name, category: 'cutout', color: '#3a3f47', status: 'considering', estimated: true,
    clearanceFront: 0, createdAt: Date.now(), notes: 'Typical size. Check the maker’s template before cutting.',
  };
}

/** The opening's outline in its host piece's own coordinates. */
export const outlineInHost = (item: Item): Pt[] => (item.hole ? outline(item).map((q) => transformPt(q, item.hole!)) : []);

/** Where an attached opening sits, given where its host piece is. */
function onHost(item: Item, host: Placement): Placement {
  const h = item.hole!;
  const [x, y] = transformPt([h.x, h.y], host);
  return { itemId: item.id, x, y, rotation: (((host.rotation + (host.mirror ? -h.rotation : h.rotation)) % 360) + 360) % 360 };
}

/** Keeps attached openings on their host pieces; they leave the plan when the host does. */
export function placeCutouts(placements: Placement[], items: Map<string, Item>, held?: string): Placement[] {
  const byId = new Map(placements.map((p) => [p.itemId, p]));
  let out = placements;
  for (const item of items.values()) {
    if (!isCutout(item) || !item.hole || item.id === held || !items.has(item.hole.host)) continue;
    const host = byId.get(item.hole.host);
    const now = byId.get(item.id);
    const want = host && onHost(item, host);
    if (!want && !now) continue;
    if (want && now && Math.abs(want.x - now.x) < 1e-6 && Math.abs(want.y - now.y) < 1e-6 && want.rotation === now.rotation) continue;
    out = out.filter((p) => p.itemId !== item.id);
    if (want) out = [...out, want];
  }
  return out;
}

export function syncCutouts(doc: Doc): Doc {
  if (!doc.items.some(isCutout)) return doc;
  const items = new Map(doc.items.map((i) => [i.id, i]));
  let changed = false;
  const layouts = doc.layouts.map((l) => {
    const placements = placeCutouts(l.placements, items);
    if (placements === l.placements) return l;
    changed = true;
    return { ...l, placements };
  });
  // An opening whose host was deleted is free again.
  if (doc.items.some((i) => i.hole && !items.has(i.hole.host))) {
    return { ...doc, layouts, items: doc.items.map((i) => (i.hole && !items.has(i.hole.host) ? { ...i, hole: undefined } : i)) };
  }
  return changed ? { ...doc, layouts } : doc;
}

function inside([x, y]: Pt, poly: Pt[]) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

/** The piece under an opening dropped at `at`, and the opening's position inside it. */
export function holeAt(at: Placement, items: Map<string, Item>, placements: Placement[]): Item['hole'] {
  for (let i = placements.length - 1; i >= 0; i--) {
    const p = placements[i];
    const host = items.get(p.itemId);
    if (host?.category !== 'stone') continue;
    const a = (-p.rotation * Math.PI) / 180;
    const dx = at.x - p.x;
    const dy = at.y - p.y;
    let x = dx * Math.cos(a) - dy * Math.sin(a);
    const y = dx * Math.sin(a) + dy * Math.cos(a);
    if (p.mirror) x = -x;
    if (!inside([x, y], outline(host))) continue;
    const turn = p.mirror ? p.rotation - at.rotation : at.rotation - p.rotation;
    return { host: host.id, x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000, rotation: ((turn % 360) + 360) % 360 };
  }
  return undefined;
}

function segDist([px, py]: Pt, [ax, ay]: Pt, [bx, by]: Pt) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** True when the whole opening is within its host piece. */
export function fitsHost(item: Item, host: Item) {
  const edge = outline(host);
  const pts = outlineInHost(item);
  const box = polysBounds([pts]);
  // No corner outside the piece, and no notch corner of the piece inside the opening.
  return (
    pts.every((q) => inside(q, edge)) &&
    !edge.some(([x, y]) => x > box.x + 0.01 && x < box.x + box.w - 0.01 && y > box.y + 0.01 && y < box.y + box.h - 0.01)
  );
}

/** Narrowest strip of stone left around the opening. */
function rail(item: Item, host: Item) {
  const edge = outline(host);
  const pts = outlineInHost(item);
  let best = Infinity;
  for (const [from, to] of [[pts, edge], [edge, pts]])
    for (const q of from) for (let i = 0; i < to.length; i++) best = Math.min(best, segDist(q, to[i], to[(i + 1) % to.length]));
  return best;
}

export function cutoutIssues(item: Item, items: Map<string, Item>) {
  const issues: string[] = [];
  const warnings: string[] = [];
  const host = item.hole && items.get(item.hole.host);
  if (!host) return { issues: ['Drag it onto a countertop piece'], warnings };
  if (!fitsHost(item, host)) issues.push(`Runs past the edge of ${host.name}`);
  else if (item.shape !== 'circle' && rail(item, host) < MIN_RAIL - 0.01) warnings.push(`Under ${MIN_RAIL}" of stone left on ${host.name}`);
  const mine = worldPolys(item, { itemId: item.id, ...item.hole! });
  for (const o of items.values()) {
    if (o === item || !isCutout(o) || o.hole?.host !== host.id) continue;
    if (polysOverlap(mine, worldPolys(o, { itemId: o.id, ...o.hole }))) issues.push(`Overlaps ${o.name}`);
  }
  return { issues, warnings };
}

/** "12" left, 9.5" right, 4" back, 5.5" front", measured in the host piece's own frame. */
export function edgeGaps(item: Item, host: Item) {
  const box = polysBounds([outlineInHost(item)]);
  const w = host.width / 2;
  const d = itemDepth(host) / 2;
  const f = (v: number) => `${Math.round(v * 4) / 4}"`;
  return `${f(box.x + w)} left, ${f(w - box.x - box.w)} right, ${f(box.y + d)} back, ${f(d - box.y - box.h)} front`;
}

export const cutoutsOn = (items: Item[], hostId: string) => items.filter((i) => isCutout(i) && i.hole?.host === hostId);

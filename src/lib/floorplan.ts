import type { FloorPlan, Pt, Rect } from './types';

export type { Rect };

export const rectPoly = ({ x, y, w, h }: Rect): Pt[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

export const EMPTY_PLAN: FloorPlan = {};

/** Everything the plan draws, or a default 20' × 15' canvas before one is uploaded. */
export function viewBounds(plan: FloorPlan): Rect {
  // Room above each slab for its label.
  const slabs = (plan.slabs ?? []).map(({ rect: r }) => ({ x: r.x, y: r.y - 24, w: r.w, h: r.h + 24 }));
  if (plan.board) slabs.push(plan.board);
  if (plan.viewBounds && !slabs.length) return plan.viewBounds;
  const rects = [...(plan.viewBounds ? [plan.viewBounds] : (plan.bounds ?? [])), ...slabs];
  if (plan.image && !plan.viewBounds) rects.push({ x: plan.image.x, y: plan.image.y, w: plan.image.width, h: plan.image.height });
  if (!rects.length) return { x: 0, y: 0, w: 240, h: 180 };
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.w));
  const bottom = Math.max(...rects.map((r) => r.y + r.h));
  return { x: x - 24, y: y - 24, w: right - x + 48, h: bottom - y + 48 };
}

/** What the Home button frames: the floor plan alone. Undefined when there is none. */
export function homeArea(plan: FloorPlan): Rect | undefined {
  if (plan.homeBounds) return plan.homeBounds;
  if (!plan.image && !plan.bounds?.length) return undefined;
  return viewBounds({ ...plan, slabs: undefined, board: undefined });
}

/** What the Slabs button frames. Worked out from the slabs themselves, which move as they're added and removed. */
export function slabsArea(plan: FloorPlan): Rect | undefined {
  const rects = (plan.slabs ?? []).map((s) => s.rect);
  if (!rects.length) return undefined;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.w));
  const bottom = Math.max(...rects.map((r) => r.y + r.h));
  // Extra room above for the slab labels, and below so the buttons don't cover the stone.
  return { x: x - 12, y: y - 36, w: right - x + 24, h: bottom - y + 72 };
}

export function hasPlan(plan: FloorPlan) {
  return !!(plan.image || plan.walls?.length || plan.rooms?.length);
}

/** A plan made from an uploaded drawing. `inchesPerPixel` comes from the scale the user marks on it. */
export function planFromImage(href: string, pxWidth: number, pxHeight: number, inchesPerPixel: number): FloorPlan {
  const width = pxWidth * inchesPerPixel;
  const height = pxHeight * inchesPerPixel;
  return { image: { href, x: 0, y: 0, width, height }, bounds: [{ x: 0, y: 0, w: width, h: height }] };
}

const LISTS = ['bounds', 'walls', 'diagonals', 'glass', 'railings', 'slabFrames', 'obstacles', 'zones', 'rooms', 'doors', 'bifold', 'slabs', 'decorUnder', 'decor', 'decorOver'] as const;

/** Basic shape check for a plan loaded from a file. Images must be embedded, never remote. */
export function isPlan(x: unknown): x is FloorPlan {
  if (!x || typeof x !== 'object') return false;
  const p = x as FloorPlan;
  const embedded = (s: unknown) => typeof s === 'string' && s.startsWith('data:image/');
  return (
    LISTS.every((k) => p[k] === undefined || Array.isArray(p[k])) &&
    (p.image === undefined || (embedded(p.image.href) && p.image.width > 0 && p.image.height > 0)) &&
    (p.slabs ?? []).every((s) => embedded(s.image))
  );
}

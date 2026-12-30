import { polysBounds, transformPt, worldPolys } from './geometry';
import { mountOf } from './mount';
import { outline } from './stone';
import type { FloorPlan, Item, Layout, Pt, Rect, SlabDef } from './types';

export type Vec = [number, number, number];

/** One flat piece of stone standing in space. x is across the plan, y is height, z is down the plan. */
export interface Panel {
  name: string;
  slab: SlabDef;
  /** Polished face, one point per outline corner. */
  face: Vec[];
  /** The same corners in the piece's own 2D outline, for triangulating. */
  local: Pt[];
  /** Where each corner falls on the slab photo, 0 to 1. */
  uv: Pt[];
  /** From the polished face to the back. */
  back: Vec;
  upright: boolean;
}

export const THICKNESS = 1.25;
const COUNTER_HEIGHT = 36;
/** A panel this close to a counter edge in the 2D arrangement is joined to it. */
const REACH = 4;

interface Hinge {
  /** Unit direction in the plan from the counter edge out into the panel. */
  n: Pt;
  /** A point on the edge. */
  at: Pt;
}

function findHinge(panel: Rect, counters: Rect[]): Hinge | null {
  let best: (Hinge & { gap: number; overlap: number }) | null = null;
  for (const c of counters) {
    const ox = Math.min(panel.x + panel.w, c.x + c.w) - Math.max(panel.x, c.x);
    const oy = Math.min(panel.y + panel.h, c.y + c.h) - Math.max(panel.y, c.y);
    const sides = [
      { n: [0, -1] as Pt, at: [c.x, c.y] as Pt, gap: Math.abs(c.y - (panel.y + panel.h)), overlap: ox },
      { n: [0, 1] as Pt, at: [c.x, c.y + c.h] as Pt, gap: Math.abs(panel.y - (c.y + c.h)), overlap: ox },
      { n: [-1, 0] as Pt, at: [c.x, c.y] as Pt, gap: Math.abs(c.x - (panel.x + panel.w)), overlap: oy },
      { n: [1, 0] as Pt, at: [c.x + c.w, c.y] as Pt, gap: Math.abs(panel.x - (c.x + c.w)), overlap: oy },
    ];
    for (const s of sides) {
      if (s.gap > REACH || s.overlap <= 1) continue;
      if (!best || s.overlap - s.gap * 4 > best.overlap - best.gap * 4) best = s;
    }
  }
  return best;
}

/**
 * Stands the cut pieces up. The 2D arrangement is read like an unfolded drawing: a backsplash
 * folds up, and a waterfall folds down, along the counter edge it touches.
 */
export function buildScene(plan: FloorPlan, items: Map<string, Item>, layout: Layout) {
  const pieces = layout.placements.flatMap((p) => {
    const item = items.get(p.itemId);
    const slab = item?.cut && plan.slabs?.find((s) => s.id === item.cut!.slabId);
    if (!item || !item.cut || !slab) return [];
    const mount = mountOf(item);
    if (mount === 'none') return [];
    return [{ item, p, slab, mount, box: polysBounds(worldPolys(item, p)) }];
  });
  const counters = pieces.filter((q) => q.mount === 'counter').map((q) => q.box);
  const joined = pieces.map((q) => {
    if (q.mount === 'counter') return { ...q, hinge: null };
    // Nothing to join: a backsplash stands on its front edge, a waterfall hangs from its left edge.
    const own: Hinge =
      q.mount === 'backsplash'
        ? { n: [0, -1], at: [q.box.x, q.box.y + q.box.h] }
        : { n: [1, 0], at: [q.box.x, q.box.y] };
    return { ...q, hinge: findHinge(q.box, counters) ?? own };
  });
  const drops = joined.filter((q) => q.mount === 'waterfall').map((q) => Math.abs(q.hinge!.n[0] ? q.box.w : q.box.h));
  const height = drops.length ? Math.max(...drops) : COUNTER_HEIGHT;

  const panels: Panel[] = joined.map(({ item, p, slab, mount, hinge }) => {
    const local = outline(item);
    const world = local.map((q) => transformPt(q, p));
    const cut = item.cut!;
    const uv: Pt[] = local.map((q) => {
      const [sx, sy] = transformPt(q, cut);
      return [sx / slab.rect.w, 1 - sy / slab.rect.h];
    });
    let face: Vec[];
    let back: Vec;
    if (!hinge) {
      face = world.map(([x, z]) => [x, height, z]);
      back = [0, -THICKNESS, 0];
    } else {
      const [nx, nz] = hinge.n;
      const out = world.map(([x, z]) => (x - hinge.at[0]) * nx + (z - hinge.at[1]) * nz);
      const near = Math.min(...out);
      const up = mount === 'backsplash' ? 1 : -1;
      // A waterfall's face sits just outside the counter edge; a backsplash stands on the edge, facing the counter.
      const push = mount === 'waterfall' ? THICKNESS : 0;
      face = world.map(([x, z], i) => [x - nx * out[i] + nx * push, height + up * (out[i] - near), z - nz * out[i] + nz * push]);
      back = mount === 'waterfall' ? [-nx * THICKNESS, 0, -nz * THICKNESS] : [nx * THICKNESS, 0, nz * THICKNESS];
    }
    return { name: item.name, slab, face, local, uv, back, upright: !!hinge };
  });

  const cabinets = pieces.filter((q) => q.mount === 'counter').map((q) => outline(q.item).map((pt) => transformPt(pt, q.p)));
  return { panels, cabinets, height };
}

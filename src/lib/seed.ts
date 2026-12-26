import { SLAB_21, SLAB_22 } from './floorplan';
import type { Doc, Item, Layout, Placement } from './types';

const t = Date.UTC(2026, 10, 11);

const base = { status: 'in-condo' as const, estimated: true, createdAt: t };
const stoneCounter = {
  category: 'stone' as const,
  status: 'considering' as const,
  estimated: false,
  clearanceFront: 0,
  color: '#5d7d8e',
  createdAt: t + 1000,
};
const stoneSplash = {
  ...stoneCounter,
  color: '#c49a76',
};
const stoneRemnant = {
  ...stoneCounter,
  color: '#7e947f',
  estimated: true,
  createdAt: t + 2000,
};

/** Jacob's furniture from the photos. Sizes are estimates until measured. */
export const SEED_ITEMS: Item[] = [
  { ...base, id: 'seed-queen-bed', name: 'Queen bed (cherry)', category: 'bed', shape: 'rect', width: 64, depth: 88, color: '#b5653a', image: 'furniture/queen-bed.jpg', clearanceFront: 24, notes: 'Mission-style cherry frame with slatted headboard. Front = foot of the bed.' },
  { ...base, id: 'seed-dresser', name: 'Cherry dresser', category: 'storage', shape: 'rect', width: 44, depth: 20, height: 32, color: '#b5653a', image: 'furniture/dresser.jpg', clearanceFront: 30, notes: '2 small + 2 large drawers.' },
  { ...base, id: 'seed-nightstand', name: 'Cherry nightstand', category: 'storage', shape: 'rect', width: 24, depth: 18, height: 26, color: '#b5653a', image: 'furniture/nightstand.jpg', clearanceFront: 16, notes: '1 drawer + open shelf.' },
  { ...base, id: 'seed-armoire', name: 'Stepped walnut armoire', category: 'storage', shape: 'rect', width: 48, depth: 21, height: 66, color: '#6b3b25', image: 'furniture/armoire.jpg', clearanceFront: 30, notes: 'Footprint = 4-drawer base; cabinet and 2-drawer box stack on top.' },
  { ...base, id: 'seed-sideboard', name: 'Dark pine sideboard', category: 'storage', shape: 'rect', width: 40, depth: 18, height: 34, color: '#4a2a1a', image: 'furniture/sideboard.jpg', clearanceFront: 24, notes: '2 drawers over 2 doors.' },
  { ...base, id: 'seed-console', name: 'Gold glass console', category: 'table', shape: 'rect', width: 24, depth: 12, height: 24, color: '#c9a54a', image: 'furniture/glass-console.jpg', clearanceFront: 0 },
  { ...base, id: 'seed-teak-table', name: 'Teak side table', category: 'table', shape: 'rect', width: 20, depth: 20, height: 16, color: '#9a9a92', image: 'furniture/teak-side-table.jpg', clearanceFront: 0 },
  { ...base, id: 'seed-floor-lamp', name: 'Plant-stand floor lamp', category: 'lighting', shape: 'circle', width: 14, depth: 14, color: '#3a3f4a', image: 'furniture/floor-lamp.jpg', clearanceFront: 0 },
];

/** Taj Mahal Honed stone pieces matching the proposed schematic, with TOP 3 updated to 90" × 25.5". */
export const STONE_ITEMS: Item[] = [
  { ...stoneCounter, id: 'stone-top-1', name: 'TOP 1', shape: 'rect', width: 25.5, depth: 18.5, notes: 'Countertop piece (blue-gray). Schematic: 25½" × 18½".' },
  { ...stoneCounter, id: 'stone-top-2', name: 'TOP 2', shape: 'L', width: 25.5, depth: 48, legWidth: 12.5, legDepth: 33, flipX: true, notes: 'Countertop L-piece (right of range). Overall 25½" × 48"; notch proportions estimated from schematic — adjust leg sizes if needed.' },
  { ...stoneCounter, id: 'stone-top-3', name: 'TOP 3', shape: 'rect', width: 90, depth: 25.5, notes: 'Updated to 90" × 25½" (was 65" × 25½" in schematic). Sink cutout area.' },
  { ...stoneCounter, id: 'stone-top-4', name: 'TOP 4 · Island', shape: 'rect', width: 37, depth: 65, notes: 'Island countertop. Schematic: 37" × 65".' },
  { ...stoneCounter, id: 'stone-waterfall', name: 'Waterfall', shape: 'rect', width: 37, depth: 38, notes: 'Island waterfall panel. Schematic: 37" × 38".' },
  { ...stoneSplash, id: 'stone-bs1', name: 'BS1', shape: 'rect', width: 25.5, depth: 19, notes: 'Full-height backsplash (sand). Schematic: 25½" × 19".' },
  { ...stoneSplash, id: 'stone-bs2', name: 'BS2', shape: 'rect', width: 84, depth: 19, notch: { x: 30, width: 29, depth: 4 }, notes: 'Full-height backsplash behind range. Schematic: 84" × 19" with top-center notch (notch dimensions estimated from schematic).' },
  { ...stoneSplash, id: 'stone-bs3', name: 'BS3', shape: 'L', width: 78, depth: 24, legWidth: 39, legDepth: 19, flipX: true, notes: 'Full-height backsplash behind sink. Schematic: 78" × 24" / 19" stepped.' },
  { ...stoneSplash, id: 'stone-bs4', name: 'BS4', shape: 'rect', width: 19, depth: 25.5, notes: 'Full-height backsplash sidewall. Schematic: 19" × 25½".' },
  // Remnant pieces measured from the annotated slab photo (sizes estimated — adjust in Inspector as needed).
  { ...stoneRemnant, id: 'rem-loft-kitchen', name: 'Loft ledge (kitchen)', shape: 'rect', width: 53, depth: 12.5, notes: 'Remnant from annotated Slab #21 photo (overlooking kitchen). Size estimated from photo.' },
  { ...stoneRemnant, id: 'rem-loft-foyer', name: 'Loft ledge (foyer)', shape: 'rect', width: 104, depth: 7, notes: 'Remnant from annotated Slab #22 photo (overlooking foyer). Size estimated from photo.' },
  { ...stoneRemnant, id: 'rem-loft-stairs', name: 'Loft ledge (stairs)', shape: 'rect', width: 46, depth: 6.5, notes: 'Remnant from annotated Slab #22 photo (overlooking stairs). Size estimated from photo.' },
  { ...stoneRemnant, id: 'rem-cutting-board', name: 'Cutting board', shape: 'rect', width: 16, depth: 8.5, notes: 'Remnant cutting board (2-piece box in annotated Slab #21 photo). Size estimated from photo.' },
  { ...stoneRemnant, id: 'rem-bs3-notch', name: 'BS3 Notch', shape: 'rect', width: 13.5, depth: 11.5, notes: 'Cutout remnant next to BS4 in annotated Slab #21 photo. Size estimated from photo.' },
  { ...stoneRemnant, id: 'rem-bs2-notch', name: 'BS2 Notch', shape: 'rect', width: 15, depth: 18.5, notes: 'Cutout remnant beside BS2 in annotated Slab #22 photo. Size estimated from photo.' },
  { ...stoneRemnant, id: 'rem-chest', name: 'Chest top', shape: 'rect', width: 11.5, depth: 22, notes: 'Remnant for chest near kitchen under mirror (Slab #22 photo). Size estimated from photo.' },
  { ...stoneRemnant, id: 'rem-night-table', name: 'Night table top', shape: 'rect', width: 16.5, depth: 11, notes: 'Remnant for night table (Slab #22 photo). Size estimated from photo.' },
  { ...stoneRemnant, id: 'rem-plant-1', name: 'Plant shelf 1', shape: 'circle', width: 8, depth: 8, notes: 'Round plant stand shelf (1 of 3, Slab #22 photo). Diameter estimated.' },
  { ...stoneRemnant, id: 'rem-plant-2', name: 'Plant shelf 2', shape: 'circle', width: 8, depth: 8, notes: 'Round plant stand shelf (2 of 3, Slab #22 photo). Diameter estimated.' },
  { ...stoneRemnant, id: 'rem-plant-3', name: 'Plant shelf 3', shape: 'circle', width: 8, depth: 8, notes: 'Round plant stand shelf (3 of 3, Slab #22 photo). Diameter estimated.' },
];

const on21 = (itemId: string, lx: number, ly: number, rotation = 0): Placement => ({
  itemId,
  x: SLAB_21.rect.x + lx,
  y: SLAB_21.rect.y + ly,
  rotation,
});

const on22 = (itemId: string, lx: number, ly: number, rotation = 0): Placement => ({
  itemId,
  x: SLAB_22.rect.x + lx,
  y: SLAB_22.rect.y + ly,
  rotation,
});

export const BASE_CONDO_PLACEMENTS: Placement[] = [
  { itemId: 'seed-queen-bed', x: 50, y: 70, rotation: 270 },
  { itemId: 'seed-nightstand', x: 15, y: 114, rotation: 270 },
  { itemId: 'seed-dresser', x: 124, y: 126, rotation: 90 },
];

/** Display 1: Proposed Stone Layout schematic (adjusted to fit 90" × 25.5" TOP 3 on Slab #21). */
export const SCHEMATIC_STONE_PLACEMENTS: Placement[] = [
  on21('stone-bs3', 69.5, 13.0, 0),
  on21('stone-top-3', 65.5, 38.25, 0),
  on21('stone-bs4', 120.0, 38.25, 0),
  on21('stone-top-1', 10.25, 38.25, 90),
  on21('stone-bs1', 10.5, 64.25, 90),
  on21('stone-top-2', 45.0, 64.25, 90),
  on22('stone-bs2', 43.0, 11.5, 0),
  on22('stone-waterfall', 66.5, 41.0, 0),
  on22('stone-top-4', 105.5, 34.5, 0),
];

/** Display 2: Annotated slab photo layout including all remnant pieces (with single schematic Waterfall and 90" × 25.5" TOP 3). */
export const PHOTO_STONE_PLACEMENTS: Placement[] = [
  on21('rem-bs3-notch', 7.5, 6.75, 0),
  on21('rem-cutting-board', 9.5, 17.75, 0),
  on21('stone-bs4', 29.5, 13.25, 0),
  on21('stone-bs3', 90.0, 13.5, 0),
  on21('rem-loft-kitchen', 6.75, 49.5, 90),
  on21('stone-top-2', 26.25, 53.0, 0),
  on21('stone-top-3', 84.5, 39.25, 0),
  on21('stone-top-1', 56.75, 65.25, 0),
  on22('stone-bs1', 10.0, 22.75, 90),
  on22('stone-top-4', 53.5, 19.5, 90),
  on22('stone-waterfall', 108.5, 20.0, 0),
  on22('stone-bs2', 44.0, 49.5, 0),
  on22('rem-bs2-notch', 95.5, 49.25, 0),
  on22('rem-chest', 114.25, 51.5, 0),
  on22('rem-loft-foyer', 54.0, 64.0, 0),
  on22('rem-loft-stairs', 25.0, 73.25, 0),
  on22('rem-plant-1', 78.0, 73.0, 0),
  on22('rem-plant-2', 88.0, 73.0, 0),
  on22('rem-plant-3', 98.0, 73.0, 0),
  on22('rem-night-table', 117.25, 70.5, 0),
];

export function stonePresetLayouts(condoPlacements: Placement[]): Layout[] {
  const condo = condoPlacements.map((p) => ({ ...p }));
  return [
    {
      id: 'layout-schematic',
      name: 'Schematic',
      placements: [...condo, ...SCHEMATIC_STONE_PLACEMENTS.map((p) => ({ ...p }))],
    },
    {
      id: 'layout-photo-markup',
      name: 'Photo Markup',
      placements: [...condo.map((p) => ({ ...p })), ...PHOTO_STONE_PLACEMENTS.map((p) => ({ ...p }))],
    },
    {
      id: 'layout-slot-3',
      name: 'Slot 3',
      placements: condo.map((p) => ({ ...p })),
    },
    {
      id: 'layout-slot-4',
      name: 'Slot 4',
      placements: condo.map((p) => ({ ...p })),
    },
  ];
}

export function seedDoc(): Doc {
  return {
    version: 1,
    items: [...SEED_ITEMS.map((i) => ({ ...i })), ...STONE_ITEMS.map((i) => ({ ...i }))],
    layouts: stonePresetLayouts(BASE_CONDO_PLACEMENTS),
    activeLayoutId: 'layout-schematic',
  };
}

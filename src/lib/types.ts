export type Pt = [number, number];
export type Shape = 'rect' | 'circle' | 'L';
export type Status = 'in-condo' | 'moving-in' | 'considering';
export type Category =
  | 'bed'
  | 'seating'
  | 'table'
  | 'storage'
  | 'desk'
  | 'lighting'
  | 'rug'
  | 'stone'
  | 'cutout'
  | 'other';

export interface TopNotch {
  /** Offset from the piece's left edge, in inches. */
  x: number;
  width: number;
  depth: number;
}

/** Where a stone piece was cut from: its centre, measured from the slab's top-left corner. */
export interface Cut {
  slabId: string;
  x: number;
  y: number;
  rotation: number;
}

/** How a stone piece sits in the 3D view. */
export type Mount = 'counter' | 'backsplash' | 'waterfall' | 'none';

/** A piece of furniture in the inventory. All lengths are inches. */
export interface Item {
  id: string;
  name: string;
  category: Category;
  shape: Shape;
  width: number;
  depth: number;
  /** L-shape only: thickness of the vertical leg (left side). */
  legWidth?: number;
  /** L-shape only: thickness of the horizontal leg (front side). */
  legDepth?: number;
  /** L-shape only: mirror horizontally (tall leg on right, notch on top-left). */
  flipX?: boolean;
  /** Rect only: rectangular cutout along the top edge. */
  notch?: TopNotch;
  height?: number;
  color: string;
  image?: string;
  status: Status;
  estimated: boolean;
  /** Space needed in front of the piece (drawers, doors, legroom). */
  clearanceFront: number;
  notes?: string;
  createdAt: number;
  /** Set once a stone piece has been mock cut; it then carries that patch of the slab. */
  cut?: Cut;
  /** Stone only; guessed from the name when not set. */
  mount?: Mount;
  /** Cutouts only: the piece this opening is in, and its spot within that piece's own outline. */
  hole?: { host: string; x: number; y: number; rotation: number };
}

/** Where an item sits on a layout. x/y are the item's centre, in inches. */
export interface Placement {
  itemId: string;
  x: number;
  y: number;
  rotation: number;
  /** Left-right mirror, to preview a book-matched pair. */
  mirror?: boolean;
}

export interface Layout {
  id: string;
  name: string;
  placements: Placement[];
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ObstacleKind = 'counter' | 'island' | 'stairs' | 'railing' | 'pantry';

export interface Door {
  hinge: Pt;
  radius: number;
  /** Angle of the closed leaf, degrees (0 = +x, 90 = +y). */
  closed: number;
  /** Angle of the open leaf. */
  open: number;
}

export interface SlabDef {
  id: string;
  name: string;
  dims: string;
  rect: Rect;
  image: string;
  label: Pt;
}

/** A simple extra drawn on the plan (fixtures, captions). */
export interface Decor {
  tag: 'rect' | 'ellipse' | 'circle' | 'line' | 'path' | 'text';
  attrs: Record<string, string | number>;
  text?: string;
}

/**
 * The user's own floor plan. Lengths are inches. An uploaded drawing only needs
 * `image` and `bounds`; the rest describes a hand-traced plan.
 */
export interface FloorPlan {
  image?: { href: string; x: number; y: number; width: number; height: number };
  /** True when walls and rooms are drawn, so the image is only an optional overlay. */
  traced?: boolean;
  /** True once walls have been looked for in an uploaded drawing. */
  detected?: boolean;
  /** Which version of wall detection produced the walls. */
  traceVersion?: number;
  viewBounds?: Rect;
  homeBounds?: Rect;
  slabsBounds?: Rect;
  bounds?: Rect[];
  walls?: Rect[];
  diagonals?: Pt[][];
  glass?: Rect[];
  railings?: Rect[];
  slabFrames?: Rect[];
  obstacles?: { kind: ObstacleKind; rect: Rect; label?: string }[];
  zones?: { name: string; rect: Rect; pattern: 'closet' | 'tile' | 'laundry' }[];
  rooms?: { name: string; dims?: string; rect: Rect; floor: 'wood' | 'carpet'; label: Pt }[];
  doors?: Door[];
  bifold?: [Pt, Pt][];
  barn?: Rect;
  slabs?: SlabDef[];
  /** Open area where cut stone pieces are arranged. */
  board?: Rect;
  /** Saw gap and slab edge margin, in inches. */
  stoneRules?: { gap: number; edge: number };
  decorUnder?: Decor[];
  decor?: Decor[];
  decorOver?: Decor[];
}

/** A counter (or backsplash) marked on a kitchen photo, and the piece that fills it. */
export interface PhotoArea {
  itemId: string;
  /** Photo pixels: back-left, back-right, front-right, front-left. */
  corners: Pt[];
  /** Quarter turns of the stone within those corners. */
  turn: number;
  flip?: boolean;
}

export interface KitchenPhoto {
  id: string;
  name: string;
  image: string;
  width: number;
  height: number;
  areas: PhotoArea[];
  /** Carry the old counter's light and shadow over. On unless false. */
  shading?: boolean;
  /** Show the photo's own sink or cooktop through cutouts instead of a dark opening. */
  through?: boolean;
  /** Left off the approval sheet when false. */
  onSheet?: boolean;
}

export interface Doc {
  version: 1;
  items: Item[];
  layouts: Layout[];
  activeLayoutId: string;
  plan?: FloorPlan;
  /** Absent until someone adds a kitchen photo. */
  photos?: KitchenPhoto[];
}

export const STATUS_LABEL: Record<Status, string> = {
  'in-condo': 'Already here',
  'moving-in': 'Moving in',
  considering: 'Considering',
};

export const CATEGORY_LABEL: Record<Category, string> = {
  bed: 'Bed',
  seating: 'Seating',
  table: 'Table',
  storage: 'Storage',
  desk: 'Desk',
  lighting: 'Lighting',
  rug: 'Rug',
  stone: 'Stone piece',
  cutout: 'Cutout',
  other: 'Other',
};

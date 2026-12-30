import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { createElement, type ReactNode } from 'react';
import { hasPlan, viewBounds, type Rect } from '../lib/floorplan';
import {
  analyzeLayout,
  itemDepth,
  localClearanceRect,
  localPath,
  normAngle,
  polysBounds,
  transformPt,
  worldPolys,
} from '../lib/geometry';
import { isCutout, placeCutouts } from '../lib/cutouts';
import { cutPlacement } from '../lib/stone';
import type { Decor, FloorPlan, Item, Layout, Placement, Pt } from '../lib/types';
import { formatDims, formatLength } from '../lib/units';
import { assetUrl, hasPhoto } from '../lib/files';

export type Tool = 'select' | 'measure';

export interface ViewSettings {
  snap: boolean;
  showClearance: boolean;
  showPhotos: boolean;
  showReference: boolean;
  showGrid: boolean;
  showSlabPhotos: boolean;
}

export interface Measure {
  id: string;
  a: Pt;
  b: Pt;
}

export interface CanvasHandle {
  clientToWorld(cx: number, cy: number): Pt | null;
  svg(): SVGSVGElement | null;
  zoom(factor: number): void;
  fit(bounds?: Rect): void;
  center(): Pt;
}

interface Props {
  plan: FloorPlan;
  items: Map<string, Item>;
  layout: Layout;
  selectedId: string | null;
  onSelect(id: string | null): void;
  snap(itemId: string, rotation: number, x: number, y: number, free: boolean, from?: Pt, throughWalls?: boolean): Pt;
  onMove(itemId: string, x: number, y: number): void;
  onRotate(itemId: string, rotation: number): void;
  tool: Tool;
  settings: ViewSettings;
  ghost: Placement | null;
  measures: Measure[];
  onAddMeasure(a: Pt, b: Pt): void;
  onRemoveMeasure(id: string): void;
  onZoomChange(pct: number): void;
}

type Interaction =
  | { kind: 'pan'; sx: number; sy: number; cx: number; cy: number; moved: boolean }
  | { kind: 'move'; itemId: string; offX: number; offY: number; sx: number; sy: number; moved: boolean }
  | { kind: 'rotate'; itemId: string }
  | { kind: 'measure'; a: Pt };

interface View {
  cx: number;
  cy: number;
  s: number;
}

const MIN_S = 0.6;
const MAX_S = 24;

function luminance(hex: string) {
  const m = hex.replace('#', '');
  const n = parseInt(m.length === 3 ? m.replace(/./g, '$&$&') : m, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function shade(hex: string, k: number) {
  const m = hex.replace('#', '');
  const n = parseInt(m.length === 3 ? m.replace(/./g, '$&$&') : m, 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function wrap(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= maxChars) cur += ' ' + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 3);
}

const rectProps = (rc: Rect) => ({ x: rc.x, y: rc.y, width: rc.w, height: rc.h });

const polar = (p: Pt, r: number, deg: number): Pt => [
  p[0] + r * Math.cos((deg * Math.PI) / 180),
  p[1] + r * Math.sin((deg * Math.PI) / 180),
];

const DECOR_TAGS = new Set(['rect', 'ellipse', 'circle', 'line', 'path', 'text']);
const DECOR_ATTRS = new Set(['x', 'y', 'width', 'height', 'rx', 'ry', 'r', 'cx', 'cy', 'x1', 'y1', 'x2', 'y2', 'd', 'fill', 'stroke', 'strokeWidth', 'strokeDasharray', 'fontSize', 'fontStyle', 'fontWeight', 'textAnchor', 'dominantBaseline', 'transform']);

/** Draws extras from a plan file, ignoring any tag or attribute that isn't plain geometry or text. */
function decor(list: Decor[] | undefined): ReactNode {
  return (list ?? [])
    .filter((d) => DECOR_TAGS.has(d.tag))
    .map((d, i) =>
      createElement(
        d.tag,
        { key: i, pointerEvents: 'none', ...Object.fromEntries(Object.entries(d.attrs ?? {}).filter(([k]) => DECOR_ATTRS.has(k))) },
        d.tag === 'text' ? d.text : undefined,
      ),
    );
}

function StaticPlan({ plan, showGrid, showSlabPhotos }: { plan: FloorPlan; showGrid: boolean; showSlabPhotos: boolean }) {
  const vb = viewBounds(plan);
  const home = plan.homeBounds ?? vb;
  return (
    <g>
      <rect x={vb.x - 400} y={vb.y - 400} width={vb.w + 800} height={vb.h + 800} fill="url(#grass)" />
      {(plan.rooms ?? []).map((rm, i) => (
        <rect key={i} {...rectProps(rm.rect)} fill={rm.floor === 'carpet' ? 'url(#carpet)' : 'url(#wood)'} />
      ))}
      {(plan.zones ?? []).map((z, i) => (
        <rect
          key={i}
          {...rectProps(z.rect)}
          fill={z.pattern === 'tile' ? 'url(#tile)' : z.pattern === 'laundry' ? '#e6e8ea' : 'url(#closet)'}
        />
      ))}
      {plan.image && !plan.traced && (
        <>
          {plan.rooms?.length ? (
            <clipPath id="floor-clip">
              {plan.rooms.map((rm, i) => (
                <rect key={i} {...rectProps(rm.rect)} />
              ))}
            </clipPath>
          ) : null}
          <image
            href={plan.image.href}
            x={plan.image.x}
            y={plan.image.y}
            width={plan.image.width}
            height={plan.image.height}
            preserveAspectRatio="none"
            clipPath={plan.rooms?.length ? 'url(#floor-clip)' : undefined}
            style={plan.rooms?.length ? { mixBlendMode: 'multiply' } : undefined}
          />
        </>
      )}
      {plan.board && (
        <g pointerEvents="none">
          <rect {...rectProps(plan.board)} rx={6} fill="#f7f4ee" stroke="#b9ae97" strokeWidth={0.6} />
          <text x={plan.board.x + 12} y={plan.board.y + 14} fontSize={8} fontWeight={700} fill="#2d2a26">
            Kitchen mock-up
          </text>
        </g>
      )}
      {(plan.slabs ?? []).map((slab) => (
        <g key={slab.id}>
          <rect {...rectProps(slab.rect)} fill="#efeae1" />
          {showSlabPhotos && (
            <image href={slab.image} x={slab.rect.x} y={slab.rect.y} width={slab.rect.w} height={slab.rect.h} preserveAspectRatio="none" />
          )}
          <g textAnchor="middle" fill="#2d2a26" pointerEvents="none">
            <text x={slab.label[0]} y={slab.label[1]} fontSize={8} fontWeight={700} letterSpacing={0.2}>
              {slab.name}
            </text>
            <text x={slab.label[0]} y={slab.label[1] + 9} fontSize={5.5} fill="#5b5449">
              {slab.dims}
            </text>
          </g>
        </g>
      ))}
      <g fill="#2d2a26">
        {(plan.slabFrames ?? []).map((rc, i) => (
          <rect key={i} {...rectProps(rc)} />
        ))}
      </g>
      {showGrid && (
        <g pointerEvents="none">
          {(plan.bounds?.length ? plan.bounds : [vb]).map((b, i) => (
            <rect key={i} {...rectProps(b)} fill="url(#grid)" />
          ))}
        </g>
      )}
      {decor(plan.decorUnder)}
      {(plan.zones ?? []).map((z, i) => (
        <text
          key={i}
          x={z.rect.x + z.rect.w / 2}
          y={z.rect.y + z.rect.h / 2}
          fontSize={z.rect.w < 15 ? 5 : 6}
          fill="#7a7268"
          textAnchor="middle"
          dominantBaseline="middle"
          fontStyle="italic"
        >
          {z.name}
        </text>
      ))}
      {/* built-ins */}
      {(plan.obstacles ?? []).map((o, i) => (
        <rect
          key={i}
          {...rectProps(o.rect)}
          rx={o.kind === 'island' ? 2 : 0}
          fill={o.kind === 'stairs' ? '#e2cfac' : o.kind === 'railing' || o.kind === 'pantry' ? '#a39a8e' : '#dcd7ce'}
          stroke={o.kind === 'railing' || o.kind === 'pantry' ? 'none' : '#8f877b'}
          strokeWidth={0.6}
        />
      ))}
      {decor(plan.decor)}
      {/* walls */}
      <g fill="#2d2a26">
        {(plan.walls ?? []).map((rc, i) => (
          <rect key={i} {...rectProps(rc)} />
        ))}
        {(plan.diagonals ?? []).map((poly, i) => (
          <polygon key={i} points={poly.map((p) => p.join(',')).join(' ')} />
        ))}
      </g>
      {(plan.glass ?? []).map((rc, i) => (
        <g key={i}>
          <rect {...rectProps(rc)} fill="#d6ebf7" stroke="#5f7f94" strokeWidth={0.6} />
          <line x1={rc.x} y1={rc.y + rc.h / 2} x2={rc.x + rc.w} y2={rc.y + rc.h / 2} stroke="#5f7f94" strokeWidth={0.5} />
        </g>
      ))}
      {(plan.railings ?? []).map((rc, i) => (
        <rect key={i} {...rectProps(rc)} fill="#7d7973" />
      ))}
      {/* doors */}
      <g fill="none" stroke="#5e574e">
        {(plan.doors ?? []).map((d, i) => {
          const c = polar(d.hinge, d.radius, d.closed);
          const o = polar(d.hinge, d.radius, d.open);
          const sweep = (d.open - d.closed + 720) % 360 < 180 ? 1 : 0;
          return (
            <g key={i}>
              <path d={`M ${c[0]} ${c[1]} A ${d.radius} ${d.radius} 0 0 ${sweep} ${o[0]} ${o[1]}`} strokeWidth={0.5} strokeDasharray="1.5 1" />
              <line x1={d.hinge[0]} y1={d.hinge[1]} x2={o[0]} y2={o[1]} strokeWidth={1.4} />
            </g>
          );
        })}
        {(plan.bifold ?? []).map(([a, b], i) => (
          <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={1.2} />
        ))}
      </g>
      {plan.barn && <rect {...rectProps(plan.barn)} fill="#8b6a4a" />}
      {decor(plan.decorOver)}
      {/* room labels */}
      {(plan.rooms ?? []).filter((rm) => rm.name).map((rm, i) => (
        <g key={i} textAnchor="middle" fill="#6b6255" pointerEvents="none">
          <text x={rm.label[0]} y={rm.label[1]} fontSize={7.5} fontWeight={600} letterSpacing={0.2}>
            {rm.name}
          </text>
          {rm.dims && (
            <text x={rm.label[0]} y={rm.label[1] + 7.5} fontSize={5.5}>
              {rm.dims}
            </text>
          )}
        </g>
      ))}
      {/* scale bar, left off when there are only slabs to look at */}
      {(!plan.slabs?.length || hasPlan(plan)) && (
        <g transform={`translate(${home.x + 30} ${home.y + home.h - 34})`} fontSize={5} fill="#4b463f" pointerEvents="none">
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} x={i * 12} y={0} width={12} height={3} fill={i % 2 ? '#fff' : '#4b463f'} stroke="#4b463f" strokeWidth={0.4} />
          ))}
          <text x={0} y={10}>0</text>
          <text x={60} y={10} textAnchor="middle">
            5 ft
          </text>
        </g>
      )}
    </g>
  );
}

function Defs() {
  return (
    <defs>
      <pattern id="grass" width={24} height={24} patternUnits="userSpaceOnUse">
        <rect width={24} height={24} fill="#d3e5bd" />
        <path d="M3 5 l1 -2 l1 2 M15 14 l1 -2 l1 2 M8 20 l1 -2 l1 2 M20 3 l1 -2 l1 2" stroke="#b8d39c" strokeWidth={0.6} fill="none" />
      </pattern>
      <pattern id="wood" width={48} height={5} patternUnits="userSpaceOnUse">
        <rect width={48} height={5} fill="#ead4ad" />
        <line x1={0} y1={5} x2={48} y2={5} stroke="#dcc196" strokeWidth={0.5} />
        <line x1={30} y1={0} x2={30} y2={5} stroke="#dcc196" strokeWidth={0.4} />
      </pattern>
      <pattern id="carpet" width={3} height={3} patternUnits="userSpaceOnUse">
        <rect width={3} height={3} fill="#e8e3d8" />
        <circle cx={1.5} cy={1.5} r={0.35} fill="#d8d1c2" />
      </pattern>
      <pattern id="tile" width={12} height={12} patternUnits="userSpaceOnUse">
        <rect width={12} height={12} fill="#f1f3f4" />
        <path d="M0 0 L12 12 M12 0 L0 12" stroke="#d1d7db" strokeWidth={0.5} />
      </pattern>
      <pattern id="closet" width={6} height={6} patternUnits="userSpaceOnUse">
        <rect width={6} height={6} fill="#eeebe5" />
        <path d="M0 6 L6 0" stroke="#ddd6cb" strokeWidth={0.5} />
      </pattern>
      <pattern id="grid" width={12} height={12} patternUnits="userSpaceOnUse">
        <path d="M3 0 V12 M6 0 V12 M9 0 V12 M0 3 H12 M0 6 H12 M0 9 H12" stroke="#000" strokeOpacity={0.06} strokeWidth={0.2} />
        <path d="M0 0 V12 M0 0 H12" stroke="#000" strokeOpacity={0.14} strokeWidth={0.3} />
      </pattern>
      <filter id="drop" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx={0.6} dy={1} stdDeviation={0.8} floodOpacity={0.35} />
      </filter>
      <filter id="lift" x="-30%" y="-30%" width="160%" height="170%">
        <feDropShadow dx={2} dy={6} stdDeviation={2.5} floodOpacity={0.35} />
      </filter>
    </defs>
  );
}

export const PlanCanvas = forwardRef<CanvasHandle, Props>(function PlanCanvas(props, ref) {
  const {
    plan,
    items,
    layout,
    selectedId,
    onSelect,
    snap,
    onMove,
    onRotate,
    tool,
    settings,
    ghost,
    measures,
    onAddMeasure,
    onRemoveMeasure,
    onZoomChange,
  } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const sizeRef = useRef<{ w: number; h: number } | null>(null);
  const [view, setView] = useState<View | null>(null);
  const inter = useRef<Interaction | null>(null);
  const [dragPos, setDragPos] = useState<{ itemId: string; x: number; y: number } | null>(null);
  const [rotPreview, setRotPreview] = useState<{ itemId: string; rotation: number } | null>(null);
  const [draft, setDraft] = useState<{ a: Pt; b: Pt } | null>(null);

  const full = useMemo(() => viewBounds(plan), [plan]);

  const fitView = useCallback((w: number, h: number, bounds: Rect = full): View => {
    const s = Math.max(0.05, Math.min(w / bounds.w, h / bounds.h));
    return { cx: bounds.x + bounds.w / 2, cy: bounds.y + bounds.h / 2, s };
  }, [full]);

  // Refit when a different plan is loaded.
  useEffect(() => {
    const el = sizeRef.current;
    setView(el ? fitView(el.w, el.h) : null);
  }, [full.x, full.y, full.w, full.h]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      const prev = sizeRef.current;
      sizeRef.current = { w, h };
      setSize({ w, h });
      // Picking up a piece opens the side panel. Hold the drawing still so the piece doesn't jump from the pointer.
      const held = inter.current?.kind === 'move';
      setView((v) =>
        !v ? fitView(w, h) : held && prev ? { ...v, cx: v.cx + (w - prev.w) / (2 * v.s), cy: v.cy + (h - prev.h) / (2 * v.s) } : v,
      );
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitView]);

  const v = view ?? fitView(size.w, size.h);
  const vb = { x: v.cx - size.w / (2 * v.s), y: v.cy - size.h / (2 * v.s), w: size.w / v.s, h: size.h / v.s };

  useEffect(() => {
    onZoomChange(Math.round((v.s / fitView(size.w, size.h).s) * 100));
  }, [v.s, size.w, size.h, fitView, onZoomChange]);

  const toWorld = useCallback(
    (cx: number, cy: number): Pt => {
      const r = svgRef.current!.getBoundingClientRect();
      return [vb.x + (cx - r.left) / v.s, vb.y + (cy - r.top) / v.s];
    },
    [vb.x, vb.y, v.s],
  );

  const zoomAt = useCallback(
    (clientX: number | null, clientY: number | null, f: number) => {
      setView((cur) => {
        const c = cur ?? fitView(size.w, size.h);
        const s = Math.min(MAX_S, Math.max(MIN_S, c.s * f));
        if (clientX === null || clientY === null) return { ...c, s };
        const r = svgRef.current!.getBoundingClientRect();
        const px = c.cx + (clientX - r.left - size.w / 2) / c.s;
        const py = c.cy + (clientY - r.top - size.h / 2) / c.s;
        const k = c.s / s;
        return { cx: px - (px - c.cx) * k, cy: py - (py - c.cy) * k, s };
      });
    },
    [fitView, size.w, size.h],
  );

  useImperativeHandle(
    ref,
    () => ({
      clientToWorld(cx, cy) {
        const r = svgRef.current?.getBoundingClientRect();
        if (!r || cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return null;
        return toWorld(cx, cy);
      },
      svg: () => svgRef.current,
      zoom: (f) => zoomAt(null, null, f),
      fit: (bounds) => setView(fitView(size.w, size.h, bounds)),
      center: () => [v.cx, v.cy],
    }),
    [toWorld, zoomAt, fitView, size.w, size.h, v.cx, v.cy],
  );

  useEffect(() => {
    const el = svgRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX) * 0.5 || e.deltaMode !== 0) {
        zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
      } else {
        setView((c) => (c ? { ...c, cx: c.cx + e.deltaX / c.s, cy: c.cy + e.deltaY / c.s } : c));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const placementOf = (id: string) => layout.placements.find((p) => p.itemId === id);

  const effective: Placement[] = useMemo(() => {
    const list = layout.placements.map((p) => {
      let q = p;
      if (dragPos?.itemId === p.itemId) q = { ...q, x: dragPos.x, y: dragPos.y };
      if (rotPreview?.itemId === p.itemId) q = { ...q, rotation: rotPreview.rotation };
      return q;
    });
    if (ghost) {
      const i = list.findIndex((p) => p.itemId === ghost.itemId);
      if (i >= 0) list[i] = ghost;
      else list.push(ghost);
    }
    // Openings ride along while their piece is being dragged or turned.
    return placeCutouts(list, items, dragPos?.itemId ?? rotPreview?.itemId ?? ghost?.itemId);
  }, [layout.placements, dragPos, rotPreview, ghost, items]);

  const report = useMemo(() => analyzeLayout(effective, items, plan), [effective, items, plan]);

  // --- pointer handling ---------------------------------------------------
  // Two fingers zoom and pan the plan, and cancel whatever the first finger started.
  const touches = useRef(new Map<number, Pt>());
  const pinch = useRef<{ dist: number; s: number; at: Pt } | null>(null);
  const twoFingers = (): { dist: number; mid: Pt } => {
    const [a, b] = [...touches.current.values()];
    return { dist: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
  };

  const onTouchStart = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    if (e.isPrimary) touches.current.clear();
    touches.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.current.size < 2) return;
    e.stopPropagation();
    svgRef.current!.setPointerCapture(e.pointerId);
    inter.current = null;
    setDragPos(null);
    setRotPreview(null);
    setDraft(null);
    const { dist, mid } = twoFingers();
    pinch.current = { dist, s: v.s, at: toWorld(mid[0], mid[1]) };
  };

  const onPinchMove = (e: React.PointerEvent): boolean => {
    if (!touches.current.has(e.pointerId)) return false;
    touches.current.set(e.pointerId, [e.clientX, e.clientY]);
    const from = pinch.current;
    if (!from || touches.current.size < 2) return !!from;
    const r = svgRef.current!.getBoundingClientRect();
    const { dist, mid } = twoFingers();
    const s = Math.min(MAX_S, Math.max(MIN_S, (from.s * dist) / from.dist));
    setView({ s, cx: from.at[0] - (mid[0] - r.left - size.w / 2) / s, cy: from.at[1] - (mid[1] - r.top - size.h / 2) / s });
    return true;
  };

  const onTouchEnd = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (!touches.current.size) pinch.current = null;
  };

  const onSvgPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    svgRef.current!.setPointerCapture(e.pointerId);
    if (tool === 'measure') {
      const a = toWorld(e.clientX, e.clientY);
      inter.current = { kind: 'measure', a };
      setDraft({ a, b: a });
      return;
    }
    inter.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, cx: v.cx, cy: v.cy, moved: false };
  };

  const onPiecePointerDown = (e: React.PointerEvent, p: Placement) => {
    if (tool !== 'select') return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    svgRef.current!.setPointerCapture(e.pointerId);
    const w = toWorld(e.clientX, e.clientY);
    onSelect(p.itemId);
    inter.current = { kind: 'move', itemId: p.itemId, offX: w[0] - p.x, offY: w[1] - p.y, sx: e.clientX, sy: e.clientY, moved: false };
  };

  const onRotatePointerDown = (e: React.PointerEvent, p: Placement) => {
    e.stopPropagation();
    svgRef.current!.setPointerCapture(e.pointerId);
    inter.current = { kind: 'rotate', itemId: p.itemId };
    setRotPreview({ itemId: p.itemId, rotation: p.rotation });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (onPinchMove(e)) return;
    const it = inter.current;
    if (!it) return;
    if (it.kind === 'pan') {
      const dx = e.clientX - it.sx;
      const dy = e.clientY - it.sy;
      if (!it.moved && Math.hypot(dx, dy) < 4) return;
      it.moved = true;
      setView((c) => (c ? { ...c, cx: it.cx - dx / c.s, cy: it.cy - dy / c.s } : c));
    } else if (it.kind === 'move') {
      if (!it.moved && Math.hypot(e.clientX - it.sx, e.clientY - it.sy) < 3) return;
      it.moved = true;
      const p = placementOf(it.itemId);
      if (!p) return;
      const w = toWorld(e.clientX, e.clientY);
      const [x, y] = snap(it.itemId, p.rotation, w[0] - it.offX, w[1] - it.offY, e.altKey || !settings.snap, dragPos?.itemId === it.itemId ? [dragPos.x, dragPos.y] : [p.x, p.y], e.altKey);
      setDragPos({ itemId: it.itemId, x, y });
    } else if (it.kind === 'rotate') {
      const p = placementOf(it.itemId);
      if (!p) return;
      const w = toWorld(e.clientX, e.clientY);
      let a = (Math.atan2(w[1] - p.y, w[0] - p.x) * 180) / Math.PI + 90;
      a = e.altKey || !settings.snap ? Math.round(a) : Math.round(a / 15) * 15;
      setRotPreview({ itemId: it.itemId, rotation: normAngle(a) });
    } else if (it.kind === 'measure') {
      let b = toWorld(e.clientX, e.clientY);
      if (e.shiftKey) {
        b = Math.abs(b[0] - it.a[0]) > Math.abs(b[1] - it.a[1]) ? [b[0], it.a[1]] : [it.a[0], b[1]];
      }
      setDraft({ a: it.a, b });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    onTouchEnd(e);
    const it = inter.current;
    inter.current = null;
    if (!it) return;
    if (it.kind === 'pan' && !it.moved) onSelect(null);
    if (it.kind === 'move' && it.moved && dragPos) onMove(dragPos.itemId, dragPos.x, dragPos.y);
    if (it.kind === 'rotate' && rotPreview) onRotate(rotPreview.itemId, rotPreview.rotation);
    if (it.kind === 'measure' && draft && Math.hypot(draft.b[0] - draft.a[0], draft.b[1] - draft.a[1]) >= 1)
      onAddMeasure(draft.a, draft.b);
    setDragPos(null);
    setRotPreview(null);
    setDraft(null);
  };

  // --- render ---------------------------------------------------------------
  const ordered = [...effective].sort((a, b) => {
    const rank = (p: Placement) => {
      const it = items.get(p.itemId);
      if (p.itemId === dragPos?.itemId || p.itemId === ghost?.itemId) return 3;
      if (p.itemId === selectedId) return 2;
      return it?.category === 'rug' ? 0 : it?.category === 'cutout' ? 2.5 : 1;
    };
    return rank(a) - rank(b);
  });

  const renderPiece = (p: Placement) => {
    const item = items.get(p.itemId);
    if (!item) return null;
    const rep = report.get(p.itemId);
    const invalid = !!rep?.invalid;
    const lifted = p.itemId === dragPos?.itemId || p.itemId === ghost?.itemId || p.itemId === rotPreview?.itemId;
    const selected = p.itemId === selectedId;
    const d = itemDepth(item);
    const polys = worldPolys(item, p);
    const bounds = polysBounds(polys);
    const isRug = item.category === 'rug';
    const isStone = item.category === 'stone';
    const from = item.cut && plan.slabs?.find((s) => s.id === item.cut!.slabId);
    const clear = localClearanceRect(item);
    const dark = luminance(item.color) < 0.55;
    const fs = Math.max(3, Math.min(7, Math.min(bounds.h * 0.3, bounds.w * 0.22)));
    const lines = wrap(item.name, Math.max(4, Math.floor(bounds.w / (fs * 0.56))));
    const showDims = selected || lifted;
    const textLines = showDims ? [...lines, formatDims(item.width, d)] : lines;
    const badge = transformPt([item.width / 2 - 4, -d / 2 + 4], p);
    const handle = transformPt([0, -d / 2 - 12], p);
    const top = transformPt([0, -d / 2], p);
    return (
      <g key={p.itemId}>
        {lifted && !from && (
          <g pointerEvents="none">
            {polys.map((poly, i) => (
              <polygon
                key={i}
                points={poly.map((q) => q.join(',')).join(' ')}
                fill={invalid ? '#e5484d' : '#30a46c'}
                fillOpacity={0.35}
                stroke={invalid ? '#e5484d' : '#30a46c'}
                strokeWidth={1}
              />
            ))}
          </g>
        )}
        <g transform={`translate(${p.x} ${p.y}) rotate(${p.rotation})`}>
          {settings.showClearance && clear && (
            <rect
              {...rectProps(clear)}
              fill={rep?.clearanceIssues.length ? '#f5a524' : '#3e8ed0'}
              fillOpacity={rep?.clearanceIssues.length ? 0.28 : 0.12}
              stroke={rep?.clearanceIssues.length ? '#d9850b' : '#3e8ed0'}
              strokeWidth={0.5}
              strokeDasharray="2 1.5"
              pointerEvents="none"
            />
          )}
          <g transform={p.mirror ? 'scale(-1 1)' : undefined}>
          <g
            onPointerDown={(e) => onPiecePointerDown(e, p)}
            style={{ cursor: tool === 'select' ? (lifted ? 'grabbing' : 'grab') : undefined }}
            filter={from || isRug || (isStone && !lifted) ? undefined : lifted ? 'url(#lift)' : 'url(#drop)'}
            transform={lifted && !rotPreview && !from ? 'translate(0 -2.5) scale(1.03)' : undefined}
          >
            <path
              d={localPath(item)}
              fill={isCutout(item) ? '#e9e4da' : item.color}
              strokeDasharray={isCutout(item) ? '2 1.2' : undefined}
              fillOpacity={isStone ? (lifted || selected ? 0.42 : 0.3) : isRug ? 0.55 : 1}
              stroke={invalid ? '#e5484d' : shade(item.color, isStone ? 0.55 : 0.65)}
              strokeWidth={invalid ? 1.6 : isStone ? 1.05 : 0.7}
            />
            {from && item.cut && (
              <>
                <clipPath id={`cut-${p.itemId}`}>
                  <path d={localPath(item)} />
                </clipPath>
                <g clipPath={`url(#cut-${p.itemId})`}>
                  <image
                    href={from.image}
                    width={from.rect.w}
                    height={from.rect.h}
                    preserveAspectRatio="none"
                    transform={`rotate(${-item.cut.rotation}) translate(${-item.cut.x} ${-item.cut.y})`}
                  />
                </g>
                <path d={localPath(item)} fill="none" stroke={invalid ? '#e5484d' : '#2b2620'} strokeWidth={invalid ? 1.6 : 0.35} />
              </>
            )}
            {settings.showPhotos && hasPhoto(item) && (
              <>
                <clipPath id={`clip-${p.itemId}`}>
                  <path d={localPath(item)} />
                </clipPath>
                <g clipPath={`url(#clip-${p.itemId})`}>
                  <image
                    href={assetUrl(item.image!)}
                    x={-Math.max(item.width, d) / 2}
                    y={-Math.max(item.width, d) / 2}
                    width={Math.max(item.width, d)}
                    height={Math.max(item.width, d)}
                    preserveAspectRatio="xMidYMid slice"
                    opacity={0.92}
                    transform={`rotate(${-p.rotation})`}
                  />
                </g>
              </>
            )}
            {item.shape !== 'circle' && !isRug && !isStone && (
              <line
                x1={-item.width / 2 + 1.5}
                y1={d / 2 - 1.5}
                x2={item.width / 2 - 1.5}
                y2={d / 2 - 1.5}
                stroke={dark ? '#fff' : '#000'}
                strokeOpacity={0.35}
                strokeWidth={1}
              />
            )}
            {invalid && <path d={localPath(item)} fill="#e5484d" fillOpacity={from ? 0.2 : 0.3} />}
            {selected && !lifted && (
              <path d={localPath(item)} fill="none" stroke="#2f80ed" strokeWidth={1.4} data-export-ignore />
            )}
          </g>
          </g>
        </g>
        {(!from || selected || lifted) && (
        <text
          x={p.x}
          y={p.y - ((textLines.length - 1) * fs * 1.15) / 2}
          fontSize={fs}
          textAnchor="middle"
          dominantBaseline="middle"
          fill={isCutout(item) ? '#2a2520' : isStone || (settings.showPhotos && hasPhoto(item)) || dark ? '#fff' : '#2a2520'}
          stroke={isCutout(item) ? 'rgba(255,255,255,.6)' : isStone || (settings.showPhotos && hasPhoto(item)) ? 'rgba(0,0,0,.72)' : dark ? 'rgba(0,0,0,.35)' : 'rgba(255,255,255,.6)'}
          strokeWidth={fs * (isStone ? 0.24 : 0.18)}
          paintOrder="stroke"
          fontWeight={600}
          pointerEvents="none"
        >
          {textLines.map((l, i) => (
            <tspan key={i} x={p.x} dy={i === 0 ? 0 : fs * 1.15} fontWeight={i === lines.length ? 400 : 600} fontSize={i === lines.length ? fs * 0.85 : fs}>
              {l}
            </tspan>
          ))}
        </text>
        )}
        {hasPhoto(item) && !settings.showPhotos && bounds.w > 14 && (
          <g transform={`translate(${badge[0]} ${badge[1]})`} pointerEvents="none" data-export-ignore>
            <circle r={3} fill="#fff" stroke="#6b6255" strokeWidth={0.4} />
            <rect x={-1.6} y={-1.1} width={3.2} height={2.3} rx={0.4} fill="none" stroke="#6b6255" strokeWidth={0.4} />
            <circle r={0.6} fill="#6b6255" />
          </g>
        )}
        {selected && tool === 'select' && !dragPos && (
          <g data-export-ignore>
            <line x1={top[0]} y1={top[1]} x2={handle[0]} y2={handle[1]} stroke="#2f80ed" strokeWidth={0.6} />
            <circle
              cx={handle[0]}
              cy={handle[1]}
              r={3.4}
              fill="#fff"
              stroke="#2f80ed"
              strokeWidth={1}
              style={{ cursor: 'alias' }}
              onPointerDown={(e) => onRotatePointerDown(e, p)}
            >
              <title>Drag to rotate (15° steps, hold Alt for free)</title>
            </circle>
            <circle cx={handle[0]} cy={handle[1]} r={Math.max(3.4, 20 / v.s)} fill="transparent" onPointerDown={(e) => onRotatePointerDown(e, p)} />
            {rotPreview && (
              <text x={handle[0]} y={handle[1] - 6} fontSize={5} textAnchor="middle" fill="#2f80ed" fontWeight={600}>
                {Math.round(rotPreview.rotation)}°
              </text>
            )}
          </g>
        )}
      </g>
    );
  };

  const renderMeasure = (m: { a: Pt; b: Pt }, id?: string) => {
    const len = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]);
    const mx = (m.a[0] + m.b[0]) / 2;
    const my = (m.a[1] + m.b[1]) / 2;
    const label = formatLength(len);
    const ang = Math.atan2(m.b[1] - m.a[1], m.b[0] - m.a[0]);
    const nx = -Math.sin(ang) * 2.5;
    const ny = Math.cos(ang) * 2.5;
    return (
      <g key={id ?? 'draft'}>
        <line x1={m.a[0]} y1={m.a[1]} x2={m.b[0]} y2={m.b[1]} stroke="#d6336c" strokeWidth={0.8} />
        {[m.a, m.b].map((q, i) => (
          <line key={i} x1={q[0] - nx} y1={q[1] - ny} x2={q[0] + nx} y2={q[1] + ny} stroke="#d6336c" strokeWidth={0.8} />
        ))}
        <g
          transform={`translate(${mx} ${my})`}
          style={{ cursor: id ? 'pointer' : undefined }}
          onPointerDown={(e) => {
            if (!id) return;
            e.stopPropagation();
            onRemoveMeasure(id);
          }}
        >
          {id && <title>Click to remove</title>}
          <rect x={-label.length * 1.55 - 2} y={-4} width={label.length * 3.1 + 4} height={8} rx={2} fill="#d6336c" />
          <text fontSize={5.2} fill="#fff" textAnchor="middle" dominantBaseline="central" fontWeight={600}>
            {label}
          </text>
        </g>
      </g>
    );
  };

  return (
    <div ref={wrapRef} className={`plan-wrap tool-${tool}`}>
      <svg
        ref={svgRef}
        width={size.w}
        height={size.h}
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        data-export-viewbox={`${full.x} ${full.y} ${full.w} ${full.h}`}
        fontFamily="system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
        onPointerDownCapture={onTouchStart}
        onPointerDown={onSvgPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <Defs />
        <StaticPlan plan={plan} showGrid={settings.showGrid} showSlabPhotos={settings.showSlabPhotos} />
        {settings.showReference && plan.traced && hasPlan(plan) && plan.image && (
          <image
            {...plan.image}
            opacity={0.5}
            style={{ mixBlendMode: 'multiply' }}
            pointerEvents="none"
            data-export-ignore
          />
        )}
        {[...items.values()].map((item, n) => {
          const at = cutPlacement(plan, item);
          if (!at) return null;
          return (
            <g key={`hole-${n}`} transform={`translate(${at.x} ${at.y}) rotate(${at.rotation})`} pointerEvents="none">
              <path d={localPath(item)} fill="#1c2633" fillOpacity={0.6} stroke="#fff" strokeWidth={0.5} strokeDasharray="2 1.5" />
            </g>
          );
        })}
        {ordered.map(renderPiece)}
        {measures.map((m) => renderMeasure(m, m.id))}
        {draft && renderMeasure(draft)}
      </svg>
    </div>
  );
});

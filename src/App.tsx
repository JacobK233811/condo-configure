import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './App.css';
import { Inspector } from './components/Inspector';
import { ItemEditor } from './components/ItemEditor';
import { StorageDialog } from './components/StorageDialog';
import { PlanDialog } from './components/PlanDialog';
import { SlabDialog } from './components/SlabDialog';
import { StonePanel } from './components/StonePanel';
import { ApprovalSheet } from './components/ApprovalSheet';
import { PRESETS, cutoutsOn, edgeGaps, holeAt, isCutout, newCutout, fitsHost } from './lib/cutouts';
import { addSlab, alignSeams, blocksCut, cutPlacement, findSpot, layOutBoard, slabUnder } from './lib/stone';
import { PlanCanvas, type CanvasHandle, type Measure, type Tool, type ViewSettings } from './components/PlanCanvas';
import { Thumb } from './components/Thumb';
import { TopBar } from './components/TopBar';
import { Tray } from './components/Tray';
import { download, exportSvgPng, hasPhoto } from './lib/files';
import { EMPTY_PLAN, hasPlan, homeArea, slabsArea } from './lib/floorplan';
import { analyzeLayout, isBlocked, normAngle, placedRects, polysBounds, snapPosition, stopAtWalls, worldPolys, itemDepth } from './lib/geometry';
import { needsTrace, tracePlan } from './lib/trace';
import { emptyDoc, isDoc, uid, useDocStore } from './lib/store';
import type { Doc, FloorPlan, Item, Layout, Placement, Pt } from './lib/types';
import { ago, useSync, type Sync } from './lib/useSync';

// Loaded only when someone opens 3D, so the 2D app stays small.
const Preview3D = lazy(() => import('./components/Preview3D'));

const VIEW_KEY = 'condo-configure:view';
const DEFAULT_VIEW: ViewSettings = { snap: true, showClearance: true, showPhotos: false, showReference: false, showGrid: true, showSlabPhotos: true };

function loadView(): ViewSettings {
  try {
    return { ...DEFAULT_VIEW, ...JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}') };
  } catch {
    return DEFAULT_VIEW;
  }
}

function saveChip(sync: Sync) {
  const m = sync.meta;
  if (sync.connected) {
    if (sync.status === 'conflict') return { tone: 'warn', label: 'Sync conflict', title: 'Choose which version to keep' } as const;
    if (sync.status === 'error') return { tone: 'bad', label: 'Sync error', title: sync.error ?? '' } as const;
    if (sync.status === 'saving' || m.dirty) return { tone: 'muted', label: 'Syncing…', title: 'Saving to your GitHub gist' } as const;
    return { tone: 'ok', label: 'Synced', title: `Saved to GitHub ${ago(m.lastSyncedAt)}` } as const;
  }
  const unbacked = (m.lastChangeAt ?? 0) > (m.lastBackupAt ?? 0);
  if (unbacked) return { tone: 'warn', label: 'Not backed up', title: `Saved in this browser only. Last backup: ${ago(m.lastBackupAt)}` } as const;
  return { tone: 'muted', label: 'Saved in browser', title: 'Saved in this browser' } as const;
}

interface TrayPress {
  itemId: string;
  sx: number;
  sy: number;
  pointerType: string;
  active: boolean;
  x: number;
  y: number;
}

/** Pro hands the app its workspace: where changes go, and what the save chip opens. */
export interface Workspace {
  chip: { tone: 'ok' | 'warn' | 'bad' | 'muted'; label: string; title: string };
  onDoc(doc: Doc): void;
  open(): void;
}

export default function App({ workspace }: { workspace?: Workspace }) {
  const { doc, apply, undo, redo, canUndo, canRedo, saveError } = useDocStore();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [settings, setSettingsState] = useState<ViewSettings>(loadView);
  const [editor, setEditor] = useState<{ item: Item | null; preset?: Partial<Item> } | null>(null);
  const [storageOpen, setStorageOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [stoneView, setStoneView] = useState<'panel' | 'slab' | 'sheet' | null>(null);
  const [threeD, setThreeD] = useState(false);
  const [stoneNotice, setStoneNotice] = useState<string | null>(null);
  const replaceDoc = useCallback((d: Doc) => apply(() => d), [apply]);
  const sync = useSync(doc, replaceDoc);
  const onDoc = workspace?.onDoc;
  useEffect(() => onDoc?.(doc), [doc, onDoc]);
  const [measures, setMeasures] = useState<Measure[]>([]);
  const [zoomPct, setZoomPct] = useState(100);
  const [press, setPress] = useState<TrayPress | null>(null);
  const [ghostRot, setGhostRot] = useState(0);
  const [ghost, setGhost] = useState<Placement | null>(null);
  const canvasRef = useRef<CanvasHandle>(null);
  const importRef = useRef<HTMLInputElement>(null);

  const setSettings = (s: ViewSettings) => {
    setSettingsState(s);
    localStorage.setItem(VIEW_KEY, JSON.stringify(s));
  };

  const plan = doc.plan ?? EMPTY_PLAN;
  const show3d = threeD && !!plan.slabs?.length;
  const layout = doc.layouts.find((l) => l.id === doc.activeLayoutId) ?? doc.layouts[0];
  const itemsById = useMemo(() => new Map(doc.items.map((i) => [i.id, i])), [doc.items]);
  const placedIds = useMemo(() => new Set(layout.placements.map((p) => p.itemId)), [layout]);
  const reports = useMemo(() => analyzeLayout(layout.placements, itemsById, plan), [layout, itemsById, plan]);
  const conflicts = [...reports.values()].filter((r) => r.invalid).length;
  const clearanceWarnings = [...reports.values()].filter((r) => !r.invalid && r.clearanceIssues.length).length;

  const updateLayout = useCallback(
    (fn: (l: Layout) => Layout) =>
      apply((d) => ({ ...d, layouts: d.layouts.map((l) => (l.id === d.activeLayoutId ? fn(l) : l)) })),
    [apply],
  );

  const snap = useCallback(
    (itemId: string, rotation: number, x: number, y: number, free: boolean, from: Pt | null = null, throughWalls = false): Pt => {
      const item = itemsById.get(itemId);
      if (!item) return [x, y];
      // An opening goes where it's put, on quarter inches.
      if (isCutout(item)) return free ? [x, y] : [Math.round(x * 4) / 4, Math.round(y * 4) / 4];
      if (item.cut) {
        // Cut pieces snap edge to edge with each other, so veins can be judged at the seam.
        if (free) return [x, y];
        const mirror = layout.placements.find((p) => p.itemId === itemId)?.mirror;
        const cutOnly = { ...layout, placements: layout.placements.filter((p) => itemsById.get(p.itemId)?.cut) };
        const others = placedRects(cutOnly, itemsById, itemId);
        const [sx, sy] = snapPosition(item, rotation, x, y, { grid: 0.25, others, plan: { walls: plan.walls } });
        const box = polysBounds(worldPolys(item, { itemId, x: sx, y: sy, rotation, mirror }));
        const { dx, dy } = alignSeams(box, others);
        return [sx + dx, sy + dy];
      }
      const to = snapPosition(item, rotation, x, y, {
        grid: free || item.category === 'stone' ? null : 3,
        others: free ? [] : placedRects(layout, itemsById, itemId),
        plan,
      });
      return throughWalls ? to : stopAtWalls(item, rotation, from, to, plan);
    },
    [itemsById, layout, plan],
  );

  // An opening dropped or turned on the plan attaches to the piece under it, in the same undo step.
  const movePlacement = useCallback(
    (itemId: string, make: (l: Layout) => Placement[]) =>
      apply((d) => {
        const items = new Map(d.items.map((i) => [i.id, i]));
        let hole = items.get(itemId)?.hole;
        const layouts = d.layouts.map((l) => {
          if (l.id !== d.activeLayoutId) return l;
          const placements = make(l);
          const at = placements.find((p) => p.itemId === itemId);
          if (at && isCutout(items.get(itemId))) hole = holeAt(at, items, placements);
          return { ...l, placements };
        });
        const item = items.get(itemId);
        return { ...d, layouts, items: isCutout(item) ? d.items.map((i) => (i.id === itemId ? { ...i, hole } : i)) : d.items };
      }),
    [apply],
  );

  const place = useCallback(
    (itemId: string, x: number, y: number, rotation: number) =>
      movePlacement(itemId, (l) => [
        ...l.placements.filter((p) => p.itemId !== itemId),
        { itemId, x, y, rotation, mirror: l.placements.find((p) => p.itemId === itemId)?.mirror },
      ]),
    [movePlacement],
  );

  const patchPlacement = useCallback(
    (itemId: string, patch: Partial<Placement>) =>
      movePlacement(itemId, (l) => l.placements.map((p) => (p.itemId === itemId ? { ...p, ...patch } : p))),
    [movePlacement],
  );

  const rotateTo = useCallback(
    (itemId: string, rotation: number) => {
      const p = layout.placements.find((q) => q.itemId === itemId);
      if (!p) return;
      const r = normAngle(rotation);
      const [x, y] = snap(itemId, r, p.x, p.y, !(settings.snap && r % 90 === 0));
      // A turn that only fits by going through a wall doesn't happen.
      const item = itemsById.get(itemId);
      if (item && isBlocked(item, { itemId, x, y, rotation: r }, plan) && !isBlocked(item, p, plan)) return;
      patchPlacement(itemId, { rotation: r, x, y });
    },
    [layout, settings.snap, snap, patchPlacement, itemsById, plan],
  );

  const removeFromPlan = useCallback(
    (itemId: string) =>
      apply((d) => ({
        ...d,
        items: d.items.map((i) => (i.id === itemId && i.hole ? { ...i, hole: undefined } : i)),
        layouts: d.layouts.map((l) =>
          // An opening comes out of its piece, so it leaves every layout.
          l.id === d.activeLayoutId || d.items.some((i) => i.id === itemId && i.hole)
            ? { ...l, placements: l.placements.filter((p) => p.itemId !== itemId) }
            : l,
        ),
      })),
    [apply],
  );

  // Puts each stone piece in the first clean spot on a slab, biggest first.
  const placeOnSlabs = (ids: string[]) => {
    let next = layout;
    const missed: string[] = [];
    const pieces = ids.flatMap((id) => itemsById.get(id) ?? []).sort((a, b) => b.width * b.depth - a.width * a.depth);
    for (const item of pieces) {
      const spot = findSpot(item, next, itemsById, plan);
      if (spot) next = { ...next, placements: [...next.placements.filter((p) => p.itemId !== item.id), spot] };
      else missed.push(item.name);
    }
    updateLayout(() => next);
    setStoneNotice(missed.length ? `No room on a slab for: ${missed.join(', ')}. Add a slab or move pieces.` : null);
  };

  const removeSlab = (id: string) => {
    const slab = plan.slabs?.find((s) => s.id === id);
    if (!slab || !confirm(`Remove "${slab.name}"? Pieces on it go back to the tray.`)) return;
    apply((d) => ({
      ...d,
      items: d.items.map((i) => (i.cut?.slabId === id ? { ...i, cut: undefined } : i)),
      plan: { ...d.plan, slabs: d.plan?.slabs?.filter((s) => s.id !== id) },
      layouts: d.layouts.map((l) => ({ ...l, placements: l.placements.filter((p) => slabUnder(plan, p)?.id !== id) })),
    }));
  };

  // Mock cut: every cleanly placed piece keeps its patch of slab and moves to the arrangement area.
  const cutPieces = () => {
    const pieces = layout.placements.flatMap((p) => {
      const item = itemsById.get(p.itemId);
      const slab = slabUnder(plan, p);
      if (!item || item.category !== 'stone' || item.cut || !slab || blocksCut(reports.get(item.id)?.issues)) return [];
      return [{ item, cut: { slabId: slab.id, x: p.x - slab.rect.x, y: p.y - slab.rect.y, rotation: p.rotation } }];
    });
    if (!pieces.length) return;
    const ids = new Set(pieces.map((c) => c.item.id));
    const { board, spots } = layOutBoard(plan, pieces.map((c) => c.item));
    const mockId = 'layout-mockup';
    apply((d) => {
      const rest = d.layouts.map((l) => ({ ...l, placements: l.placements.filter((p) => !ids.has(p.itemId)) }));
      const mock = rest.find((l) => l.id === mockId);
      const furniture = layout.placements.filter((p) => !ids.has(p.itemId) && itemsById.get(p.itemId)?.category !== 'stone');
      const next = mock
        ? rest.map((l) => (l.id === mockId ? { ...l, placements: [...l.placements, ...spots] } : l))
        : [...rest, { id: mockId, name: 'Mock-up', placements: [...furniture, ...spots] }];
      return {
        ...d,
        items: d.items.map((i) => ({ ...i, cut: pieces.find((c) => c.item.id === i.id)?.cut ?? i.cut })),
        plan: { ...d.plan, board },
        layouts: next,
        activeLayoutId: mockId,
      };
    });
    setSelectedId(null);
    setStoneView(null);
  };

  const glueBack = () => {
    const cut = doc.items.filter((i) => i.cut);
    const back = cut.flatMap((i) => cutPlacement(plan, i) ?? []);
    const ids = new Set(cut.map((i) => i.id));
    apply((d) => {
      // The mock-up tab goes with its pieces, unless furniture is arranged there too.
      const layouts = d.layouts
        .map((l) => ({ ...l, placements: l.placements.filter((p) => !ids.has(p.itemId)) }))
        .filter((l, _, all) => l.id !== 'layout-mockup' || l.placements.length > 0 || all.length === 1);
      const activeLayoutId = layouts.some((l) => l.id === d.activeLayoutId) ? d.activeLayoutId : layouts[0].id;
      return {
        ...d,
        items: d.items.map((i) => (i.cut ? { ...i, cut: undefined } : i)),
        plan: { ...d.plan, board: undefined },
        layouts: layouts.map((l) => (l.id === activeLayoutId ? { ...l, placements: [...l.placements, ...back] } : l)),
        activeLayoutId,
      };
    });
  };

  const addCutout = (preset: (typeof PRESETS)[number], hostId?: string) => {
    const item = newCutout(preset, uid('item'), doc.items.map((i) => i.name));
    const host = hostId ? itemsById.get(hostId) : undefined;
    // From a selected piece it lands in the middle; from the stone panel it waits in the inventory.
    if (host) item.hole = { host: host.id, x: 0, y: 0, rotation: 0 };
    apply((d) => ({ ...d, items: [...d.items, item] }));
    setSelectedId(item.id);
    setStoneView(null);
  };

  const placeInView = (itemId: string) => {
    if (itemsById.get(itemId)?.category === 'stone' && !itemsById.get(itemId)?.cut && plan.slabs?.length) {
      placeOnSlabs([itemId]);
      setSelectedId(itemId);
      return;
    }
    const c = canvasRef.current?.center() ?? [160, 180];
    setSelectedId(itemId);
    const item = itemsById.get(itemId);
    if (item && isCutout(item)) {
      // An opening goes to the middle of the nearest counter-sized piece that has none yet.
      const [host] = layout.placements
        .filter((q) => {
          const h = itemsById.get(q.itemId);
          if (h?.category !== 'stone' || Math.min(h.width, itemDepth(h)) < 21 || cutoutsOn(doc.items, h.id).length) return false;
          return fitsHost({ ...item, hole: { host: h.id, x: 0, y: 0, rotation: 0 } }, h);
        })
        .sort((a, b) => Math.hypot(a.x - c[0], a.y - c[1]) - Math.hypot(b.x - c[0], b.y - c[1]));
      if (host) {
        patchItem(itemId, { hole: { host: host.itemId, x: 0, y: 0, rotation: 0 } });
        return;
      }
    }
    const [x, y] = snap(itemId, 0, c[0], c[1], !settings.snap);
    place(itemId, x, y, 0);
  };

  const patchItem = (id: string, patch: Partial<Item>) =>
    apply((d) => ({ ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));

  const duplicate = useCallback(
    (id: string) => {
      const src = itemsById.get(id);
      if (!src) return;
      const base = src.name.replace(/ \(\d+\)$/, '');
      let n = 2;
      while (doc.items.some((i) => i.name === `${base} (${n})`)) n++;
      const copy: Item = { ...src, cut: undefined, hole: undefined, id: uid('item'), name: `${base} (${n})`, createdAt: Date.now() };
      const p = layout.placements.find((q) => q.itemId === id);
      const at = p ? stopAtWalls(copy, p.rotation, null, [p.x + 12, p.y + 12], plan) : null;
      if (isCutout(copy) && p) {
        const spot = { ...p, itemId: copy.id, x: at![0], y: at![1] };
        copy.hole = holeAt(spot, itemsById, layout.placements);
      }
      apply((d) => ({
        ...d,
        items: [...d.items, copy],
        layouts: p
          ? d.layouts.map((l) =>
              l.id === d.activeLayoutId ? { ...l, placements: [...l.placements, { ...p, itemId: copy.id, x: at![0], y: at![1] }] } : l,
            )
          : d.layouts,
      }));
      setSelectedId(copy.id);
    },
    [itemsById, doc.items, layout, apply, plan],
  );

  const deleteItem = (id: string) => {
    const it = itemsById.get(id);
    if (!it || !confirm(`Delete "${it.name}" from your inventory and every layout?`)) return;
    apply((d) => ({
      ...d,
      items: d.items.filter((i) => i.id !== id),
      layouts: d.layouts.map((l) => ({ ...l, placements: l.placements.filter((p) => p.itemId !== id) })),
    }));
    setSelectedId(null);
  };

  const saveItem = (item: Item) => {
    apply((d) =>
      d.items.some((i) => i.id === item.id)
        ? { ...d, items: d.items.map((i) => (i.id === item.id ? item : i)) }
        : { ...d, items: [...d.items, item] },
    );
    setEditor(null);
    setSelectedId(item.id);
  };

  // --- layouts ---
  const switchLayout = (id: string) => {
    apply((d) => ({ ...d, activeLayoutId: id }));
    setSelectedId(null);
  };
  const newLayout = (copyFrom?: Layout) => {
    const name = prompt('Name for the new layout', copyFrom ? `${copyFrom.name} copy` : `Layout ${String.fromCharCode(65 + doc.layouts.length)}`);
    if (!name) return;
    const l: Layout = { id: uid('layout'), name, placements: copyFrom ? copyFrom.placements.map((p) => ({ ...p })) : [] };
    apply((d) => ({ ...d, layouts: [...d.layouts, l], activeLayoutId: l.id }));
  };
  const renameLayout = () => {
    const name = prompt('Rename layout', layout.name);
    if (name) updateLayout((l) => ({ ...l, name }));
  };
  const deleteLayout = () => {
    if (doc.layouts.length < 2 || !confirm(`Delete "${layout.name}"? Your furniture stays in the inventory.`)) return;
    apply((d) => {
      const layouts = d.layouts.filter((l) => l.id !== d.activeLayoutId);
      return { ...d, layouts, activeLayoutId: layouts[0].id };
    });
  };

  // --- import / export ---
  const exportJson = () => {
    download(`condo-configure-${new Date().toISOString().slice(0, 10)}.json`, new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }));
    sync.markBackedUp();
  };
  const importJson = async (f: File | undefined) => {
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!isDoc(d)) throw new Error('bad');
      apply(() => d as Doc);
      setSelectedId(null);
    } catch {
      alert('That file is not a Condo Configure backup.');
    }
  };
  const exportPng = () => {
    const svg = canvasRef.current?.svg();
    if (svg) exportSvgPng(svg, `${layout.name.replace(/[^\w-]+/g, '-').toLowerCase()}.png`);
  };

  // Loads a floor plan. Photos from a setup file fill in pieces that are missing theirs.
  const loadPlan = (next: FloorPlan, photos: Item[] = []) => {
    const byId = new Map(photos.map((i) => [i.id, i.image]));
    apply((d) => ({
      ...d,
      // A new floor plan keeps the slabs already added.
      plan: next.slabs ? next : { ...next, slabs: d.plan?.slabs, stoneRules: d.plan?.stoneRules },
      items: d.items.length
        ? d.items.map((i) => (!hasPhoto(i) && byId.get(i.id) ? { ...i, image: byId.get(i.id) } : i))
        : d.items,
    }));
    setMeasures([]);
    setPlanOpen(false);
  };

  // Find the walls in an uploaded drawing, including ones saved before this existed.
  const tracing = useRef<string | null>(null);
  const href = needsTrace(plan) ? plan.image!.href : null;
  useEffect(() => {
    if (!href || tracing.current === href) return;
    tracing.current = href;
    tracePlan(plan)
      .then((next) => apply((d) => (d.plan?.image?.href === href ? { ...d, plan: next } : d)))
      .catch(() => alert("Couldn't find the walls in that drawing. Pieces won't stop at them."));
  }, [href, plan, apply]);

  // --- tray drag ---
  const onCardPointerDown = (itemId: string, e: React.PointerEvent) => {
    // Picking a card goes back to the 2D plan, where pieces are placed.
    setThreeD(false);
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const placed = layout.placements.find((p) => p.itemId === itemId);
    setGhostRot(placed?.rotation ?? 0);
    setPress({ itemId, sx: e.clientX, sy: e.clientY, pointerType: e.pointerType, active: false, x: e.clientX, y: e.clientY });
  };

  useEffect(() => {
    if (!press) return;
    const move = (e: PointerEvent) => {
      const dx = e.clientX - press.sx;
      const dy = e.clientY - press.sy;
      let active = press.active;
      if (!active) {
        const far = press.pointerType === 'mouse' ? Math.hypot(dx, dy) > 6 : -dy > 12 && Math.abs(dy) > Math.abs(dx);
        if (!far) return;
        active = true;
      }
      setPress({ ...press, active, x: e.clientX, y: e.clientY });
      const w = canvasRef.current?.clientToWorld(e.clientX, e.clientY);
      if (w) {
        const from: Pt | null = ghost ? [ghost.x, ghost.y] : null;
        const [x, y] = snap(press.itemId, ghostRot, w[0], w[1], e.altKey || !settings.snap, from, e.altKey);
        setGhost({ itemId: press.itemId, x, y, rotation: ghostRot });
      } else setGhost(null);
    };
    const up = () => {
      if (!press.active) setSelectedId(press.itemId);
      else if (ghost) {
        place(ghost.itemId, ghost.x, ghost.y, ghost.rotation);
        setSelectedId(ghost.itemId);
      }
      setPress(null);
      setGhost(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [press, ghost, ghostRot, snap, settings.snap, place]);

  useEffect(() => {
    if (ghost && ghost.rotation !== ghostRot) {
      const [x, y] = snap(ghost.itemId, ghostRot, ghost.x, ghost.y, !settings.snap);
      setGhost({ ...ghost, x, y, rotation: ghostRot });
    }
  }, [ghostRot, ghost, snap, settings.snap]);

  // --- keyboard ---
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (editor || storageOpen || planOpen || stoneView || show3d || t.closest('input, textarea, select')) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && k === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (press?.active && k === 'r') {
        setGhostRot((r) => normAngle(r + (e.shiftKey ? -90 : 90)));
        return;
      }
      if (k === 'v') setTool('select');
      if (k === 'm') setTool('measure');
      if (k === 'escape') {
        if (press) {
          setPress(null);
          setGhost(null);
        } else if (tool !== 'select') setTool('select');
        else setSelectedId(null);
      }
      if (!selectedId) return;
      const p = layout.placements.find((q) => q.itemId === selectedId);
      if (mod && k === 'd') {
        e.preventDefault();
        duplicate(selectedId);
        return;
      }
      if (!p) return;
      if (k === 'f' && !mod && itemsById.get(selectedId)?.cut) patchPlacement(selectedId, { mirror: !p.mirror });
      if (k === 'r' && !mod) rotateTo(selectedId, p.rotation + (e.shiftKey ? -90 : 90));
      if (k === 'delete' || k === 'backspace') {
        e.preventDefault();
        removeFromPlan(selectedId);
      }
      const step = e.shiftKey ? 6 : 1;
      const nudge: Record<string, Pt> = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] };
      if (nudge[k]) {
        e.preventDefault();
        const item = itemsById.get(selectedId);
        if (!item) return;
        const to: Pt = [p.x + nudge[k][0], p.y + nudge[k][1]];
        const [x, y] = e.altKey ? to : stopAtWalls(item, p.rotation, [p.x, p.y], to, plan);
        patchPlacement(selectedId, { x, y });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editor, storageOpen, planOpen, stoneView, show3d, press, tool, selectedId, layout, undo, redo, duplicate, rotateTo, removeFromPlan, patchPlacement, itemsById, plan]);

  const selItem = selectedId ? itemsById.get(selectedId) : undefined;
  const selPlacement = selectedId ? layout.placements.find((p) => p.itemId === selectedId) : undefined;
  const dragItem = press?.active ? itemsById.get(press.itemId) : undefined;

  return (
    <div className={`app ${press?.active ? 'is-dragging' : ''}`}>
      <TopBar
        layouts={doc.layouts}
        activeId={layout.id}
        onSwitch={switchLayout}
        onNewLayout={() => newLayout()}
        onDuplicateLayout={() => newLayout(layout)}
        onRenameLayout={renameLayout}
        onDeleteLayout={deleteLayout}
        tool={tool}
        setTool={setTool}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        settings={settings}
        setSettings={setSettings}
        zoomPct={zoomPct}
        onZoom={(f) => canvasRef.current?.zoom(f)}
        onFit={() => canvasRef.current?.fit()}
        measureCount={measures.length}
        onClearMeasures={() => setMeasures([])}
        onExportPng={exportPng}
        onExportJson={exportJson}
        onImportJson={() => importRef.current?.click()}
        saveChip={workspace?.chip ?? saveChip(sync)}
        onOpenStorage={workspace ? workspace.open : () => setStorageOpen(true)}
        storageLabel={workspace && 'Projects & account…'}
        onUploadPlan={() => setPlanOpen(true)}
        onUploadSlab={() => setStoneView('slab')}
        onOpenStone={() => {
          setStoneNotice(null);
          setStoneView('panel');
        }}
        hasSlabs={!!plan.slabs?.length}
        hasTracedImage={!!(plan.traced && plan.image)}
        onReset={() => {
          if (confirm('Remove your floor plan, inventory and layouts? Back up first if you want to keep them.')) {
            apply(() => emptyDoc());
            setSelectedId(null);
          }
        }}
      />
      <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={(e) => (importJson(e.target.files?.[0]), (e.target.value = ''))} />
      {saveError && <div className="banner">{saveError}</div>}
      <main className="main">
        <div className="plan-area">
          <PlanCanvas
            ref={canvasRef}
            plan={plan}
            items={itemsById}
            layout={layout}
            selectedId={selectedId}
            onSelect={setSelectedId}
            snap={snap}
            onMove={(id, x, y) => patchPlacement(id, { x, y })}
            onRotate={rotateTo}
            tool={tool}
            settings={settings}
            ghost={ghost}
            measures={measures}
            onAddMeasure={(a, b) => setMeasures((m) => [...m, { id: uid('m'), a, b }])}
            onRemoveMeasure={(id) => setMeasures((m) => m.filter((x) => x.id !== id))}
            onZoomChange={setZoomPct}
          />
          {!!plan.slabs?.length && (
            <div className="view-switch seg" role="group" aria-label="View">
              <button type="button" className={show3d ? '' : 'on'} onClick={() => setThreeD(false)}>
                2D
              </button>
              <button
                type="button"
                className={show3d ? 'on' : ''}
                onClick={() => {
                  setSelectedId(null);
                  setTool('select');
                  setThreeD(true);
                }}
              >
                3D
              </button>
            </div>
          )}
          {show3d && (
            <Suspense fallback={<div className="preview3d preview3d-loading">Loading 3D…</div>}>
              <Preview3D plan={plan} items={itemsById} layout={layout} />
            </Suspense>
          )}
          <div className="plan-status">
            <span>{layout.placements.length} placed</span>
            {conflicts > 0 ? (
              <span className="pill bad">{conflicts} not fitting</span>
            ) : (
              layout.placements.length > 0 && <span className="pill ok">Everything fits</span>
            )}
            {clearanceWarnings > 0 && settings.showClearance && <span className="pill warn">{clearanceWarnings} clearance blocked</span>}
          </div>
          {!hasPlan(plan) && !plan.slabs?.length && (
            <div className="plan-empty">
              <strong>Start with a floor plan or a stone slab</strong>
              <span>Upload a drawing or photo and give it one real size, so it's to scale. It stays in your browser.</span>
              <button type="button" className="btn primary" onClick={() => setPlanOpen(true)}>Upload floor plan</button>
              <button type="button" className="btn primary" onClick={() => setStoneView('slab')}>Upload stone slab</button>
            </div>
          )}
          {!!plan.slabs?.length && (
            <div className="plan-jumps" role="group" aria-label="Focus area">
              <button type="button" onClick={() => canvasRef.current?.fit(homeArea(plan))}>Home</button>
              <button type="button" onClick={() => canvasRef.current?.fit(slabsArea(plan))}>Slabs</button>
              <button type="button" onClick={() => canvasRef.current?.fit()}>Fit all</button>
            </div>
          )}
          <div className="plan-hints">
            {tool === 'measure'
              ? 'Drag to measure · Shift for a straight line · click a label to remove it'
              : 'Drag to move · R rotate · Alt for free move · arrows nudge · scroll to zoom · drag empty space to pan'}
          </div>
        </div>
        {selItem && (
          <Inspector
            key={selItem.id}
            item={selItem}
            gaps={selItem.hole && itemsById.get(selItem.hole.host) ? edgeGaps(selItem, itemsById.get(selItem.hole.host)!) : undefined}
            openings={cutoutsOn(doc.items, selItem.id).map((c) => c.name)}
            onAddCutout={selItem.category === 'stone' ? (preset) => addCutout(preset, selItem.id) : undefined}
            placement={selPlacement}
            report={reports.get(selItem.id)}
            onPatch={(patch) => patchItem(selItem.id, patch)}
            onRotate={(dlt) => selPlacement && rotateTo(selItem.id, selPlacement.rotation + dlt)}
            onSetRotation={(deg) => rotateTo(selItem.id, deg)}
            onRemove={() => removeFromPlan(selItem.id)}
            onPlace={() => placeInView(selItem.id)}
            onDuplicate={() => duplicate(selItem.id)}
            onDelete={() => deleteItem(selItem.id)}
            onEdit={() => setEditor({ item: selItem })}
            onMirror={() => selPlacement && patchPlacement(selItem.id, { mirror: !selPlacement.mirror })}
            onClose={() => setSelectedId(null)}
          />
        )}
      </main>
      <Tray
        items={doc.items}
        placed={placedIds}
        reports={reports}
        selectedId={selectedId}
        draggingId={press?.active ? press.itemId : null}
        onSelect={setSelectedId}
        onEdit={(id) => setEditor({ item: itemsById.get(id) ?? null })}
        onAdd={() => setEditor({ item: null })}
        onCardPointerDown={onCardPointerDown}
      />
      {dragItem && !ghost && press && (
        <div className="drag-chip" style={{ left: press.x, top: press.y }}>
          <Thumb item={dragItem} size={48} />
          <span>{dragItem.name}</span>
        </div>
      )}
      {(storageOpen || sync.conflict) && (
        <StorageDialog sync={sync} onExportJson={exportJson} onImportJson={() => importRef.current?.click()} onClose={() => setStorageOpen(false)} />
      )}
      {planOpen && <PlanDialog replacing={hasPlan(plan)} onLoad={loadPlan} onClose={() => setPlanOpen(false)} />}
      {stoneView === 'panel' && !editor && (
        <StonePanel
          plan={plan}
          items={doc.items}
          layout={layout}
          reports={reports}
          notice={stoneNotice}
          onAddSlab={() => setStoneView('slab')}
          onRemoveSlab={removeSlab}
          onAddPiece={() =>
            setEditor({ item: null, preset: { category: 'stone', status: 'considering', estimated: false, color: '#5d7d8e' } })
          }
          onPlace={placeOnSlabs}
          onCut={cutPieces}
          onGlueBack={glueBack}
          onSelect={(id) => {
            setSelectedId(id);
            setStoneView(null);
          }}
          onRules={(stoneRules) => apply((d) => ({ ...d, plan: { ...d.plan, stoneRules } }))}
          onAddCutout={(preset) => addCutout(preset)}
          onSheet={() => setStoneView('sheet')}
          onClose={() => setStoneView(null)}
        />
      )}
      {stoneView === 'slab' && (
        <SlabDialog
          defaultName={`Slab ${(plan.slabs?.length ?? 0) + 1}`}
          onAdd={(name, image, length, width) => {
            apply((d) => ({ ...d, plan: addSlab(d.plan ?? EMPTY_PLAN, name, image, length, width) }));
            setStoneView('panel');
          }}
          onClose={() => setStoneView(plan.slabs?.length ? 'panel' : null)}
        />
      )}
      {stoneView === 'sheet' && <ApprovalSheet plan={plan} items={doc.items} layout={layout} onClose={() => setStoneView('panel')} />}
      {editor && <ItemEditor initial={editor.item} preset={editor.preset} onSave={saveItem} onCancel={() => setEditor(null)} />}
    </div>
  );
}

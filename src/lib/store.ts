import { useCallback, useEffect, useRef, useState } from 'react';
import { syncCutouts } from './cutouts';
import { storageKey } from './edition';
import { isPlan } from './floorplan';
import type { Doc } from './types';

const KEY = storageKey('condo-configure:v1');
const MAX_HISTORY = 100;

export function uid(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function isDoc(x: unknown): x is Doc {
  const d = x as Doc;
  return (
    !!d &&
    d.version === 1 &&
    Array.isArray(d.items) &&
    d.items.every(
      (i) => !!i && typeof i.id === 'string' && typeof i.name === 'string' && typeof i.width === 'number' && typeof i.depth === 'number',
    ) &&
    Array.isArray(d.layouts) &&
    d.layouts.length > 0 &&
    d.layouts.every((l) => !!l && typeof l.id === 'string' && Array.isArray(l.placements)) &&
    typeof d.activeLayoutId === 'string' &&
    (d.plan === undefined || isPlan(d.plan))
  );
}

export function emptyDoc(): Doc {
  return { version: 1, items: [], layouts: [{ id: 'layout-a', name: 'Layout A', placements: [] }], activeLayoutId: 'layout-a' };
}

function load(): Doc {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (isDoc(d)) return d;
    }
  } catch {
    /* fall through to an empty document */
  }
  return emptyDoc();
}

interface History {
  past: Doc[];
  present: Doc;
  future: Doc[];
}

/** Document state with undo/redo, saved to localStorage on every change. */
export function useDocStore() {
  const [hist, setHist] = useState<History>(() => ({ past: [], present: load(), future: [] }));
  const [saveError, setSaveError] = useState<string | null>(null);
  const first = useRef(true);

  const apply = useCallback((fn: (d: Doc) => Doc) => {
    setHist((h) => {
      const made = fn(h.present);
      if (made === h.present) return h;
      const next = syncCutouts(made);
      return { past: [...h.past, h.present].slice(-MAX_HISTORY), present: next, future: [] };
    });
  }, []);

  const undo = useCallback(() => {
    setHist((h) =>
      h.past.length
        ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] }
        : h,
    );
  }, []);

  const redo = useCallback(() => {
    setHist((h) =>
      h.future.length
        ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) }
        : h,
    );
  }, []);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    try {
      localStorage.setItem(KEY, JSON.stringify(hist.present));
      setSaveError(null);
    } catch {
      setSaveError('Browser storage is full, so recent changes are not saved. Remove some photos or export a backup.');
    }
  }, [hist.present]);

  return {
    doc: hist.present,
    apply,
    undo,
    redo,
    canUndo: hist.past.length > 0,
    canRedo: hist.future.length > 0,
    saveError,
  };
}

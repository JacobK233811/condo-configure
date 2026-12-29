import { useState } from 'react';
import { isPlan, planFromImage } from '../lib/floorplan';
import { imageFileToDataUrl } from '../lib/files';
import { isDoc } from '../lib/store';
import type { FloorPlan, Item, Pt } from '../lib/types';
import { parseLength } from '../lib/units';
import { IconX } from './Icons';

interface Props {
  replacing: boolean;
  onLoad(plan: FloorPlan, photos?: Item[]): void;
  onClose(): void;
}

/** Upload a floor plan drawing and set its scale, or load the plan from a backup file. */
export function PlanDialog({ replacing, onLoad, onClose }: Props) {
  const [img, setImg] = useState<{ href: string; w: number; h: number } | null>(null);
  const [points, setPoints] = useState<Pt[]>([]);
  const [length, setLength] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setErr(null);
    setPoints([]);
    try {
      if (file.name.toLowerCase().endsWith('.json')) {
        const d = JSON.parse(await file.text());
        if (!isDoc(d) || !d.plan || !isPlan(d.plan)) throw new Error('no plan');
        onLoad(d.plan, d.items);
        return;
      }
      const href = await imageFileToDataUrl(file, 1600);
      const probe = new Image();
      probe.src = href;
      await probe.decode();
      setImg({ href, w: probe.naturalWidth, h: probe.naturalHeight });
    } catch {
      setErr('Could not read that file. Use a PNG or JPG of the plan, or a backup file that has one.');
    }
  };

  const mark = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!img) return;
    const r = e.currentTarget.getBoundingClientRect();
    const p: Pt = [((e.clientX - r.left) / r.width) * img.w, ((e.clientY - r.top) / r.height) * img.h];
    setPoints((cur) => (cur.length === 1 ? [cur[0], p] : [p]));
  };

  const pixels = points.length === 2 ? Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]) : 0;
  const inches = parseLength(length);
  const ready = !!img && pixels > 5 && !!inches;
  const dot = img ? Math.max(img.w, img.h) / 150 : 0;

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Upload floor plan">
        <div className="modal-head">
          <h2>{replacing ? 'Replace floor plan' : 'Upload floor plan'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <IconX size={18} />
          </button>
        </div>
        <div className="modal-body">
          <input type="file" accept="image/*,application/json,.json" aria-label="Floor plan file" onChange={(e) => void pick(e.target.files?.[0])} />
          {img && (
            <>
              <p>Click both ends of a length you know (a wall, a door), then type it below.</p>
              <svg className="plan-scale" viewBox={`0 0 ${img.w} ${img.h}`} onClick={mark}>
                <image href={img.href} width={img.w} height={img.h} />
                {points.length === 2 && (
                  <line x1={points[0][0]} y1={points[0][1]} x2={points[1][0]} y2={points[1][1]} stroke="#d6336c" strokeWidth={dot / 2} />
                )}
                {points.map((p, i) => (
                  <circle key={i} cx={p[0]} cy={p[1]} r={dot} fill="#d6336c" />
                ))}
              </svg>
              <label className="field">
                <span>Real length of that line</span>
                <input value={length} onChange={(e) => setLength(e.target.value)} placeholder={`e.g. 12' 6"`} />
              </label>
            </>
          )}
          {err && <p className="form-error">{err}</p>}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={!ready} onClick={() => ready && onLoad(planFromImage(img.href, img.w, img.h, inches / pixels))}>
            Use this plan
          </button>
        </div>
      </div>
    </div>
  );
}

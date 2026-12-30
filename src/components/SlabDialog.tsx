import { useState } from 'react';
import { imageFileToDataUrl } from '../lib/files';
import type { Pt } from '../lib/types';
import { parseLength } from '../lib/units';
import { orderCorners, straighten } from '../lib/warp';
import { IconX } from './Icons';

interface Props {
  defaultName: string;
  onAdd(name: string, image: string, length: number, width: number): void;
  onClose(): void;
}

/** Photograph a slab, tap its corners, type its size. */
export function SlabDialog({ defaultName, onAdd, onClose }: Props) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [points, setPoints] = useState<Pt[]>([]);
  const [name, setName] = useState(defaultName);
  const [length, setLength] = useState('');
  const [width, setWidth] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setErr(null);
    setPoints([]);
    try {
      const probe = new Image();
      probe.src = await imageFileToDataUrl(file, 2400);
      await probe.decode();
      setImg(probe);
    } catch {
      setErr('Could not read that photo. Use a PNG or JPG.');
    }
  };

  // Press to drop a corner, or grab one already there. A magnified view shows what's under the finger.
  const [held, setHeld] = useState<number | null>(null);
  const photoPoint = (e: React.PointerEvent<SVGSVGElement>) => {
    const m = e.currentTarget.getScreenCTM();
    if (!img || !m) return null;
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));
    return { pt: [clamp(q.x, img.naturalWidth), clamp(q.y, img.naturalHeight)] as Pt, reach: 28 / m.a };
  };
  const press = (e: React.PointerEvent<SVGSVGElement>) => {
    const at = photoPoint(e);
    if (!at) return;
    const gap = (p: Pt) => Math.hypot(p[0] - at.pt[0], p[1] - at.pt[1]);
    const near = points.findIndex((p) => gap(p) <= at.reach);
    if (near < 0 && points.length >= 4) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (near < 0) setPoints([...points, at.pt]);
    setHeld(near < 0 ? points.length : near);
  };
  const drag = (e: React.PointerEvent<SVGSVGElement>) => {
    const at = held === null ? null : photoPoint(e);
    if (at) setPoints((cur) => cur.map((p, i) => (i === held ? at.pt : p)));
  };
  const release = () => setHeld(null);

  const l = parseLength(length);
  const w = parseLength(width);
  const ready = !!img && points.length === 4 && !!l && !!w;
  const dot = img ? Math.max(img.naturalWidth, img.naturalHeight) / 80 : 0;

  const add = () => {
    if (!img || !l || !w) return;
    try {
      onAdd(name.trim() || defaultName, straighten(img, points, l, w), l, w);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not straighten that photo.');
    }
  };

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Upload stone slab">
        <div className="modal-head">
          <h2>Upload stone slab</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <IconX size={18} />
          </button>
        </div>
        <div className="modal-body">
          <input type="file" accept="image/*" aria-label="Slab photo" onChange={(e) => void pick(e.target.files?.[0])} />
          {img && (
            <>
              <p className="slab-help">Tap the four corners of the slab ({points.length}/4). Drag a dot to fine-tune it.</p>
              {/* Its own row, always there, so the photo doesn't move under your finger between taps. */}
              <p className="slab-help slab-links">
                <button type="button" className="link-btn" disabled={!points.length} onClick={() => setPoints((p) => p.slice(0, -1))}>
                  Undo last
                </button>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    const { naturalWidth: x, naturalHeight: y } = img;
                    setPoints([[0, 0], [x, 0], [x, y], [0, y]]);
                  }}
                >
                  Photo is already cropped to the slab
                </button>
              </p>
              <div className="corner-pick">
              <svg className="plan-scale" viewBox={`0 0 ${img.naturalWidth} ${img.naturalHeight}`} onPointerDown={press} onPointerMove={drag} onPointerUp={release} onPointerCancel={release}>
                <image href={img.src} width={img.naturalWidth} height={img.naturalHeight} />
                {points.length === 4 && (
                  <polygon points={orderCorners(points).join(' ')} fill="rgba(214,51,108,.12)" stroke="#d6336c" strokeWidth={dot / 2} />
                )}
                {points.map((p, i) => (
                  <circle key={i} cx={p[0]} cy={p[1]} r={dot} fill="#d6336c" />
                ))}
              </svg>
              {held !== null && points[held] && (
                <svg
                  className={`loupe ${points[held][0] < img.naturalWidth / 2 ? 'right' : ''}`}
                  viewBox={`${points[held][0] - dot * 8} ${points[held][1] - dot * 8} ${dot * 16} ${dot * 16}`}
                  aria-hidden
                >
                  <image href={img.src} width={img.naturalWidth} height={img.naturalHeight} />
                  <path
                    d={`M${points[held][0] - dot * 3} ${points[held][1]}h${dot * 6}M${points[held][0]} ${points[held][1] - dot * 3}v${dot * 6}`}
                    stroke="#d6336c"
                    strokeWidth={dot / 4}
                  />
                </svg>
              )}
              </div>
              <div className="field-row">
                <label className="field">
                  <span>Length (across the photo)</span>
                  <input value={length} onChange={(e) => setLength(e.target.value)} placeholder={`e.g. 126"`} />
                </label>
                <label className="field">
                  <span>Width (top to bottom)</span>
                  <input value={width} onChange={(e) => setWidth(e.target.value)} placeholder={`e.g. 63"`} />
                </label>
              </div>
              <label className="field">
                <span>Slab name or ID</span>
                <input value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <p className="slab-help">A phone photo is for layout and approval. Check sizes with a tape before cutting.</p>
            </>
          )}
          {err && <p className="form-error">{err}</p>}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={!ready} onClick={add}>
            Use this slab
          </button>
        </div>
      </div>
    </div>
  );
}

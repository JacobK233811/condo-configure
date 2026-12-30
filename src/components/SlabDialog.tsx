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

  const mark = (e: React.MouseEvent<SVGSVGElement>) => {
    const m = e.currentTarget.getScreenCTM();
    if (!img || !m) return;
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    setPoints((cur) => (cur.length < 4 ? [...cur, [q.x, q.y]] : cur));
  };

  const l = parseLength(length);
  const w = parseLength(width);
  const ready = !!img && points.length === 4 && !!l && !!w;
  const dot = img ? Math.max(img.naturalWidth, img.naturalHeight) / 130 : 0;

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
              <p className="slab-help">
                Tap the four corners of the slab ({points.length}/4).{' '}
                {points.length > 0 && (
                  <button type="button" className="link-btn" onClick={() => setPoints((p) => p.slice(0, -1))}>
                    Undo last
                  </button>
                )}{' '}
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
              <svg className="plan-scale" viewBox={`0 0 ${img.naturalWidth} ${img.naturalHeight}`} onClick={mark}>
                <image href={img.src} width={img.naturalWidth} height={img.naturalHeight} />
                {points.length === 4 && (
                  <polygon points={orderCorners(points).join(' ')} fill="rgba(214,51,108,.12)" stroke="#d6336c" strokeWidth={dot / 2} />
                )}
                {points.map((p, i) => (
                  <circle key={i} cx={p[0]} cy={p[1]} r={dot} fill="#d6336c" />
                ))}
              </svg>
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

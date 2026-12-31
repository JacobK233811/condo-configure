import { useEffect, useRef, useState } from 'react';
import { imageFileToDataUrl, download } from '../lib/files';
import { bestTurn, counterCorners, isConvex, loadImg, photoPieces, renderPhoto } from '../lib/photo';
import { uid } from '../lib/store';
import type { Doc, KitchenPhoto, PhotoArea, Pt } from '../lib/types';
import { IconX } from './Icons';

interface Props {
  doc: Doc;
  onChange(photos: KitchenPhoto[]): void;
  onClose(): void;
}

export function KitchenPhotos({ doc, onChange, onClose }: Props) {
  const photos = doc.photos ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const photo = photos.find((p) => p.id === chosen) ?? photos[0];
  const [marking, setMarking] = useState<string | null>(null);
  const [taps, setTaps] = useState<Pt[]>([]);
  const [drag, setDrag] = useState<{ itemId: string; i: number; at: Pt } | null>(null);
  const [original, setOriginal] = useState(false);
  const [shown, setShown] = useState<{ of: KitchenPhoto; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const rows = doc.plan ? photoPieces(doc, doc.plan) : [];

  useEffect(() => {
    if (!photo) return;
    let live = true;
    renderPhoto(doc, photo).then(
      (url) => live && setShown({ of: photo, url }),
      () => live && setError('That photo could not be drawn.'),
    );
    return () => {
      live = false;
    };
  }, [doc, photo]);

  const update = (patch: Partial<KitchenPhoto>) => onChange(photos.map((p) => (p.id === photo!.id ? { ...p, ...patch } : p)));
  const setArea = (itemId: string, patch: Partial<PhotoArea>) =>
    update({ areas: photo!.areas.map((a) => (a.itemId === itemId ? { ...a, ...patch } : a)) });

  const add = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    try {
      const image = await imageFileToDataUrl(f, 1600);
      const img = await loadImg(image);
      let n = photos.length + 1;
      while (photos.some((p) => p.name === `Kitchen photo ${n}`)) n++;
      const next: KitchenPhoto = {
        id: uid('photo'),
        name: `Kitchen photo ${n}`,
        image,
        width: img.naturalWidth,
        height: img.naturalHeight,
        areas: [],
      };
      onChange([...photos, next]);
      setChosen(next.id);
      setMarking(null);
      setTaps([]);
    } catch {
      setError('Could not read that image. Try a JPG or PNG.');
    }
  };

  const at = (e: React.PointerEvent): Pt => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return [Math.round(Math.max(0, Math.min(photo!.width, p.x))), Math.round(Math.max(0, Math.min(photo!.height, p.y)))];
  };

  const tap = (e: React.PointerEvent) => {
    if (!marking) return;
    const next = [...taps, at(e)];
    if (next.length < 4) return setTaps(next);
    setTaps([]);
    const corners = counterCorners(next);
    const row = rows.find((r) => r.item.id === marking);
    if (!isConvex(corners) || !row) return setError('Those four points do not make a counter shape. Tap the four corners again.');
    setError(null);
    update({ areas: [...photo!.areas.filter((a) => a.itemId !== marking), { itemId: marking, corners, turn: bestTurn(row.item, corners) }] });
    setMarking(null);
  };

  const cornersOf = (a: PhotoArea) => a.corners.map((c, i): Pt => (drag?.itemId === a.itemId && drag.i === i ? drag.at : c));
  const drop = () => {
    if (!drag) return;
    const a = photo!.areas.find((x) => x.itemId === drag.itemId)!;
    const corners = cornersOf(a);
    if (isConvex(corners)) setArea(a.itemId, { corners });
    setDrag(null);
  };

  const dot = photo ? photo.width / 90 : 0;

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal photo-modal" role="dialog" aria-modal aria-label="Kitchen photo">
        <div className="modal-head">
          <h2>Kitchen photo</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <IconX size={18} />
          </button>
        </div>
        <div className="modal-body">
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => (add(e.target.files?.[0]), (e.target.value = ''))} />
          <div className="stone-actions">
            {photos.length > 1 &&
              photos.map((p) => (
                <button key={p.id} type="button" className={`btn small ${p.id === photo?.id ? 'primary' : ''}`} onClick={() => (setChosen(p.id), setMarking(null), setTaps([]))}>
                  {p.name}
                </button>
              ))}
            <button type="button" className="btn small" onClick={() => file.current?.click()}>
              {photos.length ? '+ Another photo' : 'Add a kitchen photo'}
            </button>
          </div>
          {error && <p className="form-error">{error}</p>}
          {!photo && <p className="slab-help">Add a photo of the client's kitchen, then mark a counter's four corners to see that piece's stone on it.</p>}
          {photo && (
            <div className="photo-layout">
              <div className="photo-stage">
                <p className="slab-help">
                  {marking
                    ? `Tap the four corners of the counter for ${rows.find((r) => r.item.id === marking)?.item.name} (${taps.length} of 4).`
                    : photo.areas.length
                      ? 'Drag a corner to adjust it.'
                      : 'Pick a piece to mark its counter.'}
                </p>
                <div className="photo-frame" style={{ aspectRatio: `${photo.width} / ${photo.height}` }}>
                  <img src={!original && shown?.of.id === photo.id ? shown.url : photo.image} alt="Kitchen with the stone filled in" />
                  <svg
                    ref={svg}
                    viewBox={`0 0 ${photo.width} ${photo.height}`}
                    className={marking ? 'marking' : ''}
                    onPointerDown={tap}
                    onPointerMove={(e) => drag && setDrag({ ...drag, at: at(e) })}
                    onPointerUp={drop}
                    onPointerCancel={() => setDrag(null)}
                  >
                    {!original &&
                      !marking &&
                      photo.areas
                        .filter((a) => rows.some((r) => r.item.id === a.itemId))
                        .map((a) => (
                          <g key={a.itemId}>
                            {drag?.itemId === a.itemId && <polygon points={cornersOf(a).join(' ')} fill="none" stroke="#2f80ed" strokeWidth={dot / 4} />}
                            {cornersOf(a).map((c, i) => (
                              <g
                                key={i}
                                className="corner"
                                onPointerDown={(e) => {
                                  e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId);
                                  setDrag({ itemId: a.itemId, i, at: c });
                                }}
                              >
                                <circle cx={c[0]} cy={c[1]} r={dot * 2.5} fill="transparent" />
                                <circle cx={c[0]} cy={c[1]} r={dot} fill="rgba(47,128,237,.25)" stroke="#2f80ed" strokeWidth={dot / 5} />
                              </g>
                            ))}
                          </g>
                        ))}
                    {taps.map((c, i) => (
                      <circle key={i} cx={c[0]} cy={c[1]} r={dot} fill="#2f80ed" stroke="#fff" strokeWidth={dot / 4} />
                    ))}
                  </svg>
                </div>
              </div>
              <div className="photo-side">
                {!rows.length && <p className="slab-help">No stone pieces are on a slab yet. Place or cut a piece on a slab first.</p>}
                {rows.map(({ item, slab }) => {
                  const area = photo.areas.find((a) => a.itemId === item.id);
                  return (
                    <div key={item.id} className="photo-piece">
                      <span>
                        <strong>{item.name}</strong>
                        <small>{slab!.name}</small>
                      </span>
                      {area && (
                        <>
                          <button type="button" className="btn small" onClick={() => setArea(item.id, { turn: (area.turn + 1) % 4 })}>
                            Turn
                          </button>
                          <button type="button" className="btn small" onClick={() => setArea(item.id, { flip: !area.flip })}>
                            Mirror
                          </button>
                          <button type="button" className="btn small" onClick={() => update({ areas: photo.areas.filter((a) => a.itemId !== item.id) })}>
                            Clear
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className={`btn small ${marking === item.id ? 'primary' : ''}`}
                        onClick={() => (setMarking(marking === item.id ? null : item.id), setTaps([]), setOriginal(false))}
                      >
                        {marking === item.id ? 'Cancel' : area ? 'Re-mark' : 'Mark'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        {photo && (
          <div className="modal-foot">
            <label className="photo-check">
              <input type="checkbox" checked={photo.shading !== false} onChange={(e) => update({ shading: e.target.checked })} /> Keep the photo's shading
            </label>
            {photo.areas.some((a) => doc.items.some((i) => i.hole?.host === a.itemId)) && (
              <label className="photo-check">
                <input type="checkbox" checked={!!photo.through} onChange={(e) => update({ through: e.target.checked })} /> Photo shows through cutouts
              </label>
            )}
            <label className="photo-check">
              <input type="checkbox" checked={photo.onSheet !== false} onChange={(e) => update({ onSheet: e.target.checked })} /> On approval sheet
            </label>
            <label className="photo-check">
              <input type="checkbox" checked={original} onChange={(e) => setOriginal(e.target.checked)} /> Show original
            </label>
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (!window.confirm(`Remove ${photo.name}?`)) return;
                onChange(photos.filter((p) => p.id !== photo.id));
                setMarking(null);
                setTaps([]);
              }}
            >
              Remove photo
            </button>
            <button
              type="button"
              className="btn"
              disabled={shown?.of !== photo}
              onClick={async () => download('kitchen-preview.jpg', await (await fetch(shown!.url)).blob())}
            >
              Save image
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

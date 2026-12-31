import { useEffect, useState } from 'react';
import { renderPhoto } from '../lib/photo';
import { cutRows, outline, sizeText, slabYield } from '../lib/stone';
import { cutoutsOn, edgeGaps, outlineInHost } from '../lib/cutouts';
import { transformPt } from '../lib/geometry';
import type { Doc, FloorPlan, Item, Layout } from '../lib/types';
import { IconX } from './Icons';

const BUSINESS_KEY = 'condo-configure:business';

interface Props {
  doc: Doc;
  plan: FloorPlan;
  items: Item[];
  layout: Layout;
  onClose(): void;
}

/** A printable page the client signs before anything is cut. */
export function ApprovalSheet({ doc, plan, items, layout, onClose }: Props) {
  const [previews, setPreviews] = useState<{ id: string; name: string; url: string }[]>([]);
  useEffect(() => {
    let live = true;
    const ids = new Set(doc.items.map((i) => i.id));
    const wanted = (doc.photos ?? []).filter((p) => p.onSheet !== false && p.areas.some((a) => ids.has(a.itemId)));
    Promise.all(wanted.map(async (p) => ({ id: p.id, name: p.name, url: await renderPhoto(doc, p) }))).then(
      (list) => live && setPreviews(list),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [doc]);
  const [business, setBusiness] = useState(() => localStorage.getItem(BUSINESS_KEY) ?? '');
  const [client, setClient] = useState('');
  const rows = cutRows(items, layout, plan);

  return (
    <div className="modal-backdrop sheet-backdrop">
      <div className="modal sheet-modal" role="dialog" aria-label="Approval sheet">
        <div className="modal-head no-print">
          <h2>Approval sheet</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <IconX size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div className="field-row no-print">
            <label className="field">
              <span>Your business</span>
              <input
                value={business}
                onChange={(e) => {
                  setBusiness(e.target.value);
                  localStorage.setItem(BUSINESS_KEY, e.target.value);
                }}
              />
            </label>
            <label className="field">
              <span>Client / job</span>
              <input value={client} onChange={(e) => setClient(e.target.value)} />
            </label>
          </div>
          <div className="sheet">
            <header>
              <h1>{business || 'Slab layout approval'}</h1>
              <p>
                {client && `${client} · `}
                {layout.name} · {new Date().toLocaleDateString()}
              </p>
            </header>
            {(plan.slabs ?? []).map((s) => {
              const r = s.rect;
              return (
                <figure key={s.id}>
                  <figcaption>
                    {s.name} · {s.dims} · {slabYield(rows, s).percent}% used
                  </figcaption>
                  <svg viewBox={`${r.x} ${r.y} ${r.w} ${r.h}`}>
                    <image href={s.image} x={r.x} y={r.y} width={r.w} height={r.h} preserveAspectRatio="none" />
                    {rows.map((row) => {
                      const p = row.placement;
                      if (!p || row.slab?.id !== s.id) return null;
                      const pts = outline(row.item).map((q) => transformPt(q, p)).join(' ');
                      return (
                        <g key={row.item.id}>
                          <polygon points={pts} fill="none" stroke="#111" strokeWidth={0.9} />
                          <polygon points={pts} fill="none" stroke="#fff" strokeWidth={0.4} />
                          {cutoutsOn(items, row.item.id).map((c) => (
                            <polygon
                              key={c.id}
                              points={outlineInHost(c).map((q) => transformPt(q, p)).join(' ')}
                              fill="rgba(255,255,255,.75)"
                              stroke="#111"
                              strokeWidth={0.6}
                              strokeDasharray="2 1"
                            />
                          ))}
                          <circle cx={p.x} cy={p.y} r={3} fill="#fff" stroke="#111" strokeWidth={0.4} />
                          <text x={p.x} y={p.y} fontSize={3.6} fontWeight={700} textAnchor="middle" dominantBaseline="central">
                            {row.n}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </figure>
              );
            })}
            {previews.map((p) => (
              <figure key={p.id}>
                <figcaption>{p.name} · illustration only, not to scale</figcaption>
                <img className="sheet-photo" src={p.url} alt={p.name} />
              </figure>
            ))}
            <table>
              <thead>
                <tr>
                  <th>No.</th>
                  <th>Piece</th>
                  <th>Size</th>
                  <th>Slab</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.item.id}>
                    <td>{row.n}</td>
                    <td>{row.item.name}</td>
                    <td>
                      {sizeText(row.item)}
                      {cutoutsOn(items, row.item.id).map((c) => (
                        <div key={c.id}>
                          {c.name} {sizeText(c)}: {edgeGaps(c, row.item)}
                        </div>
                      ))}
                    </td>
                    <td>{row.slab?.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="sheet-terms">
              I approve where these pieces are placed on the stone shown. Natural stone varies, and photo color and veining are
              approximate. Sizes must be confirmed by field measurement before cutting.
            </p>
            <div className="sheet-sign">
              <span>Client signature</span>
              <span>Date</span>
            </div>
          </div>
        </div>
        <div className="modal-foot no-print">
          <button type="button" className="btn" onClick={onClose}>
            Back
          </button>
          <button type="button" className="btn primary" onClick={() => window.print()}>
            Print or save as PDF
          </button>
        </div>
      </div>
    </div>
  );
}

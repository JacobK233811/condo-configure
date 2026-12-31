import { download } from '../lib/files';
import type { PieceReport } from '../lib/geometry';
import { blocksCut, cutIssues, cutListCsv, cutRows, rulesOf, sizeText, slabYield, toDxf, type StoneRules } from '../lib/stone';
import { PRESETS, cutoutIssues, isCutout } from '../lib/cutouts';
import type { FloorPlan, Item, Layout } from '../lib/types';
import { LengthInput } from './Controls';
import { IconX } from './Icons';

interface Props {
  plan: FloorPlan;
  items: Item[];
  layout: Layout;
  reports: Map<string, PieceReport>;
  notice: string | null;
  onAddSlab(): void;
  onRemoveSlab(id: string): void;
  onAddPiece(): void;
  onPlace(ids: string[]): void;
  onCut(): void;
  onGlueBack(): void;
  onSelect(id: string): void;
  onRules(r: StoneRules): void;
  onSheet(): void;
  onPhoto(): void;
  onAddCutout(preset: (typeof PRESETS)[number]): void;
  onClose(): void;
}

export function StonePanel(p: Props) {
  const rows = cutRows(p.items, p.layout, p.plan);
  const rules = rulesOf(p.plan);
  const slabs = p.plan.slabs ?? [];
  const waiting = rows.filter((r) => !r.slab);
  const byId = new Map(p.items.map((i) => [i.id, i]));
  const issuesOf = (r: (typeof rows)[number]) =>
    r.item.cut ? cutIssues(r.item, byId, p.plan) : r.slab ? (p.reports.get(r.item.id)?.issues ?? []) : ['Not on a slab yet'];
  const problems = rows.filter((r) => r.slab && issuesOf(r).length);
  const cuttable = rows.filter((r) => !r.item.cut && r.slab && p.reports.get(r.item.id) && !blocksCut(issuesOf(r)));
  const cutCount = rows.filter((r) => r.item.cut).length;
  const stamp = new Date().toISOString().slice(0, 10);
  const openings = p.items.filter(isCutout).map((item) => ({ item, ...cutoutIssues(item, byId) }));
  const ready =
    slabs.length > 0 && rows.length > 0 && !waiting.length && !problems.length && !openings.some((o) => o.item.hole && o.issues.length);

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && p.onClose()}>
      <div className="modal stone" role="dialog" aria-label="Stone layout">
        <div className="modal-head">
          <h2>Stone layout</h2>
          <button type="button" className="icon-btn" onClick={p.onClose} aria-label="Close">
            <IconX size={18} />
          </button>
        </div>
        <div className="modal-body">
          <section className="st-section">
            <h3>Slabs</h3>
            {slabs.map((s) => {
              const y = slabYield(rows, s);
              return (
                <div key={s.id} className="stone-row">
                  <img src={s.image} alt="" />
                  <span>
                    <strong>{s.name}</strong> {s.dims}
                    <br />
                    {y.used.toFixed(1)} of {y.total.toFixed(1)} sq ft used ({y.percent}%), {100 - y.percent}% left over
                  </span>
                  <button type="button" className="link-btn" onClick={() => p.onRemoveSlab(s.id)}>
                    Remove
                  </button>
                </div>
              );
            })}
            <button type="button" className="btn" onClick={p.onAddSlab}>
              Upload stone slab
            </button>
          </section>
          <section className="st-section">
            <h3>Pieces</h3>
            {rows.map((r) => {
              const issues = issuesOf(r);
              return (
                <button key={r.item.id} type="button" className="stone-row piece" onClick={() => p.onSelect(r.item.id)}>
                  <b>{r.n}</b>
                  <span>
                    <strong>{r.item.name}</strong> {sizeText(r.item)}
                    {r.item.cut && ' · cut'}
                    {!!issues.length && <em>{issues.join('. ')}</em>}
                  </span>
                </button>
              );
            })}
            <div className="stone-actions">
              <button type="button" className="btn" onClick={p.onAddPiece}>
                Add piece
              </button>
              <button type="button" className="btn" disabled={!slabs.length || !waiting.length} onClick={() => p.onPlace(waiting.map((r) => r.item.id))}>
                Place {waiting.length || ''} waiting
              </button>
            </div>
            {p.notice && <p className="form-error">{p.notice}</p>}
          </section>
          <section className="st-section">
            <h3>Cutouts</h3>
            <p className="slab-help">Sink, cooktop and faucet openings. Add one, then drag it onto a counter piece.</p>
            {openings.map(({ item, issues, warnings }) => (
              <button key={item.id} type="button" className="stone-row piece" onClick={() => p.onSelect(item.id)}>
                <span>
                  <strong>{item.name}</strong> {sizeText(item)}
                  {item.hole && ` · in ${byId.get(item.hole.host)?.name}`}
                  {!!(issues.length + warnings.length) && <em>{[...issues, ...warnings].join('. ')}</em>}
                </span>
              </button>
            ))}
            <div className="stone-actions">
              {PRESETS.map((c) => (
                <button key={c.name} type="button" className="btn small" onClick={() => p.onAddCutout(c)}>
                  + {c.name.replace(' cutout', '')}
                </button>
              ))}
            </div>
          </section>
          <section className="st-section">
            <h3>Kitchen photo</h3>
            <p className="slab-help">Optional. See a piece's stone on a photo of the client's counter.</p>
            <div className="stone-actions">
              <button type="button" className="btn small" onClick={p.onPhoto}>
                Open kitchen photo
              </button>
            </div>
          </section>
          <section className="st-section">
            <h3>Mock cut</h3>
            <p className="slab-help">
              Cuts the placed pieces out of the slab photo so you can arrange them as a kitchen and judge veins and seams.
              Nothing is permanent.
            </p>
            <div className="stone-actions">
              <button type="button" className="btn primary" disabled={!cuttable.length} onClick={p.onCut}>
                Cut {cuttable.length || ''} {cuttable.length === 1 ? 'piece' : 'pieces'}
              </button>
              {cutCount > 0 && (
                <button type="button" className="btn" onClick={p.onGlueBack}>
                  Glue {cutCount} back
                </button>
              )}
            </div>
          </section>
          <section className="st-section">
            <h3>Cutting rules</h3>
            <div className="field-row">
              <label className="field">
                <span>Saw gap between pieces</span>
                <LengthInput value={rules.gap} allowZero onChange={(gap) => p.onRules({ ...rules, gap })} />
              </label>
              <label className="field">
                <span>Slab edge margin</span>
                <LengthInput value={rules.edge} allowZero onChange={(edge) => p.onRules({ ...rules, edge })} />
              </label>
            </div>
          </section>
        </div>
        <div className="modal-foot">
          {!ready && rows.length > 0 && <span className="stone-hold">Place every piece and clear the warnings (or lower the cutting rules) to export.</span>}
          <button type="button" className="btn" disabled={!rows.length} onClick={() => download(`cut-list-${stamp}.csv`, new Blob([cutListCsv(rows, p.items)], { type: 'text/csv' }))}>
            Cut list (CSV)
          </button>
          <button type="button" className="btn" disabled={!ready} onClick={() => download(`slab-layout-${stamp}.dxf`, new Blob([toDxf(rows, p.plan, p.items)], { type: 'application/dxf' }))}>
            DXF
          </button>
          <button type="button" className="btn" disabled={!ready} onClick={p.onSheet}>
            Approval sheet
          </button>
        </div>
      </div>
    </div>
  );
}

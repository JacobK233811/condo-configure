import { useRef, useState } from 'react';
import { serverExport } from '../lib/cloud';
import type { Doc } from '../lib/types';
import { IconX } from './Icons';

const BUSINESS_KEY = 'condo-configure:business';

/** The approval sheet, built by the server for paid accounts. */
export function ServerSheet({ doc, onClose }: { doc: Doc; onClose(): void }) {
  const [business, setBusiness] = useState(() => localStorage.getItem(BUSINESS_KEY) ?? '');
  const [client, setClient] = useState('');
  const [html, setHtml] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);

  const make = async () => {
    setErr(null);
    localStorage.setItem(BUSINESS_KEY, business);
    try {
      setHtml(await serverExport('sheet', doc, { business, client, date: new Date().toLocaleDateString() }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not make the sheet.');
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal sheet-modal" role="dialog" aria-label="Approval sheet">
        <div className="modal-head">
          <h2>Approval sheet</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <IconX size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div className="field-row">
            <label className="field">
              <span>Your business</span>
              <input value={business} onChange={(e) => setBusiness(e.target.value)} />
            </label>
            <label className="field">
              <span>Client / job</span>
              <input value={client} onChange={(e) => setClient(e.target.value)} />
            </label>
          </div>
          {err && <p className="form-error">{err}</p>}
          {html && <iframe ref={frame} className="sheet-frame" title="Approval sheet preview" sandbox="allow-same-origin allow-modals" srcDoc={html} />}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn" onClick={onClose}>Back</button>
          <button type="button" className="btn" onClick={() => void make()}>{html ? 'Update' : 'Make sheet'}</button>
          {html && (
            <button type="button" className="btn primary" onClick={() => frame.current?.contentWindow?.print()}>Print or save as PDF</button>
          )}
        </div>
      </div>
    </div>
  );
}

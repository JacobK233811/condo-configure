import { useCallback, useEffect, useRef, useState } from 'react';
import App, { type Workspace } from './App';
import { LicenseNote, SignIn } from './components/SignIn';
import { IconX } from './components/Icons';
import * as cloud from './lib/cloud';
import { storageKey } from './lib/edition';
import { emptyDoc, isDoc, uid } from './lib/store';
import type { Doc } from './lib/types';

const DOC = storageKey('condo-configure:v1');
/** What the browser copy belongs to, so unsaved work survives a reload or an expired sign-in. */
const CACHE = storageKey('condo-configure:cache');
const SETTING_KEYS = { business: 'condo-configure:business', view: 'condo-configure:view' } as const;
type Status = 'saved' | 'saving' | 'offline' | 'conflict';
interface Cache { owner: string; job: cloud.JobRef; dirty: boolean }
interface Open { job: cloud.JobRef; turn: number }

const read = <T,>(key: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
};
/** Work saved by the free app in this browser, if it shares this address. */
const deviceWork = () => {
  const d = read<Doc>('condo-configure:v1');
  return d && isDoc(d) && (d.items.length || d.plan?.slabs?.length) ? d : null;
};

export default function ProApp() {
  const [email, setEmail] = useState(cloud.signedInAs);
  /** Signed in, nothing saved, and not invited yet. */
  const [locked, setLocked] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [projects, setProjects] = useState<cloud.JobSummary[]>([]);
  const [dialog, setDialog] = useState(false);
  const [status, setStatus] = useState<Status>('saved');
  const [error, setError] = useState<string | null>(null);
  // The saver lives outside React state: it must see the latest values from timers.
  const s = useRef({ job: null as cloud.JobRef | null, saved: '', pending: null as Doc | null, busy: false, timer: 0, turn: 0, email: '' });
  s.current.email = email ?? '';

  const fail = useCallback((e: unknown) => {
    setError(e instanceof Error ? e.message : 'Could not reach the server.');
    if (!cloud.signedInAs()) {
      setEmail(null);
      setOpen(null);
    }
  }, []);

  const remember = (dirty: boolean) =>
    localStorage.setItem(CACHE, JSON.stringify({ owner: s.current.email, job: s.current.job!, dirty } satisfies Cache));

  const flush = useCallback(async () => {
    const w = s.current;
    window.clearTimeout(w.timer);
    if (w.busy || !w.pending || !w.job) return;
    w.busy = true;
    const doc = w.pending;
    const target = w.job;
    setStatus('saving');
    try {
      const job = await cloud.saveJob(doc, target);
      if (w.job?.id === job.id) {
        w.job = job;
        w.saved = JSON.stringify(doc);
        if (w.pending === doc) w.pending = null;
        remember(!!w.pending);
        setError(null);
        setStatus(w.pending ? 'saving' : 'saved');
      }
    } catch (e) {
      if (e instanceof Error && /saved somewhere else/.test(e.message)) {
        setStatus('conflict');
        setDialog(true);
      } else {
        setStatus('offline');
        w.timer = window.setTimeout(() => void flush(), 15_000);
      }
      fail(e);
      return;
    } finally {
      w.busy = false;
    }
    if (w.pending) w.timer = window.setTimeout(() => void flush(), 500);
  }, [fail]);

  const onDoc = useCallback(
    (doc: Doc) => {
      const w = s.current;
      if (JSON.stringify(doc) === w.saved && !w.pending) return;
      w.pending = doc;
      remember(true);
      setStatus((x) => (x === 'conflict' ? x : 'saving'));
      window.clearTimeout(w.timer);
      w.timer = window.setTimeout(() => void flush(), 1500);
    },
    [flush],
  );

  /** Puts a document on screen as this project. */
  const show = useCallback((job: cloud.JobRef, doc: Doc, unsaved = false) => {
    const w = s.current;
    window.clearTimeout(w.timer);
    w.job = job;
    w.saved = unsaved ? '' : JSON.stringify(doc);
    w.pending = null;
    localStorage.setItem(DOC, JSON.stringify(doc));
    remember(unsaved);
    setOpen({ job, turn: ++w.turn });
    setStatus(unsaved ? 'saving' : 'saved');
  }, []);

  const list = useCallback(async () => {
    const jobs = await cloud.listJobs();
    setProjects(jobs);
    return jobs;
  }, []);

  const openProject = useCallback(
    async (id: string) => {
      const r = await cloud.openJob(id);
      show(r.job, r.doc);
      const settings = await cloud.getSettings();
      await cloud.putSettings({ ...settings, lastProjectId: id });
    },
    [show],
  );

  const create = useCallback(
    async (name: string, doc: Doc) => {
      const job = await cloud.saveJob(doc, { id: uid('job'), name, rev: 0 });
      show(job, doc);
      await cloud.putSettings({ ...(await cloud.getSettings()), lastProjectId: job.id });
      await list();
    },
    [show, list],
  );

  // After sign-in: load the account's settings and the project last worked on.
  const loading = useRef(false);
  useEffect(() => {
    if (!email || open || loading.current) return;
    loading.current = true;
    (async () => {
      const [settings, jobs] = [await cloud.getSettings(), await list()];
      for (const [name, key] of Object.entries(SETTING_KEYS)) {
        const v = settings[name as keyof typeof SETTING_KEYS];
        if (v !== undefined) localStorage.setItem(key, v);
      }
      if (!jobs.length && (await cloud.getPlan()) !== 'paid') {
        setLocked(true);
        return;
      }
      const cache = read<Cache>(CACHE);
      const local = read<Doc>(DOC);
      if (cache?.dirty && cache.owner === email && local && isDoc(local)) {
        // Changes that never reached the server. Keep them, as a copy if the project has moved on.
        const same = jobs.find((j) => j.id === cache.job.id && j.rev === cache.job.rev);
        if (same) {
          show(cache.job, local, true);
          onDoc(local);
        } else await create(`${cache.job.name} (unsaved copy)`, local);
        return;
      }
      const last = jobs.find((j) => j.id === settings.lastProjectId) ?? jobs[0];
      if (last) await openProject(last.id);
      else {
        await create('My first project', emptyDoc());
        setDialog(true);
      }
    })()
      .catch(fail)
      .finally(() => (loading.current = false));
  }, [email, open, list, show, onDoc, create, openProject, fail]);

  // Coming back to the tab: pick up what another device saved, and sync settings.
  useEffect(() => {
    if (!open) return;
    const settings = async () => {
      const cur = await cloud.getSettings();
      const next = { ...cur };
      for (const [name, key] of Object.entries(SETTING_KEYS)) next[name as keyof typeof SETTING_KEYS] = localStorage.getItem(key) ?? undefined;
      if (JSON.stringify(next) !== JSON.stringify(cur)) await cloud.putSettings(next);
    };
    const back = () => {
      const w = s.current;
      if (document.visibilityState !== 'visible') return void settings().catch(() => {});
      if (w.pending || w.busy || !w.job) return;
      list()
        .then((jobs) => {
          const theirs = jobs.find((j) => j.id === w.job?.id);
          if (theirs && theirs.rev > w.job!.rev && !w.pending) return openProject(theirs.id);
        })
        .catch(() => {});
    };
    const leaving = (e: BeforeUnloadEvent) => s.current.pending && e.preventDefault();
    const every = window.setInterval(() => void settings().catch(() => {}), 20_000);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('beforeunload', leaving);
    return () => {
      window.clearInterval(every);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('beforeunload', leaving);
    };
  }, [open, list, openProject]);

  if (!email) return <SignIn onSignedIn={(who) => (setError(null), setEmail(who))} note={error} />;
  if (locked)
    return (
      <div className="modal-backdrop gate">
        <div className="modal signin" role="dialog" aria-label="Invite needed">
          <div className="modal-head">
            <h2>Condo Configure · Invite needed</h2>
          </div>
          <div className="modal-body">
            <p>Your account was created, but it hasn't been invited yet.</p>
            <LicenseNote />
            <p className="slab-help">{email}</p>
            <button type="button" className="btn primary wide" onClick={() => location.reload()}>
              I've been invited, try again
            </button>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                cloud.signOut();
                setLocked(false);
                setError(null);
                setEmail(null);
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  if (!open)
    return (
      <div className="modal-backdrop gate">
        <div className="modal signin">
          <div className="modal-body">
            <p>{error ?? 'Loading your workspace…'}</p>
            {error && (
              <button type="button" className="btn" onClick={() => location.reload()}>
                Try again
              </button>
            )}
          </div>
        </div>
      </div>
    );

  const workspace: Workspace = {
    chip:
      status === 'saved'
        ? { tone: 'ok', label: 'Saved', title: `${open.job.name}: saved to your account` }
        : status === 'saving'
          ? { tone: 'muted', label: 'Saving…', title: open.job.name }
          : status === 'offline'
            ? { tone: 'bad', label: 'Not saved', title: 'Will keep trying. Your changes stay in this browser.' }
            : { tone: 'warn', label: 'Changed elsewhere', title: 'Choose which version to keep' },
    onDoc,
    open: () => {
      setDialog(true);
      list().catch(fail);
    },
  };
  const run = (fn: () => Promise<unknown>) => {
    setError(null);
    fn().catch(fail);
  };
  /** Saves what's pending before the screen changes. */
  const settle = async () => {
    await flush();
    if (s.current.pending) throw new Error('Your last changes are not saved yet. Wait a moment and try again.');
  };
  const ask = (label: string, value: string) => window.prompt(label, value)?.trim().slice(0, 120);
  const here = deviceWork();

  return (
    <>
      <App key={`${open.job.id}:${open.turn}`} workspace={workspace} />
      {dialog && (
        <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && setDialog(false)}>
          <div className="modal" role="dialog" aria-label="Projects and account">
            <div className="modal-head">
              <h2>Projects</h2>
              <button type="button" className="icon-btn" onClick={() => setDialog(false)} aria-label="Close">
                <IconX size={18} />
              </button>
            </div>
            <div className="modal-body">
              <p className="slab-help">
                {email} ·{' '}
                <button
                  type="button"
                  className="link-btn"
                  onClick={() =>
                    run(async () => {
                      await flush();
                      if (s.current.pending && !window.confirm('Your last changes are not saved. Sign out and lose them?')) return;
                      window.clearTimeout(s.current.timer);
                      s.current.pending = null;
                      localStorage.removeItem(DOC);
                      localStorage.removeItem(CACHE);
                      cloud.signOut();
                      setDialog(false);
                      setOpen(null);
                      setEmail(null);
                    })
                  }
                >
                  Sign out
                </button>
              </p>
              {status === 'conflict' && (
                <div className="stone-actions">
                  <button type="button" className="btn" onClick={() => run(async () => (await openProject(open.job.id), setDialog(false)))}>
                    Load the other version
                  </button>
                  <button type="button" className="btn primary" onClick={() => run(async () => (await create(`${open.job.name} (my copy)`, s.current.pending ?? read<Doc>(DOC)!), setDialog(false)))}>
                    Keep mine as a copy
                  </button>
                </div>
              )}
              {projects.map((j) => (
                <div key={j.id} className="project-row">
                  <span>
                    <b>{j.name}</b>
                    {j.id === open.job.id && ' (open)'}
                    <br />
                    <small>{new Date(j.updatedAt).toLocaleString()}</small>
                  </span>
                  {j.id !== open.job.id && (
                    <>
                      <button type="button" className="btn small" onClick={() => run(async () => (await settle(), await openProject(j.id), setDialog(false)))}>
                        Open
                      </button>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => window.confirm(`Delete "${j.name}"?`) && run(async () => (await cloud.deleteJob(j.id), await list()))}
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
              ))}
              <div className="stone-actions">
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    const name = ask('Name the new project', 'New project');
                    if (name) run(async () => (await settle(), await create(name, emptyDoc()), setDialog(false)));
                  }}
                >
                  New project
                </button>
                {here && (
                  <button type="button" className="btn" onClick={() => run(async () => (await settle(), await create('From this browser', here), setDialog(false)))}>
                    Bring in work saved in this browser
                  </button>
                )}
              </div>
              <p className="slab-help">Have a backup file? Start a new project, then use Restore from backup in the menu.</p>
              {error && <p className="form-error">{error}</p>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

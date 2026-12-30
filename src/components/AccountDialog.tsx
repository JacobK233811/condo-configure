import { useCallback, useEffect, useRef, useState } from 'react';
import * as cloud from '../lib/cloud';
import { uid } from '../lib/store';
import type { Doc } from '../lib/types';
import { IconX } from './Icons';

interface Props {
  doc: Doc;
  job: cloud.JobRef | null;
  onJob(job: cloud.JobRef | null): void;
  onOpenDoc(doc: Doc): void;
  onClose(): void;
}
type Step = 'in' | 'up' | 'confirm' | 'forgot' | 'reset';

export function AccountDialog({ doc, job, onJob, onOpenDoc, onClose }: Props) {
  const [email, setEmail] = useState(cloud.signedInAs() ?? '');
  const [signedIn, setSignedIn] = useState(!!cloud.signedInAs());
  const [step, setStep] = useState<Step>('in');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState(job?.name ?? '');
  const [jobs, setJobs] = useState<cloud.JobSummary[] | null>(null);
  const [plan, setPlan] = useState<'free' | 'paid' | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const working = useRef(false);

  const run = useCallback(async (fn: () => Promise<unknown>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Something went wrong.');
      setSignedIn(!!cloud.signedInAs());
    } finally {
      working.current = false;
      setBusy(false);
    }
  }, []);

  const refresh = async () => {
    setPlan((await cloud.account()).plan);
    setJobs(await cloud.listJobs());
  };
  useEffect(() => {
    if (signedIn) void run(refresh);
  }, [signedIn, run]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (step === 'up') {
        await cloud.signUp(email, password);
        setStep('confirm');
        setMsg('Check your email for a code.');
      } else if (step === 'forgot') {
        await cloud.forgotPassword(email);
        setPassword('');
        setStep('reset');
        setMsg('If that account exists, a code is on its way.');
      } else {
        if (step === 'confirm') await cloud.confirmSignUp(email, code);
        if (step === 'reset') await cloud.resetPassword(email, code, password);
        await cloud.signIn(email, password);
        setSignedIn(true);
      }
    });
  };

  const save = (target: cloud.JobRef) =>
    run(async () => {
      onJob(await cloud.saveJob(doc, target));
      setJobs(await cloud.listJobs());
      setMsg('Saved.');
    });

  const title = { in: 'Sign in', up: 'Create account', confirm: 'Confirm your email', forgot: 'Reset password', reset: 'Choose a new password' }[step];

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal stone" role="dialog" aria-label="Account and saved jobs">
        <div className="modal-head">
          <h2>{signedIn ? 'Saved jobs' : title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <IconX size={18} />
          </button>
        </div>
        <div className="modal-body">
          {!signedIn ? (
            <form onSubmit={submit} className="account-form">
              <label className="field">
                <span>Email</span>
                <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value.trim())} />
              </label>
              {(step === 'confirm' || step === 'reset') && (
                <label className="field">
                  <span>Code from the email</span>
                  <input required inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.trim())} />
                </label>
              )}
              {step !== 'forgot' && (
                <label className="field">
                  <span>{step === 'reset' ? 'New password' : 'Password'}</span>
                  <input type="password" required minLength={step === 'in' ? undefined : 10} autoComplete={step === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
                </label>
              )}
              <button type="submit" className="btn primary wide" disabled={busy}>
                {busy ? 'One moment…' : step === 'forgot' ? 'Email me a code' : step === 'up' ? 'Create account' : 'Sign in'}
              </button>
              <p className="slab-help">
                {step === 'in' ? (
                  <>
                    <button type="button" className="link-btn" onClick={() => setStep('up')}>Create an account</button>{' · '}
                    <button type="button" className="link-btn" onClick={() => setStep('forgot')}>Forgot password</button>
                  </>
                ) : (
                  <button type="button" className="link-btn" onClick={() => setStep('in')}>Back to sign in</button>
                )}
              </p>
            </form>
          ) : (
            <>
              <p className="slab-help">
                {cloud.signedInAs()}{plan && ` · ${plan} plan`}{' · '}
                <button type="button" className="link-btn" onClick={() => { cloud.signOut(); setSignedIn(false); setJobs(null); onJob(null); }}>Sign out</button>
              </p>
              {plan === 'free' && <p className="slab-help">Laying out stone is free. Saving jobs and exporting need a paid plan.</p>}
              <label className="field">
                <span>Job name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Smith kitchen" />
              </label>
              <div className="stone-actions">
                {job && (
                  <button type="button" className="btn primary" disabled={busy || plan !== 'paid' || !name.trim()} onClick={() => save({ ...job, name })}>
                    Save
                  </button>
                )}
                <button type="button" className={`btn ${job ? '' : 'primary'}`} disabled={busy || plan !== 'paid' || !name.trim()} onClick={() => save({ id: uid('job'), name, rev: 0 })}>
                  Save as new job
                </button>
              </div>
              {jobs?.length === 0 && <p className="slab-help">No saved jobs yet.</p>}
              {jobs?.map((j) => (
                <div key={j.id} className="stone-row">
                  <span>
                    <b>{j.name}</b>
                    {j.id === job?.id && ' (open)'}
                    <br />
                    {new Date(j.updatedAt).toLocaleString()}
                  </span>
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy}
                    onClick={() =>
                      confirm(`Open "${j.name}"? It replaces what's on screen. Save that first if you need it.`) &&
                      run(async () => {
                        const opened = await cloud.openJob(j.id);
                        onOpenDoc(opened.doc);
                        onJob(opened.job);
                        onClose();
                      })
                    }
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    className="link-btn"
                    disabled={busy}
                    onClick={() =>
                      confirm(`Delete "${j.name}" from your saved jobs?`) &&
                      run(async () => {
                        await cloud.deleteJob(j.id);
                        if (j.id === job?.id) onJob(null);
                        await refresh();
                      })
                    }
                  >
                    Delete
                  </button>
                </div>
              ))}
            </>
          )}
          {msg && <p className="form-error" role="status">{msg}</p>}
        </div>
      </div>
    </div>
  );
}

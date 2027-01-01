import { useState } from 'react';
import * as cloud from '../lib/cloud';

type Step = 'in' | 'up' | 'confirm' | 'forgot' | 'reset';
const TITLE = { in: 'Sign in', up: 'Create account', confirm: 'Confirm your email', forgot: 'Reset password', reset: 'Choose a new password' };

/** Said at sign-in, at sign-up and to an account that hasn't been invited. */
export function LicenseNote() {
  return (
    <p className="slab-help">
      Pro needs a paid commercial license and an invite.{' '}
      <a href="https://github.com/JacobK233811/condo-configure/issues/new" target="_blank" rel="noreferrer">
        Ask for one with a GitHub issue
      </a>
      .
    </p>
  );
}

export function SignIn({ onSignedIn, note }: { onSignedIn(email: string): void; note?: string | null }) {
  const [email, setEmail] = useState('');
  const [step, setStep] = useState<Step>('in');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(note ?? null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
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
        onSignedIn(email);
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop gate">
      <div className="modal signin" role="dialog" aria-label="Sign in">
        <div className="modal-head">
          <h2>Condo Configure · {TITLE[step]}</h2>
        </div>
        <div className="modal-body">
          <LicenseNote />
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
          {msg && <p className="form-error" role="status">{msg}</p>}
        </div>
      </div>
    </div>
  );
}

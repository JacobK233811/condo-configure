// Sign-in and saved jobs, Pro only. The build also needs VITE_API_URL and VITE_COGNITO_CLIENT_ID.
import { PRO } from './edition';
import type { Doc } from './types';

const env = import.meta.env;
const API = env.VITE_API_URL as string | undefined;
const CLIENT = env.VITE_COGNITO_CLIENT_ID as string | undefined;
const COGNITO = (env.VITE_COGNITO_URL as string | undefined) ?? `https://cognito-idp.${env.VITE_AWS_REGION ?? 'us-east-1'}.amazonaws.com/`;
export const cloudEnabled = PRO && !!API && !!CLIENT;

const KEY = 'condo-configure:session';
interface Session { email: string; token: string; refresh: string; expires: number }
export interface JobSummary { id: string; name: string; rev: number; updatedAt: string }
export interface JobRef { id: string; name: string; rev: number }

const session = (): Session | null => JSON.parse(localStorage.getItem(KEY) ?? 'null');
export const signedInAs = () => session()?.email ?? null;
export const signOut = () => localStorage.removeItem(KEY);

async function cognito(op: string, body: object) {
  const res = await fetch(COGNITO, {
    method: 'POST',
    headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': `AWSCognitoIdentityProviderService.${op}` },
    body: JSON.stringify({ ClientId: CLIENT, ...body }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message ?? 'Sign-in failed.');
  return data;
}

export const signUp = (email: string, password: string) =>
  cognito('SignUp', { Username: email, Password: password, UserAttributes: [{ Name: 'email', Value: email }] });
export const confirmSignUp = (email: string, code: string) => cognito('ConfirmSignUp', { Username: email, ConfirmationCode: code });
export const forgotPassword = (email: string) => cognito('ForgotPassword', { Username: email });
export const resetPassword = (email: string, code: string, password: string) =>
  cognito('ConfirmForgotPassword', { Username: email, ConfirmationCode: code, Password: password });

export async function signIn(email: string, password: string) {
  const r = (await cognito('InitiateAuth', { AuthFlow: 'USER_PASSWORD_AUTH', AuthParameters: { USERNAME: email, PASSWORD: password } })).AuthenticationResult;
  localStorage.setItem(KEY, JSON.stringify({ email, token: r.IdToken, refresh: r.RefreshToken, expires: Date.now() + r.ExpiresIn * 1000 }));
}

async function token() {
  const s = session();
  if (!s) throw new Error('Sign in first.');
  if (Date.now() < s.expires - 60_000) return s.token;
  try {
    const r = (await cognito('InitiateAuth', { AuthFlow: 'REFRESH_TOKEN_AUTH', AuthParameters: { REFRESH_TOKEN: s.refresh } })).AuthenticationResult;
    localStorage.setItem(KEY, JSON.stringify({ ...s, token: r.IdToken, expires: Date.now() + r.ExpiresIn * 1000 }));
    return r.IdToken as string;
  } catch {
    signOut();
    throw new Error('Your sign-in expired. Sign in again.');
  }
}

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers = { authorization: `Bearer ${await token()}`, 'content-type': 'application/json' };
  // A dropped or refused connection surfaces as the browser's own "Load failed"; say it plainly.
  const res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }).catch(() => {
    throw new Error('Could not reach the server. Check your connection and try again.');
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? 'Could not reach the server.');
  return data as T;
}

export const getPlan = async () => (await api<{ plan: string }>('GET', '/me')).plan;
export const listJobs = async () => (await api<{ jobs: JobSummary[] }>('GET', '/jobs')).jobs;
export const deleteJob = (id: string) => api('DELETE', `/jobs/${id}`);

/** Caps a photo at 2400 px and re-encodes it as JPEG, keeping the original unless that saves at least 10%. */
export async function compressImage(dataUrl: string): Promise<Blob> {
  const original = await (await fetch(dataUrl)).blob();
  if (original.type === 'image/svg+xml' || original.type === 'image/gif') return original;
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  const small = await new Promise<Blob>((done) => c.toBlob((b) => done(b!), 'image/jpeg', 0.8));
  return small.size < original.size * 0.9 ? small : original;
}

const walk = (v: unknown, f: (s: string) => string): unknown =>
  typeof v === 'string' ? f(v)
  : Array.isArray(v) ? v.map((x) => walk(x, f))
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, f)]))
  : v;

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (n) => n.toString(16).padStart(2, '0')).join('');

const compressed = new Map<string, Blob>();

/** Swaps every embedded image for a reference to its compressed copy. */
async function pack(doc: Doc) {
  const found = new Set<string>();
  walk(doc, (s) => (s.startsWith('data:image/') && found.add(s), s));
  const refs = new Map<string, string>();
  const assets = new Map<string, Blob>();
  for (const url of found) {
    const blob = compressed.get(url) ?? (await compressImage(url));
    compressed.set(url, blob);
    const sha = hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
    refs.set(url, `asset:${sha}`);
    assets.set(sha, blob);
  }
  return { doc: walk(doc, (s) => refs.get(s) ?? s) as Doc, assets };
}

export async function saveJob(doc: Doc, job: JobRef): Promise<JobRef> {
  const packed = await pack(doc);
  const list = [...packed.assets].map(([sha, b]) => ({ sha, size: b.size, type: b.type }));
  if (list.length) {
    const { uploads } = await api<{ uploads: Record<string, string> }>('POST', '/assets', { assets: list });
    for (const [sha, url] of Object.entries(uploads)) {
      const blob = packed.assets.get(sha)!;
      const res = await fetch(url, { method: 'PUT', headers: { 'content-type': blob.type }, body: blob });
      if (!res.ok) throw new Error('A photo did not upload. Try again.');
    }
  }
  return api<JobRef>('PUT', `/jobs/${job.id}`, { name: job.name, rev: job.rev, doc: packed.doc });
}

export async function openJob(id: string): Promise<{ doc: Doc; job: JobRef }> {
  const r = await api<JobRef & { doc: Doc; assets: Record<string, string> }>('GET', `/jobs/${id}`);
  const urls = new Map<string, string>();
  for (const [sha, url] of Object.entries(r.assets)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('A photo in this job could not be loaded.');
    const blob = await res.blob();
    urls.set(`asset:${sha}`, await new Promise<string>((done) => {
      const fr = new FileReader();
      // S3 keeps the upload's content type; the local test server does not, so default to JPEG.
      fr.onload = () => done((fr.result as string).replace(/^data:(application\/octet-stream)?;/, 'data:image/jpeg;'));
      fr.readAsDataURL(blob);
    }));
  }
  return { doc: walk(r.doc, (s) => urls.get(s) ?? s) as Doc, job: { id: r.id, name: r.name, rev: r.rev } };
}

export interface Settings {
  lastProjectId?: string;
  business?: string;
  view?: string;
}
export const getSettings = async () => (await api<{ settings: Settings }>('GET', '/settings')).settings;
export const putSettings = (settings: Settings) => api('PUT', '/settings', { settings });

// The free app's front door. One shared passcode, checked here; nothing about the user is stored.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export interface Gate {
  /** Secret path such as /free-7k2m, no trailing slash. Set at deploy time, never committed. */
  path: string;
  /** `scrypt$<salt>$<hash>`, from hashPasscode. */
  hash: string;
  /** Signs session cookies. */
  secret: string;
  /** Returns a built app file, or undefined. */
  file(name: string): Buffer | undefined;
  now?: () => number;
}
export interface Req { method: string; path: string; cookie?: string; body?: string }
export interface Res { status: number; headers: Record<string, string>; body: Buffer | string; cookie?: string }

const COOKIE = 'cc_free';
/** The cookie also goes when the browser closes; this caps a browser that stays open. */
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

export function hashPasscode(passcode: string, salt = randomBytes(16).toString('hex')) {
  return `scrypt$${salt}$${scryptSync(passcode, salt, 32).toString('hex')}`;
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function checkPasscode(passcode: string, hash: string) {
  const [, salt] = hash.split('$');
  return !!salt && passcode.length <= 200 && same(hashPasscode(passcode, salt), hash);
}

// The hash is part of the key, so changing the passcode ends every open session.
const sign = (g: Gate, expires: number) => createHmac('sha256', g.secret + g.hash).update(String(expires)).digest('hex');

function signedIn(g: Gate, cookie = '') {
  const token = cookie.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const [expires, mac] = (token ?? '').split('.');
  return !!mac && Number(expires) > (g.now ?? Date.now)() && same(mac, sign(g, Number(expires)));
}

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', ico: 'image/x-icon', json: 'application/json', woff2: 'font/woff2',
};
const HEADERS = {
  'x-robots-tag': 'noindex, nofollow, noarchive',
  'cache-control': 'no-store',
  // Keeps the secret path out of other sites' logs when the app links or calls out.
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
};
const NOINDEX = '<meta name="robots" content="noindex, nofollow">';
const res = (status: number, body: Buffer | string = '', headers: Record<string, string> = {}): Res => ({
  status, body, headers: { ...HEADERS, 'content-type': 'text/plain; charset=utf-8', ...headers },
});
const page = (status: number, body: Buffer | string) => res(status, body, { 'content-type': TYPES.html });

const gatePage = (wrong: boolean) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${NOINDEX}<title>Passcode</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1f2a3a;font:15px system-ui,sans-serif;color:#222}form{background:#fffaf0;border-radius:16px;padding:24px;width:min(320px,calc(100vw - 48px));display:grid;gap:12px}h1{margin:0;font-size:18px}input,button{font:inherit;padding:10px 12px;border-radius:10px;border:1px solid #cbbfa6}button{background:#f2b134;border:0;font-weight:700}p{margin:0;color:#b3261e;font-size:13px}</style></head>
<body><form method="post" action="unlock"><h1>Enter the passcode</h1><input type="password" name="passcode" required autofocus autocomplete="current-password" aria-label="Passcode">${wrong ? '<p role="alert">That passcode is not right.</p>' : ''}<button>Open</button></form></body></html>`;

export function handle(g: Gate, req: Req): Res {
  if (req.path === g.path) return res(308, '', { location: `${g.path}/` });
  if (!req.path.startsWith(`${g.path}/`)) return res(404, 'Not found');
  const name = req.path.slice(g.path.length + 1) || 'index.html';

  if (name === 'unlock' && req.method === 'POST') {
    if (!checkPasscode(new URLSearchParams(req.body ?? '').get('passcode') ?? '', g.hash)) return page(401, gatePage(true));
    const expires = (g.now ?? Date.now)() + MAX_AGE_MS;
    // No Max-Age or Expires: the browser drops it when the session ends.
    return { ...res(303, '', { location: `${g.path}/` }), cookie: `${COOKIE}=${expires}.${sign(g, expires)}; Path=${g.path}/; HttpOnly; Secure; SameSite=Lax` };
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return res(405, 'Method not allowed');
  if (!signedIn(g, req.cookie)) return name === 'index.html' ? page(200, gatePage(false)) : res(401, 'Passcode needed');

  // Only plain names from the build: no dot segments, no hidden files.
  const file = /^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(name) ? g.file(name) : undefined;
  if (!file) return res(404, 'Not found');
  if (name === 'index.html') return page(200, file.toString().replace('<head>', `<head>${NOINDEX}`));
  return res(200, file, { 'content-type': TYPES[name.split('.').pop()!] ?? 'application/octet-stream' });
}

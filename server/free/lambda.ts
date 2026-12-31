import { readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { handle, type Gate } from './gate';

const root = resolve(__dirname, 'site');
const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is not set`);
  return v;
};
const gate = (): Gate => ({
  path: env('APP_PATH'),
  hash: env('PASSCODE_HASH'),
  secret: env('SESSION_SECRET'),
  file(name) {
    const full = join(root, name);
    if (!full.startsWith(root + sep)) return undefined;
    try { return readFileSync(full); } catch { return undefined; }
  },
});

export async function handler(event: any) {
  const out = handle(gate(), {
    method: event.requestContext.http.method,
    path: event.rawPath,
    cookie: (event.cookies ?? []).join('; '),
    body: event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body,
  });
  const binary = Buffer.isBuffer(out.body);
  return {
    statusCode: out.status,
    headers: out.headers,
    cookies: out.cookie ? [out.cookie] : undefined,
    body: binary ? (out.body as Buffer).toString('base64') : out.body,
    isBase64Encoded: binary,
  };
}

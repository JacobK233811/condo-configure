// Runs the gate on this machine, serving ../dist. Not for deployment.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { handle, hashPasscode, type Gate } from './gate';

const root = resolve(process.env.SITE ?? 'dist');
const port = Number(process.env.PORT ?? 4700);
const gate: Gate = {
  path: process.env.APP_PATH ?? '/free-local',
  hash: hashPasscode(process.env.PASSCODE ?? 'local-test'),
  secret: 'local',
  file(name) { try { return readFileSync(resolve(root, name)); } catch { return undefined; } },
};

http.createServer(async (req, out) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const r = handle(gate, { method: req.method!, path: req.url!.split('?')[0], cookie: req.headers.cookie, body: Buffer.concat(chunks).toString() });
  out.writeHead(r.status, { ...r.headers, ...(r.cookie ? { 'set-cookie': r.cookie } : {}) });
  out.end(r.body);
}).listen(port, () => console.log(`http://localhost:${port}${gate.path}/`));

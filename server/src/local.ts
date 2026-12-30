// Local stand-in for Cognito, DynamoDB and S3, for testing without an AWS account. Not for deployment.
import http from 'node:http';
import { createApi, type Row, type Store } from './api';

export function memoryStore(base: string) {
  const rows = new Map<string, Row>();
  const files = new Map<string, Buffer>();
  const k = (pk: string, sk: string) => `${pk}|${sk}`;
  const url = (key: string) => `${base}/files/${encodeURIComponent(key)}`;
  const store: Store = {
    get: async (pk, sk) => rows.get(k(pk, sk)),
    query: async (pk, prefix) => [...rows.values()].filter((r) => r.pk === pk && r.sk.startsWith(prefix)),
    put: async (row, rev) => {
      const cur = rows.get(k(row.pk, row.sk));
      if (rev ? cur?.rev !== rev : cur) return false;
      rows.set(k(row.pk, row.sk), row);
      return true;
    },
    delete: async (pk, sk) => void rows.delete(k(pk, sk)),
    hasFile: async (key) => files.has(key),
    uploadUrl: async (key) => url(key),
    downloadUrl: async (key) => url(key),
    putText: async (key, body) => void files.set(key, Buffer.from(body)),
    getText: async (key) => files.get(key)!.toString(),
  };
  return { store, rows, files };
}

if (process.argv[2] === 'serve') {
  const port = 4600;
  const { store, files } = memoryStore(`http://localhost:${port}`);
  const api = createApi(store, (process.env.DEFAULT_PLAN as 'free' | 'paid') ?? 'paid');
  const users = new Map<string, { password: string; confirmed: boolean }>();
  http.createServer(async (req, res) => {
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', '*');
    res.setHeader('access-control-allow-methods', 'GET,PUT,POST,DELETE');
    if (req.method === 'OPTIONS') return void res.end();
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks);
    const send = (status: number, data: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.url!.startsWith('/files/')) {
      const key = decodeURIComponent(req.url!.slice(7));
      if (req.method === 'PUT') { files.set(key, body); return send(200, {}); }
      return files.has(key) ? void res.end(files.get(key)) : send(404, {});
    }
    if (req.url === '/cognito') {
      const op = String(req.headers['x-amz-target']).split('.')[1];
      const p = JSON.parse(body.toString());
      const u = users.get(p.Username ?? p.AuthParameters?.USERNAME);
      const fail = (type: string, message: string) => send(400, { __type: type, message });
      const tokens = (name: string) => send(200, { AuthenticationResult: { IdToken: `dev.${name}`, RefreshToken: `dev.${name}`, ExpiresIn: 3600 } });
      if (op === 'SignUp') { if (u) return fail('UsernameExistsException', 'An account with that email already exists.'); users.set(p.Username, { password: p.Password, confirmed: false }); return send(200, {}); }
      if (op === 'ConfirmSignUp') { if (p.ConfirmationCode !== '123456') return fail('CodeMismatchException', 'Wrong code.'); u!.confirmed = true; return send(200, {}); }
      if (op === 'ForgotPassword') return send(200, {});
      if (op === 'ConfirmForgotPassword') { if (p.ConfirmationCode !== '123456') return fail('CodeMismatchException', 'Wrong code.'); u!.password = p.Password; return send(200, {}); }
      if (p.AuthFlow === 'REFRESH_TOKEN_AUTH') return tokens(p.AuthParameters.REFRESH_TOKEN.slice(4));
      if (!u || u.password !== p.AuthParameters.PASSWORD) return fail('NotAuthorizedException', 'Incorrect email or password.');
      if (!u.confirmed) return fail('UserNotConfirmedException', 'Confirm your email first.');
      return tokens(p.AuthParameters.USERNAME);
    }
    const userId = String(req.headers.authorization ?? '').replace(/^Bearer dev\./, '').replace(/[^\w.@-]/g, '');
    const out = await api({ method: req.method!, path: req.url!, userId, body: body.toString() });
    send(out.status, out.body);
  }).listen(port, () => console.log(`fake AWS on http://localhost:${port}`));
}

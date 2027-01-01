// Routes for an account's workspace: projects, photos and settings. Storage is passed in so tests need no AWS.
export type Row = { pk: string; sk: string } & Record<string, unknown>;
export interface Store {
  get(pk: string, sk: string): Promise<Row | undefined>;
  query(pk: string, prefix: string): Promise<Row[]>;
  /** Writes only if the stored rev equals `rev` (0 means the row must not exist). */
  put(row: Row, rev: number): Promise<boolean>;
  delete(pk: string, sk: string): Promise<void>;
  hasFile(key: string): Promise<boolean>;
  uploadUrl(key: string, size: number, type: string): Promise<string>;
  downloadUrl(key: string): Promise<string>;
  putText(key: string, body: string): Promise<void>;
  getText(key: string): Promise<string>;
}
export interface Request { method: string; path: string; userId: string; body?: string }
export interface Response { status: number; body: unknown }

const MAX_ASSET = 15 * 1024 * 1024;
const MAX_JOBS = 200;
const INLINE = 300 * 1024; // DynamoDB items cap at 400 KB.
const SHA = /^[0-9a-f]{64}$/;
const ID = /^[a-z0-9-]{8,64}$/i;
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', 'image/gif'];
const reply = (status: number, body: unknown = {}): Response => ({ status, body });

export function assetRefs(doc: unknown, out = new Set<string>()): Set<string> {
  if (typeof doc === 'string') {
    if (doc.startsWith('asset:') && SHA.test(doc.slice(6))) out.add(doc.slice(6));
  } else if (doc && typeof doc === 'object') Object.values(doc).forEach((v) => assetRefs(v, out));
  return out;
}

export function createApi(store: Store, defaultPlan: 'free' | 'paid') {
  return async function handle(req: Request): Promise<Response> {
    if (!req.userId) return reply(401, { error: 'Sign in first.' });
    const pk = `USER#${req.userId}`;
    const prefix = `u/${req.userId}`;
    let body: any = {};
    try { body = req.body ? JSON.parse(req.body) : {}; } catch { return reply(400, { error: 'Bad request.' }); }
    const plan = ((await store.get(pk, 'PROFILE'))?.plan as string) ?? defaultPlan;
    const paywall = () => reply(402, { error: 'This account cannot save. Pro needs a paid commercial license and an invite.' });
    const [root, id, extra] = req.path.split('/').filter(Boolean);

    if (root === 'me' && req.method === 'GET') return reply(200, { plan });

    // Upload links for the photos a job refers to that aren't stored yet.
    if (root === 'assets' && req.method === 'POST') {
      if (plan !== 'paid') return paywall();
      const list = Array.isArray(body.assets) ? body.assets : [];
      if (list.length > 100 || !list.every((a: any) => SHA.test(a?.sha) && Number.isInteger(a.size) && a.size > 0 && a.size <= MAX_ASSET && TYPES.includes(a.type)))
        return reply(400, { error: 'A photo is too large or not a supported image.' });
      const uploads: Record<string, string> = {};
      for (const a of list) if (!(await store.hasFile(`${prefix}/assets/${a.sha}`))) uploads[a.sha] = await store.uploadUrl(`${prefix}/assets/${a.sha}`, a.size, a.type);
      return reply(200, { uploads });
    }

    if (root === 'jobs' && !id && req.method === 'GET') {
      const jobs = (await store.query(pk, 'JOB#')).map((r) => ({ id: r.sk.slice(4), name: r.name, updatedAt: r.updatedAt, rev: r.rev }));
      return reply(200, { jobs: jobs.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))) });
    }

    if (root === 'jobs' && id && !extra) {
      if (!ID.test(id)) return reply(400, { error: 'Bad job id.' });
      const sk = `JOB#${id}`;
      const row = await store.get(pk, sk);
      // Reading and deleting stay open after a plan lapses, so nobody's work is held hostage.
      if (req.method === 'GET') {
        if (!row) return reply(404, { error: 'No such job.' });
        const doc = JSON.parse((row.doc as string) ?? (await store.getText(row.docKey as string)));
        const assets: Record<string, string> = {};
        for (const sha of assetRefs(doc)) assets[sha] = await store.downloadUrl(`${prefix}/assets/${sha}`);
        return reply(200, { id, name: row.name, rev: row.rev, doc, assets });
      }
      if (req.method === 'DELETE') { await store.delete(pk, sk); return reply(200); }
      if (req.method === 'PUT') {
        if (plan !== 'paid') return paywall();
        const { name, rev, doc } = body;
        if (typeof name !== 'string' || !name.trim() || name.length > 120 || !Number.isInteger(rev) || doc?.version !== 1 || !Array.isArray(doc.layouts) || !Array.isArray(doc.items))
          return reply(400, { error: 'Bad job.' });
        for (const sha of assetRefs(doc)) if (!(await store.hasFile(`${prefix}/assets/${sha}`))) return reply(409, { error: 'A photo did not finish uploading. Save again.' });
        if (!row && (await store.query(pk, 'JOB#')).length >= MAX_JOBS) return reply(409, { error: 'Job limit reached. Delete one first.' });
        const text = JSON.stringify(doc);
        if (text.length > 5 * 1024 * 1024) return reply(413, { error: 'This job is too large to save.' });
        const next: Row = { pk, sk, name: name.trim(), rev: rev + 1, updatedAt: new Date().toISOString() };
        if (Buffer.byteLength(text) <= INLINE) next.doc = text;
        else {
          // A fresh key per write, so a refused save can't overwrite the stored one.
          next.docKey = `${prefix}/jobs/${id}/${rev + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`;
          await store.putText(next.docKey as string, text);
        }
        if (!(await store.put(next, rev))) return reply(409, { error: 'This job was saved somewhere else since you opened it.' });
        return reply(200, { id, name: next.name, rev: next.rev });
      }
    }

    // Per-account preferences: last project, business name, view toggles.
    if (root === 'settings' && !id) {
      if (req.method === 'GET') return reply(200, { settings: JSON.parse(((await store.get(pk, 'SETTINGS'))?.doc as string) ?? '{}') });
      if (req.method === 'PUT') {
        const text = JSON.stringify(body.settings ?? {});
        if (text.length > 20_000) return reply(413, { error: 'Settings are too large.' });
        const cur = await store.get(pk, 'SETTINGS');
        const rev = (cur?.rev as number | undefined) ?? 0;
        if (!(await store.put({ pk, sk: 'SETTINGS', doc: text, rev: rev + 1 }, rev))) return reply(409, { error: 'Settings changed elsewhere.' });
        return reply(200);
      }
    }
    return reply(404, { error: 'Not found.' });
  };
}

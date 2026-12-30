import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createApi } from '../src/api';
import { memoryStore } from '../src/local';

const sha = 'a'.repeat(64);
const doc = (extra: object = {}) => ({ version: 1, items: [], layouts: [{ id: 'l', name: 'A', placements: [] }], activeLayoutId: 'l', ...extra });
const make = (plan: 'free' | 'paid') => {
  const m = memoryStore('http://x');
  const api = createApi(m.store, plan);
  const call = (userId: string, method: string, path: string, body?: unknown) => api({ userId, method, path, body: body ? JSON.stringify(body) : undefined });
  return { ...m, call };
};

test('signed out is refused', async () => assert.equal((await make('paid').call('', 'GET', '/jobs')).status, 401));

test('free plan cannot save, upload or export', async () => {
  const { call } = make('free');
  assert.equal((await call('u1', 'PUT', '/jobs/job-00000001', { name: 'x', rev: 0, doc: doc() })).status, 402);
  assert.equal((await call('u1', 'POST', '/assets', { assets: [] })).status, 402);
  assert.equal((await call('u1', 'POST', '/export/dxf', { doc: doc() })).status, 402);
});

test('jobs are private to their owner and stale saves are refused', async () => {
  const { call } = make('paid');
  assert.equal((await call('u1', 'PUT', '/jobs/job-00000001', { name: 'Kitchen', rev: 0, doc: doc() })).status, 200);
  assert.equal(((await call('u2', 'GET', '/jobs')).body as any).jobs.length, 0);
  assert.equal((await call('u2', 'GET', '/jobs/job-00000001')).status, 404);
  assert.equal((await call('u1', 'PUT', '/jobs/job-00000001', { name: 'Kitchen', rev: 0, doc: doc() })).status, 409);
  assert.equal((await call('u1', 'PUT', '/jobs/job-00000001', { name: 'Kitchen', rev: 1, doc: doc() })).status, 200);
});

test('large layouts go to file storage and come back', async () => {
  const { call, rows } = make('paid');
  const big = doc({ items: [{ id: 'i', name: 'n'.repeat(350_000), width: 1, depth: 1 }] });
  assert.equal((await call('u1', 'PUT', '/jobs/job-00000002', { name: 'Big', rev: 0, doc: big })).status, 200);
  assert.ok([...rows.values()][0].docKey);
  assert.deepEqual(((await call('u1', 'GET', '/jobs/job-00000002')).body as any).doc, big);
});

test('a job cannot be saved until its photos are stored, under the owner only', async () => {
  const { call, files } = make('paid');
  const withPhoto = doc({ plan: { slabs: [{ image: `asset:${sha}` }] } });
  assert.equal((await call('u1', 'PUT', '/jobs/job-00000003', { name: 'P', rev: 0, doc: withPhoto })).status, 409);
  const r = (await call('u1', 'POST', '/assets', { assets: [{ sha, size: 10, type: 'image/jpeg' }] })).body as any;
  assert.ok(r.uploads[sha].includes('u%2Fu1%2Fassets'));
  files.set(`u/u1/assets/${sha}`, Buffer.from('x'));
  assert.equal((await call('u1', 'PUT', '/jobs/job-00000003', { name: 'P', rev: 0, doc: withPhoto })).status, 200);
});

test('exports run on his real layout and escape names', async () => {
  const file = process.env.SAMPLE;
  if (!file) return;
  const d = JSON.parse(readFileSync(file, 'utf8'));
  d.items[0].name = '<img src=x onerror=alert(1)>';
  const { call } = make('paid');
  const dxf = (await call('u1', 'POST', '/export/dxf', { doc: d })).body as any;
  assert.ok(dxf.file.includes('EOF'));
  const sheet = (await call('u1', 'POST', '/export/sheet', { doc: d, business: '<b>', client: 'c', date: 'today' })).body as any;
  assert.ok(sheet.file.includes('Client signature') && !sheet.file.includes('<img src=x') && !sheet.file.includes('<b>'));
});

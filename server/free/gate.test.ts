import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handle, hashPasscode, type Gate } from './gate';

let clock = 1_000_000;
const files: Record<string, string> = { 'index.html': '<!doctype html><html><head><title>app</title></head></html>', 'assets/a.js': 'APP' };
const gate: Gate = {
  path: '/free-test', hash: hashPasscode('open sesame'), secret: 's', now: () => clock,
  file: (n) => (files[n] ? Buffer.from(files[n]) : undefined),
};
const get = (path: string, cookie?: string, g = gate) => handle(g, { method: 'GET', path, cookie });
const unlock = (passcode: string) => handle(gate, { method: 'POST', path: '/free-test/unlock', body: new URLSearchParams({ passcode }).toString() });
const session = () => unlock('open sesame').cookie!.split(';')[0];

test('nothing outside the secret path, and nothing points to it', () => {
  for (const p of ['/', '/robots.txt', '/free', '/index.html']) {
    const r = get(p);
    assert.equal(r.status, 404);
    assert.ok(!String(r.body).includes('free-test'));
  }
});

test('without a session there is only the gate, and no app files', () => {
  const r = get('/free-test/');
  assert.ok(String(r.body).includes('name="passcode"') && !String(r.body).includes('<title>app'));
  assert.equal(get('/free-test/assets/a.js').status, 401);
});

test('wrong passcode is refused; right one gives a session cookie and a clean URL', () => {
  assert.equal(unlock('nope').status, 401);
  assert.equal(unlock('nope').cookie, undefined);
  const r = unlock('open sesame');
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, '/free-test/');
  assert.ok(/HttpOnly; Secure; SameSite=Lax$/.test(r.cookie!) && !/Max-Age|Expires|sesame/i.test(r.cookie!));
  assert.equal(String(get('/free-test/assets/a.js', session()).body), 'APP');
  assert.ok(String(get('/free-test/', session()).body).includes('noindex'));
});

test('forged, expired and pre-change cookies are refused', () => {
  const c = session();
  assert.equal(get('/free-test/assets/a.js', c.slice(0, -1) + (c.endsWith('0') ? '1' : '0')).status, 401);
  assert.equal(get('/free-test/assets/a.js', c, { ...gate, hash: hashPasscode('new one') }).status, 401);
  clock += 13 * 60 * 60 * 1000;
  assert.equal(get('/free-test/assets/a.js', c).status, 401);
});

test('every answer says not to index, and dot paths go nowhere', () => {
  for (const r of [get('/'), get('/free-test/'), unlock('nope'), get('/free-test/assets/a.js', session())])
    assert.match(r.headers['x-robots-tag'], /noindex/);
  assert.equal(get('/free-test/../secret', session()).status, 404);
});

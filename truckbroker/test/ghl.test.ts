import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleGhlContact, type Env } from '../src/server/ghl.ts';

const env: Env = { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc', GHL_TOKEN: 'ghl', GHL_LOCATION_ID: 'loc1' };
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.payload.signature';
const req = (auth?: string, method = 'POST') => new Request('https://x/api/ghl-contact', { method, headers: auth ? { authorization: auth } : {} });
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

function fakeFetch(overrides: Record<string, Response> = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    for (const [k, v] of Object.entries(overrides)) if (url.includes(k)) return v;
    if (url.endsWith('/auth/v1/user')) return ok({ id: 'user-1', email: 'd@example.com', user_metadata: { full_name: 'Dee Driver' } });
    if (url.endsWith('/contacts/upsert')) return ok({ contact: { id: 'c-9' }, new: true });
    if (url.includes('/tags')) return ok({ tags: ['app-user'] });
    if (url.includes('/rest/v1/profiles')) return new Response(null, { status: 204 });
    return new Response('nope', { status: 404 });
  };
  return { f, calls };
}

test('happy path: verifies token, upserts without tags, tags app-user, links profile', async () => {
  const { f, calls } = fakeFetch();
  const r = await handleGhlContact(req(`Bearer ${TOKEN}`), env, f);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { contactId: 'c-9' });
  const up = calls.find((c) => c.url.endsWith('/contacts/upsert'))!;
  const body = JSON.parse(String(up.init!.body));
  assert.equal(body.locationId, 'loc1');
  assert.equal(body.email, 'd@example.com');
  assert.equal(body.tags, undefined, 'upsert must not send tags (it would overwrite existing tags)');
  assert.equal((up.init!.headers as Record<string, string>).version, '2021-07-28');
  const tag = calls.find((c) => c.url.includes('/contacts/c-9/tags'))!;
  assert.deepEqual(JSON.parse(String(tag.init!.body)), { tags: ['app-user'] });
  assert.ok(calls.some((c) => c.url.includes('profiles?id=eq.user-1') && c.init?.method === 'PATCH'));
});

test('rejects missing/invalid auth and wrong method', async () => {
  const { f } = fakeFetch({ '/auth/v1/user': new Response('{}', { status: 401 }) });
  assert.equal((await handleGhlContact(req(), env, f)).status, 401);
  assert.equal((await handleGhlContact(req('Bearer short'), env, f)).status, 401);
  assert.equal((await handleGhlContact(req(`Bearer ${TOKEN}`), env, f)).status, 401);
  assert.equal((await handleGhlContact(req(`Bearer ${TOKEN}`, 'GET'), env, f)).status, 405);
});

test('not configured -> 503 without calling anything', async () => {
  const { f, calls } = fakeFetch();
  const r = await handleGhlContact(req(`Bearer ${TOKEN}`), { ...env, GHL_TOKEN: '' }, f);
  assert.equal(r.status, 503);
  assert.equal(calls.length, 0);
});

test('GHL failures are reported with a retry hint and never leak secrets', async () => {
  const { f } = fakeFetch({ '/contacts/upsert': new Response('{}', { status: 503 }) });
  const r = await handleGhlContact(req(`Bearer ${TOKEN}`), env, f);
  assert.equal(r.status, 502);
  const text = await r.text();
  assert.match(text, /"retry":true/);
  assert.doesNotMatch(text, /svc|anon|"ghl"/);
  const bad = fakeFetch({ '/contacts/upsert': new Response('{}', { status: 422 }) });
  assert.match(await (await handleGhlContact(req(`Bearer ${TOKEN}`), env, bad.f)).text(), /"retry":false/);
  const net = await handleGhlContact(req(`Bearer ${TOKEN}`), env, async (u: string) => {
    if (u.endsWith('/auth/v1/user')) return ok({ id: 'u', email: 'a@b.co' });
    throw new Error('offline');
  });
  assert.equal(net.status, 502);
});

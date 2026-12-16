import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorizeUrl, getLocationToken, handleCallback, handleInstall, TOKEN_URL, type OAuthEnv } from '../src/server/ghl-oauth.ts';
import { decrypt, encrypt, sha256 } from '../src/server/crypto.ts';
import { handleGhlContact } from '../src/server/ghl.ts';

const KEY = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');
const env: OAuthEnv = {
  GHL_CLIENT_ID: 'cid',
  GHL_CLIENT_SECRET: 'csecret',
  GHL_REDIRECT_URI: 'https://app.truckbroker.io/api/ghl/callback',
  TOKEN_ENC_KEY: KEY,
  SUPABASE_URL: 'https://p.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'svc',
};
const NOW = Date.parse('2026-12-16T12:00:00Z');
const tokenBody = (n: string) => ({ access_token: `at-${n}`, refresh_token: `rt-${n}`, expires_in: 86399, scope: 'contacts.write', userType: 'Location', locationId: 'Loc123456', companyId: 'Co1' });

test('install redirects to the GHL location chooser with a CSRF state cookie', () => {
  const r = handleInstall(new Request('https://x/api/ghl/install'), env);
  assert.equal(r.status, 302);
  const loc = new URL(r.headers.get('location')!);
  assert.equal(loc.origin + loc.pathname, 'https://marketplace.gohighlevel.com/oauth/chooselocation');
  assert.equal(loc.searchParams.get('client_id'), 'cid');
  assert.equal(loc.searchParams.get('redirect_uri'), env.GHL_REDIRECT_URI);
  const state = loc.searchParams.get('state')!;
  assert.match(r.headers.get('set-cookie')!, new RegExp(`ghl_oauth_state=${state}; Path=/api/ghl; HttpOnly; Secure; SameSite=Lax`));
  assert.equal(handleInstall(new Request('https://x/api/ghl/install'), { ...env, GHL_CLIENT_SECRET: '' }).status, 503);
  assert.ok(!authorizeUrl(env, 's').includes('csecret'), 'client secret never in the browser URL');
});

test('callback rejects a mismatched state', async () => {
  const req = new Request('https://x/api/ghl/callback?code=abcdefghijkl&state=' + 'b'.repeat(48), { headers: { cookie: 'ghl_oauth_state=' + 'a'.repeat(48) } });
  const r = await handleCallback(req, env, async () => assert.fail('must not call GHL'));
  assert.equal(r.headers.get('location'), '/?ghl=error&reason=state');
});

test('callback exchanges the code and stores tokens encrypted', async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url === TOKEN_URL) return new Response(JSON.stringify(tokenBody('1')), { status: 200 });
    return new Response(null, { status: 201 });
  };
  const state = 'c'.repeat(48);
  const req = new Request(`https://x/api/ghl/callback?code=code_ABCDEFGH12&state=${state}`, { headers: { cookie: `ghl_oauth_state=${state}` } });
  const r = await handleCallback(req, env, f, NOW);
  assert.equal(r.headers.get('location'), '/?ghl=connected');
  const form = new URLSearchParams(String(calls[0].init!.body));
  assert.equal(form.get('grant_type'), 'authorization_code');
  assert.equal(form.get('user_type'), 'Location');
  assert.equal(form.get('client_secret'), 'csecret');
  const stored = calls[1];
  assert.match(stored.url, /ghl_installations\?on_conflict=location_id/);
  const row = JSON.parse(String(stored.init!.body));
  assert.equal(row.location_id, 'Loc123456');
  assert.ok(!String(stored.init!.body).includes('at-1') && !String(stored.init!.body).includes('rt-1'), 'no plaintext tokens in the database');
  assert.equal(await decrypt(row.access_token_enc, KEY), 'at-1');
  assert.equal(row.refresh_hash, await sha256('rt-1'));
});

async function rowFor(n: string, expiresAt: number) {
  return { access_token_enc: await encrypt(`at-${n}`, KEY), refresh_token_enc: await encrypt(`rt-${n}`, KEY), refresh_hash: await sha256(`rt-${n}`), expires_at: new Date(expiresAt).toISOString() };
}

test('fresh token is returned without refreshing', async () => {
  const row = await rowFor('1', NOW + 3_600_000);
  const f = async (url: string) => (url === TOKEN_URL ? assert.fail('no refresh') : new Response(JSON.stringify([row])));
  assert.equal(await getLocationToken(env, 'Loc123456', f, NOW), 'at-1');
});

test('expiring token is refreshed and the single-use refresh token is rotated conditionally', async () => {
  const row = await rowFor('1', NOW + 60_000);
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url === TOKEN_URL) return new Response(JSON.stringify(tokenBody('2')));
    if (init?.method === 'PATCH') return new Response(JSON.stringify([{}]));
    return new Response(JSON.stringify([row]));
  };
  assert.equal(await getLocationToken(env, 'Loc123456', f, NOW), 'at-2');
  const form = new URLSearchParams(String(calls.find((c) => c.url === TOKEN_URL)!.init!.body));
  assert.equal(form.get('grant_type'), 'refresh_token');
  assert.equal(form.get('refresh_token'), 'rt-1');
  const patch = calls.find((c) => c.init?.method === 'PATCH')!;
  assert.match(patch.url, new RegExp(`refresh_hash=eq\\.${await sha256('rt-1')}`));
});

test('a lost refresh race re-reads the row another request wrote', async () => {
  const stale = await rowFor('1', NOW + 60_000);
  const fresh = await rowFor('9', NOW + 3_600_000);
  let reads = 0;
  const f = async (url: string, init?: RequestInit) => {
    if (url === TOKEN_URL) return new Response('{"error":"invalid_grant"}', { status: 400 });
    if (init?.method === 'PATCH') return new Response('[]');
    reads++;
    return new Response(JSON.stringify([reads === 1 ? stale : fresh]));
  };
  assert.equal(await getLocationToken(env, 'Loc123456', f, NOW), 'at-9');
});

test('contact sync uses the OAuth token, and reports when the app is not installed', async () => {
  const full = { ...env, SUPABASE_ANON_KEY: 'anon', GHL_LOCATION_ID: 'Loc123456' };
  const row = await rowFor('1', Date.now() + 3_600_000);
  let authSeen = '';
  const f = async (url: string, init?: RequestInit) => {
    if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: 'u1', email: 'd@example.com' }));
    if (url.includes('ghl_installations')) return new Response(JSON.stringify([row]));
    if (url.endsWith('/contacts/upsert')) {
      authSeen = (init!.headers as Record<string, string>).authorization;
      return new Response(JSON.stringify({ contact: { id: 'c1' } }));
    }
    return new Response('[]', { status: 200 });
  };
  const req = () => new Request('https://x/api/ghl-contact', { method: 'POST', headers: { authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.p.s' } });
  assert.equal((await handleGhlContact(req(), full, f)).status, 200);
  assert.equal(authSeen, 'Bearer at-1');
  const none = async (url: string) => (url.endsWith('/auth/v1/user') ? new Response(JSON.stringify({ id: 'u1', email: 'd@example.com' })) : new Response('[]'));
  const r = await handleGhlContact(req(), full, none);
  assert.equal(r.status, 503);
  assert.match(await r.text(), /ghl_app_not_installed/);
});

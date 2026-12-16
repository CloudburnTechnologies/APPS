// GHL Marketplace (App Builder) OAuth: install redirect, callback/token exchange, and
// per-location token storage (encrypted, service-role-only table) with refresh.
// Endpoints per HighLevel OAuth 2.0 docs (checked 2026-12-16, see docs/sources.md).
import { decrypt, encrypt, randomState, safeEqual, sha256 } from './crypto.ts';

export interface OAuthEnv {
  GHL_CLIENT_ID?: string;
  GHL_CLIENT_SECRET?: string;
  GHL_REDIRECT_URI?: string; // e.g. https://app.truckbroker.io/api/ghl/callback (must match the app's redirect URL)
  GHL_SCOPES?: string; // space-separated, must match the scopes chosen in App Builder
  GHL_AUTHORIZE_BASE?: string; // default marketplace.gohighlevel.com; white-label: marketplace.leadconnectorhq.com
  TOKEN_ENC_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const TOKEN_URL = 'https://services.leadconnectorhq.com/oauth/token';
export const DEFAULT_SCOPES = 'contacts.readonly contacts.write locations/tags.readonly locations/tags.write opportunities.readonly opportunities.write';
const STATE_COOKIE = 'ghl_oauth_state';
const REFRESH_MARGIN_MS = 5 * 60_000;

export function oauthMissing(env: OAuthEnv): string[] {
  return (['GHL_CLIENT_ID', 'GHL_CLIENT_SECRET', 'GHL_REDIRECT_URI', 'TOKEN_ENC_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'] as const).filter((k) => !env[k]);
}

export function authorizeUrl(env: OAuthEnv, state: string): string {
  const u = new URL(`https://${env.GHL_AUTHORIZE_BASE ?? 'marketplace.gohighlevel.com'}/oauth/chooselocation`);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('redirect_uri', env.GHL_REDIRECT_URI!);
  u.searchParams.set('client_id', env.GHL_CLIENT_ID!);
  u.searchParams.set('scope', env.GHL_SCOPES ?? DEFAULT_SCOPES);
  u.searchParams.set('state', state);
  return u.toString();
}

const redirect = (to: string, cookie?: string) => {
  const headers = new Headers({ location: to, 'cache-control': 'no-store' });
  if (cookie) headers.append('set-cookie', cookie);
  return new Response(null, { status: 302, headers });
};

function readCookie(req: Request, name: string): string | null {
  const m = new RegExp(`(?:^|;\\s*)${name}=([a-f0-9]{48})(?:;|$)`).exec(req.headers.get('cookie') ?? '');
  return m ? m[1] : null;
}

/** GET /api/ghl/install → GHL location chooser, with a CSRF state cookie. */
export function handleInstall(req: Request, env: OAuthEnv): Response {
  if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 });
  if (oauthMissing(env).length) return new Response('GHL app is not configured yet.', { status: 503 });
  const state = randomState();
  return redirect(authorizeUrl(env, state), `${STATE_COOKIE}=${state}; Path=/api/ghl; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope?: string;
  userType?: string;
  locationId?: string;
  companyId?: string;
}

async function tokenRequest(env: OAuthEnv, params: Record<string, string>, f: FetchLike): Promise<TokenResponse> {
  const body = new URLSearchParams({ client_id: env.GHL_CLIENT_ID!, client_secret: env.GHL_CLIENT_SECRET!, ...params });
  const r = await f(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: body.toString() });
  if (!r.ok) throw new Error(`token_${r.status}`);
  const t = (await r.json()) as TokenResponse;
  if (!t.access_token || !t.refresh_token || !t.expires_in) throw new Error('token_bad_response');
  return t;
}

const sbHeaders = (env: OAuthEnv) => ({
  apikey: env.SUPABASE_SERVICE_ROLE_KEY!,
  authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
  'content-type': 'application/json',
});

async function storeTokens(env: OAuthEnv, t: TokenResponse, locationId: string, f: FetchLike, now: number, matchRefreshHash?: string): Promise<boolean> {
  const row = {
    location_id: locationId,
    company_id: t.companyId ?? null,
    access_token_enc: await encrypt(t.access_token, env.TOKEN_ENC_KEY!),
    refresh_token_enc: await encrypt(t.refresh_token, env.TOKEN_ENC_KEY!),
    refresh_hash: await sha256(t.refresh_token),
    expires_at: new Date(now + t.expires_in * 1000).toISOString(),
    scopes: t.scope ?? null,
    updated_at: new Date(now).toISOString(),
  };
  if (matchRefreshHash) {
    // Refresh tokens are single-use: only write if nobody else refreshed first.
    const r = await f(`${env.SUPABASE_URL}/rest/v1/ghl_installations?location_id=eq.${encodeURIComponent(locationId)}&refresh_hash=eq.${matchRefreshHash}`, {
      method: 'PATCH',
      headers: { ...sbHeaders(env), prefer: 'return=representation' },
      body: JSON.stringify(row),
    });
    if (!r.ok) throw new Error(`store_${r.status}`);
    return ((await r.json()) as unknown[]).length === 1;
  }
  const r = await f(`${env.SUPABASE_URL}/rest/v1/ghl_installations?on_conflict=location_id`, {
    method: 'POST',
    headers: { ...sbHeaders(env), prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ ...row, installed_at: new Date(now).toISOString() }),
  });
  if (!r.ok) throw new Error(`store_${r.status}`);
  return true;
}

/** GET /api/ghl/callback?code=…&state=… → exchange code, store tokens, back to the app. */
export async function handleCallback(req: Request, env: OAuthEnv, f: FetchLike = fetch, now = Date.now()): Promise<Response> {
  const clearCookie = `${STATE_COOKIE}=; Path=/api/ghl; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
  if (oauthMissing(env).length) return new Response('GHL app is not configured yet.', { status: 503 });
  const url = new URL(req.url);
  const code = url.searchParams.get('code') ?? '';
  const state = url.searchParams.get('state') ?? '';
  const expected = readCookie(req, STATE_COOKIE);
  // GHL Marketplace installs can start from GHL itself (no state); allow those only when no cookie was set by us.
  if (expected ? !safeEqual(state, expected) : state !== '') return redirect('/?ghl=error&reason=state', clearCookie);
  if (!/^[A-Za-z0-9._-]{10,2048}$/.test(code)) return redirect('/?ghl=error&reason=code', clearCookie);
  try {
    const t = await tokenRequest(env, { grant_type: 'authorization_code', code, user_type: 'Location', redirect_uri: env.GHL_REDIRECT_URI! }, f);
    if (!t.locationId) return redirect('/?ghl=error&reason=install_on_sub_account', clearCookie);
    await storeTokens(env, t, t.locationId, f, now);
    return redirect('/?ghl=connected', clearCookie);
  } catch {
    return redirect('/?ghl=error&reason=exchange', clearCookie);
  }
}

/** Valid access token for a location, refreshing (and rotating the single-use refresh token) when close to expiry. */
export async function getLocationToken(env: OAuthEnv, locationId: string, f: FetchLike = fetch, now = Date.now(), attempt = 0): Promise<string> {
  const r = await f(`${env.SUPABASE_URL}/rest/v1/ghl_installations?location_id=eq.${encodeURIComponent(locationId)}&select=access_token_enc,refresh_token_enc,refresh_hash,expires_at`, {
    headers: sbHeaders(env),
  });
  if (!r.ok) throw new Error(`load_${r.status}`);
  const rows = (await r.json()) as { access_token_enc: string; refresh_token_enc: string; refresh_hash: string; expires_at: string }[];
  if (!rows.length) throw new Error('not_installed');
  const row = rows[0];
  if (Date.parse(row.expires_at) - now > REFRESH_MARGIN_MS) return decrypt(row.access_token_enc, env.TOKEN_ENC_KEY!);

  const refresh = await decrypt(row.refresh_token_enc, env.TOKEN_ENC_KEY!);
  let t: TokenResponse;
  try {
    t = await tokenRequest(env, { grant_type: 'refresh_token', refresh_token: refresh, user_type: 'Location' }, f);
  } catch (e) {
    // Another request may have rotated the token a moment ago: re-read once.
    if (attempt === 0) return getLocationToken(env, locationId, f, now, 1);
    throw e;
  }
  const won = await storeTokens(env, t, locationId, f, now, row.refresh_hash);
  if (!won && attempt === 0) return getLocationToken(env, locationId, f, now, 1);
  return t.access_token;
}

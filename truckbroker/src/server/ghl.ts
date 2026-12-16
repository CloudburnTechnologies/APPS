// Server-side only (Cloudflare Pages Function). Secrets never reach the browser.
// GHL auth: the Marketplace app's OAuth token for GHL_LOCATION_ID (preferred), or a
// Private Integration token in GHL_TOKEN as a fallback.
import { getLocationToken, oauthMissing, type OAuthEnv } from './ghl-oauth.ts';
// Flow on first sign-in: verify the Supabase access token -> upsert GHL contact -> add tag app-user
// -> store ghl_contact_id on the user's profile with the service role.

export interface Env extends OAuthEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  /** Optional fallback: Private Integration token. Leave unset when using the Marketplace app. */
  GHL_TOKEN?: string;
  /** The TruckBroker.io sub-account that receives app-user contacts. */
  GHL_LOCATION_ID: string;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const GHL_BASE = 'https://services.leadconnectorhq.com';
const GHL_VERSION = '2021-07-28';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export function missingEnv(env: Partial<Env>): string[] {
  const base = (['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'GHL_LOCATION_ID'] as const).filter((k) => !env[k]);
  return env.GHL_TOKEN ? base : [...base, ...oauthMissing(env)].filter((k, i, a) => a.indexOf(k) === i);
}

export async function handleGhlContact(req: Request, env: Partial<Env>, f: FetchLike = fetch): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const missing = missingEnv(env);
  if (missing.length) return json(503, { error: 'not_configured', retry: false });
  const e = env as Env;

  const auth = req.headers.get('authorization') ?? '';
  const token = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(auth)?.[1];
  if (!token) return json(401, { error: 'unauthorized' });

  const userRes = await f(`${e.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: e.SUPABASE_ANON_KEY, authorization: `Bearer ${token}` } });
  if (!userRes.ok) return json(401, { error: 'unauthorized' });
  const user = (await userRes.json()) as { id?: string; email?: string; user_metadata?: { full_name?: string; name?: string } };
  if (!user.id || !user.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(user.email)) return json(400, { error: 'no_email' });

  const name = (user.user_metadata?.full_name ?? user.user_metadata?.name ?? '').slice(0, 100) || undefined;
  try {
    let ghlToken = e.GHL_TOKEN;
    if (!ghlToken) {
      try {
        ghlToken = await getLocationToken(e, e.GHL_LOCATION_ID, f);
      } catch (err) {
        const notInstalled = err instanceof Error && err.message === 'not_installed';
        return json(notInstalled ? 503 : 502, { error: notInstalled ? 'ghl_app_not_installed' : 'ghl_token_failed', retry: !notInstalled });
      }
    }
    const ghlHeaders = { authorization: `Bearer ${ghlToken}`, version: GHL_VERSION, 'content-type': 'application/json', accept: 'application/json' };

    // Upsert without `tags`: GHL overwrites all tags when `tags` is sent, which would wipe existing ones.
    const up = await f(`${GHL_BASE}/contacts/upsert`, {
      method: 'POST',
      headers: ghlHeaders,
      body: JSON.stringify({ locationId: e.GHL_LOCATION_ID, email: user.email, name, source: 'TruckBroker.io app' }),
    });
    if (!up.ok) return json(502, { error: 'ghl_upsert_failed', status: up.status, retry: up.status >= 500 || up.status === 429 });
    const contactId = ((await up.json()) as { contact?: { id?: string } }).contact?.id;
    if (!contactId) return json(502, { error: 'ghl_no_contact_id', retry: true });

    const tag = await f(`${GHL_BASE}/contacts/${encodeURIComponent(contactId)}/tags`, { method: 'POST', headers: ghlHeaders, body: JSON.stringify({ tags: ['app-user'] }) });
    if (!tag.ok) return json(502, { error: 'ghl_tag_failed', status: tag.status, retry: true, contactId });

    const link = await f(`${e.SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}`, {
      method: 'PATCH',
      headers: { apikey: e.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${e.SUPABASE_SERVICE_ROLE_KEY}`, 'content-type': 'application/json', prefer: 'return=minimal' },
      body: JSON.stringify({ ghl_contact_id: contactId }),
    });
    if (!link.ok) return json(502, { error: 'profile_link_failed', retry: true, contactId });

    return json(200, { contactId });
  } catch {
    return json(502, { error: 'network', retry: true });
  }
}

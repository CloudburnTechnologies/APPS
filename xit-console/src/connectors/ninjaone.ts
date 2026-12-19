import { vault } from "../vault.js";
import { registerSecretForRedaction } from "../tasklog.js";

import crypto from "node:crypto";
import { config } from "../config.js";

/**
 * NinjaOne Public API v2.
 * Region base URLs: app.ninjarmm.com (US, default), us2.ninjarmm.com, eu.ninjarmm.com,
 * ca.ninjarmm.com, oc.ninjarmm.com. Optional vault value "ninjaone.baseUrl".
 *
 * Two ways to connect:
 *  1. Browser sign-in (recommended): the Connectors card's "Sign in with NinjaOne" button
 *     sends the browser to NinjaOne's own login page (Microsoft SSO and password autofill
 *     work there), then NinjaOne returns here with a code. We keep only the refresh token.
 *     Needs a one-time API client app in NinjaOne (Administration > Apps > API >
 *     Client App IDs > Add): platform Web, grant types Authorization Code + Refresh Token,
 *     scopes Monitoring + Management + Control, redirect URI = NINJA_REDIRECT_URI below.
 *     Store its Client ID (and Client Secret) once.
 *  2. Client credentials (API Services platform): ninjaone.clientId + ninjaone.clientSecret, no sign-in.
 *
 * Endpoints marked VERIFY were taken from community module source, not the
 * official reference; confirm against your instance's /apidocs-beta before go-live.
 */

let cached: { token: string; exp: number } | undefined;
const SCOPES = "monitoring management control offline_access";

function base() {
  const b = vault.get("ninjaone.baseUrl") ?? "https://app.ninjarmm.com";
  return b.replace(/\/$/, "");
}

/** Must match the redirect URI registered on the NinjaOne client app exactly. */
export const NINJA_REDIRECT_URI = process.env.NINJA_REDIRECT_URI || `${new URL(config.entra.redirectUri).origin}/connect/ninjaone/callback`;

// PKCE + state for sign-ins in flight (10 minutes).
const pending = new Map<string, { verifier: string; exp: number; by: string }>();

async function tokenRequest(params: Record<string, string>) {
  const r = await fetch(`${base()}/ws/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params) });
  if (!r.ok) throw new Error(`NinjaOne sign-in failed: ${r.status} ${(await r.text()).slice(0, 300)}`);
  const j = await r.json() as { access_token: string; expires_in: number; refresh_token?: string };
  registerSecretForRedaction(j.access_token);
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return j;
}

async function token(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const id = vault.get("ninjaone.clientId", "ninjaone");
  const secret = vault.get("ninjaone.clientSecret", "ninjaone");
  const refresh = vault.get("ninjaone.refreshToken", "ninjaone");
  if (!id) throw new Error("NinjaOne not connected: enter the Client ID on the NinjaOne card, then click Sign in with NinjaOne");
  if (secret) registerSecretForRedaction(secret);
  if (refresh) {
    registerSecretForRedaction(refresh);
    const j = await tokenRequest({ grant_type: "refresh_token", refresh_token: refresh, client_id: id, ...(secret ? { client_secret: secret } : {}) })
      .catch((e: Error) => { throw new Error(`${e.message}. Click Sign in with NinjaOne on the Connectors tab to sign in again.`); });
    if (j.refresh_token && j.refresh_token !== refresh) vault.set("ninjaone.refreshToken", j.refresh_token, "ninjaone", undefined, "system");
    return j.access_token;
  }
  if (!secret) throw new Error("NinjaOne not signed in: click Sign in with NinjaOne on the Connectors tab");
  return (await tokenRequest({ grant_type: "client_credentials", client_id: id, client_secret: secret, scope: "monitoring management control" })).access_token;
}

async function call<T = unknown>(method: string, path: string, body?: unknown, form?: FormData): Promise<T> {
  const headers: Record<string, string> = { authorization: `Bearer ${await token()}` };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(`${base()}${path}`, { method, headers, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  if (!r.ok) throw new Error(`NinjaOne ${method} ${path} -> ${r.status}: ${(await r.text()).slice(0, 500)}`);
  if (r.status === 204) return undefined as T;
  const t = await r.text();
  return (t ? JSON.parse(t) : undefined) as T;
}

export interface NinjaDevice { id: number; systemName: string; nodeClass: string; organizationId: number; offline?: boolean; lastContact?: number }

export const ninja = {
  isConfigured: () => vault.has("ninjaone.clientId") && (vault.has("ninjaone.refreshToken") || vault.has("ninjaone.clientSecret")),
  signedIn: () => vault.has("ninjaone.refreshToken"),

  /** Step 1 of browser sign-in: the NinjaOne login page URL (authorization code + PKCE). */
  authorizeUrl(by: string): string {
    const id = vault.get("ninjaone.clientId", "ninjaone");
    if (!id) throw new Error("Enter the NinjaOne Client ID on the NinjaOne card first.");
    const now = Date.now();
    for (const [k, v] of pending) if (v.exp < now) pending.delete(k);
    const state = crypto.randomBytes(16).toString("hex");
    const verifier = crypto.randomBytes(32).toString("base64url");
    pending.set(state, { verifier, exp: now + 10 * 60_000, by });
    const q = new URLSearchParams({
      response_type: "code", client_id: id, redirect_uri: NINJA_REDIRECT_URI, scope: SCOPES, state,
      code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
    });
    return `${base()}/ws/oauth/authorize?${q}`;
  },

  /**
   * Step 2: NinjaOne redirected back with a code; exchange it and keep the refresh token.
   * The single-use state (made for a signed-in admin) is what authorizes this; the session
   * cookie is SameSite=Strict, so it is not sent on the redirect back from ninjarmm.com.
   */
  async finishSignIn(code: string, state: string) {
    const p = pending.get(state); pending.delete(state);
    if (!p || p.exp < Date.now()) throw new Error("This sign-in link expired or was already used. Click Sign in with NinjaOne again.");
    const id = vault.get("ninjaone.clientId", "ninjaone")!;
    const secret = vault.get("ninjaone.clientSecret", "ninjaone");
    const j = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: NINJA_REDIRECT_URI, client_id: id, code_verifier: p.verifier, ...(secret ? { client_secret: secret } : {}) });
    if (!j.refresh_token) throw new Error("NinjaOne did not return a refresh token. On the NinjaOne client app, tick the Refresh Token grant type, save, and sign in again.");
    vault.set("ninjaone.refreshToken", j.refresh_token, "ninjaone", undefined, p.by);
  },

  async test() { await call("GET", "/v2/organizations?pageSize=1"); return true; },

  listOrganizations: () => call<{ id: number; name: string }[]>("GET", "/v2/organizations"),
  listDevices: (df?: string) => call<NinjaDevice[]>("GET", `/v2/devices-detailed${df ? `?df=${encodeURIComponent(df)}` : ""}`),
  getDevice: (id: number) => call<NinjaDevice & Record<string, unknown>>("GET", `/v2/device/${id}`),
  listAlerts: () => call("GET", "/v2/alerts"),
  pendingOsPatches: (id: number) => call("GET", `/v2/device/${id}/os-patches?status=PENDING`), // VERIFY filter name
  deviceActivities: (id: number, pageSize = 20) => call<{ activities: Record<string, unknown>[] }>("GET", `/v2/device/${id}/activities?pageSize=${pageSize}`),

  /** Runs a Ninja library script or built-in action. Returns 204 (no output). Output must be read from activities. */
  runScript: (deviceId: number, scriptId: number, parameters?: string, runAs = "system") =>
    call("POST", `/v2/device/${deviceId}/script/run`, { type: "SCRIPT", id: scriptId, parameters, runAs }),

  /** Polls device activities for the result of a script started at `since`. VERIFY activity field names on your tenant. */
  async waitForScriptResult(deviceId: number, since: number, timeoutMs = 10 * 60_000): Promise<string> {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      await new Promise(r => setTimeout(r, 10_000));
      const { activities = [] } = await ninja.deviceActivities(deviceId, 30);
      const hit = activities.find(a => {
        const t = Number(a.activityTime ?? 0) * (Number(a.activityTime) < 1e12 ? 1000 : 1);
        return t >= since && /SCRIPT|ACTION/i.test(String(a.activityType ?? a.type ?? "")) && /COMPLETED|FAILED|RESULT/i.test(String(a.statusCode ?? a.status ?? ""));
      });
      if (hit) return String(hit.message ?? hit.data ?? JSON.stringify(hit));
    }
    return "TIMEOUT: no script result in device activities within the wait window (the script may still be running; check Ninja).";
  },

  rebootDevice: (id: number, mode: "NORMAL" | "FORCED" = "NORMAL") => call("POST", `/v2/device/${id}/reboot/${mode}`),
  applyOsPatches: (id: number) => call("POST", `/v2/device/${id}/patch/os/apply`), // VERIFY

  getTicket: (ticketId: number) => call("GET", `/v2/ticketing/ticket/${ticketId}`),

  /** Open tickets from a ticket board (Ticketing > boards; id 1 is usually "All tickets"). VERIFY body and response shape. */
  async listOpenTickets(boardId = 1): Promise<Record<string, any>[]> {
    const r = await call<{ data?: Record<string, any>[] } | Record<string, any>[]>("POST", `/v2/ticketing/trigger/board/${boardId}/run`, { sortBy: [{ field: "createTime", direction: "DESC" }], pageSize: 200 });
    const rows = Array.isArray(r) ? r : r?.data ?? [];
    return rows.filter(t => !/CLOSED|RESOLVED/i.test(String(t.status?.name ?? t.status?.displayName ?? t.status ?? "")));
  },

  /** Internal (non-public) note on a NinjaOne ticket. Multipart with a JSON "comment" part. VERIFY field names. */
  async addInternalNote(ticketId: number, body: string) {
    const fd = new FormData();
    fd.append("comment", new Blob([JSON.stringify({ public: false, body, htmlBody: undefined })], { type: "application/json" }));
    return call("POST", `/v2/ticketing/ticket/${ticketId}/comment`, undefined, fd);
  },
};

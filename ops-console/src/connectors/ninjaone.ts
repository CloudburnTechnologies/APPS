import { vault } from "../vault.js";
import { registerSecretForRedaction } from "../tasklog.js";

/**
 * NinjaOne Public API v2.
 * Region base URLs: app.ninjarmm.com (US), us2.ninjarmm.com, eu.ninjarmm.com,
 * ca.ninjarmm.com, oc.ninjarmm.com. Set vault secret "ninjaone.baseUrl".
 *
 * Auth: OAuth2 client credentials (API client app in Administration > Apps > API,
 * scopes monitoring + management + control). NOTE: some ticketing writes have been
 * reported to need the authorization-code grant; if adding an internal note returns
 * 401/403/405, create a second API client with authorization code + refresh token
 * and store "ninjaone.refreshToken" (handled below).
 *
 * Endpoints marked VERIFY were taken from community module source, not the
 * official reference; confirm against your instance's /apidocs-beta before go-live.
 */

let cached: { token: string; exp: number } | undefined;

function base() {
  const b = vault.get("ninjaone.baseUrl") ?? "https://app.ninjarmm.com";
  return b.replace(/\/$/, "");
}

async function token(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const id = vault.get("ninjaone.clientId", "ninjaone");
  const secret = vault.get("ninjaone.clientSecret", "ninjaone");
  if (!id || !secret) throw new Error("NinjaOne not connected: set ninjaone.clientId / ninjaone.clientSecret in the credential manager");
  registerSecretForRedaction(secret);
  const refresh = vault.get("ninjaone.refreshToken", "ninjaone");
  const body = new URLSearchParams(refresh
    ? { grant_type: "refresh_token", refresh_token: refresh, client_id: id, client_secret: secret }
    : { grant_type: "client_credentials", client_id: id, client_secret: secret, scope: "monitoring management control" });
  const r = await fetch(`${base()}/ws/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body });
  if (!r.ok) throw new Error(`NinjaOne auth failed: ${r.status} ${await r.text()}`);
  const j = await r.json() as { access_token: string; expires_in: number; refresh_token?: string };
  if (j.refresh_token && refresh) vault.set("ninjaone.refreshToken", j.refresh_token, "ninjaone", undefined, "system");
  registerSecretForRedaction(j.access_token);
  cached = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return cached.token;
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
  isConfigured: () => vault.has("ninjaone.clientId") && vault.has("ninjaone.clientSecret"),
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

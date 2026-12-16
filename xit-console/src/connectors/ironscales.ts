import { vault } from "../vault.js";
import { registerSecretForRedaction } from "../tasklog.js";

/**
 * IRONSCALES App API.
 * In IRONSCALES: Settings > Account Settings > General & Security gives the APP API token
 * and Company ID. Vault: ironscales.apiKey, ironscales.companyId,
 * optional ironscales.baseUrl (default https://appapi.ironscales.com), ironscales.scope
 * (default company.all; partner accounts use partner.all).
 *
 * Confirmed by integration docs: base URL, scopes, /appapi/incident/{company_id}/list/
 * and /appapi/incident/{company_id}/details/{incident_id}.
 * VERIFY on your tenant: get-token body/response field names and the "JWT" auth scheme,
 * the open-incidents and classify paths.
 */

let cached: { token: string; exp: number } | undefined;
const base = () => (vault.get("ironscales.baseUrl") ?? "https://appapi.ironscales.com").replace(/\/$/, "");
const company = () => { const c = vault.get("ironscales.companyId", "ironscales"); if (!c) throw new Error("IRONSCALES not connected: add the Company ID on the IRONSCALES card (Connectors tab)"); return c; };

async function token() {
  if (cached && cached.exp > Date.now()) return cached.token;
  const key = vault.get("ironscales.apiKey", "ironscales");
  if (!key) throw new Error("IRONSCALES not connected: add the API key on the IRONSCALES card (Connectors tab)");
  registerSecretForRedaction(key);
  const r = await fetch(`${base()}/appapi/get-token/`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key, scopes: [vault.get("ironscales.scope") ?? "company.all"] }) });
  if (!r.ok) throw new Error(`IRONSCALES auth failed: ${r.status} ${(await r.text()).slice(0, 200)}`);
  const j = await r.json() as { jwt?: string; token?: string };
  const t = j.jwt ?? j.token; if (!t) throw new Error("IRONSCALES auth: no token in response");
  registerSecretForRedaction(t);
  cached = { token: t, exp: Date.now() + 50 * 60_000 };
  return t;
}

async function call(method: string, path: string, body?: unknown) {
  const r = await fetch(`${base()}/appapi${path}`, { method, headers: { authorization: `JWT ${await token()}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`IRONSCALES ${method} ${path} -> ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const t = await r.text(); return t ? JSON.parse(t) : undefined;
}

export const ironscales = {
  isConfigured: () => vault.has("ironscales.apiKey") && vault.has("ironscales.companyId"),
  test: async () => { await call("GET", `/incident/${company()}/list/?page=1`); return true; },
  listIncidents: (period = "last_week") => call("GET", `/incident/${company()}/list/?period=${encodeURIComponent(period)}&page=1`),
  openIncidents: () => call("GET", `/incident/${company()}/open/`), // VERIFY
  incidentDetails: (id: number) => call("GET", `/incident/${company()}/details/${id}`),
  /** Classifying as phishing/spam remediates (pulls) the email from every mailbox: gated as user_impact. VERIFY */
  classify: (id: number, classification: "Attack" | "Spam" | "False Positive", reason: string) =>
    call("POST", `/incident/${company()}/classify/${id}`, { classification, prev_classification: "Unclassified", classifying_user_email: vault.get("ironscales.classifierEmail") ?? "", reason }),
};

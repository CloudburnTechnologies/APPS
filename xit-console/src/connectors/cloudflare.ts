import { vault } from "../vault.js";
import { registerSecretForRedaction } from "../tasklog.js";

/**
 * Cloudflare API v4 with a scoped API token (My Profile > API Tokens > Create
 * Token). Read-only template to start: Zone:Read, DNS:Read, Zone Analytics:Read.
 * Add DNS:Edit only when you want the agent to propose DNS changes (always gated).
 * Vault: cloudflare.apiToken (+ optional cloudflare.accountId for account-owned tokens).
 */

const API = "https://api.cloudflare.com/client/v4";
async function call<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const t = vault.get("cloudflare.apiToken", "cloudflare");
  if (!t) throw new Error("Cloudflare not connected: add the API token on the Cloudflare card (Connectors tab)");
  registerSecretForRedaction(t);
  const r = await fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${t}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json() as { success: boolean; errors: { message: string }[]; result: T };
  if (!r.ok || !j.success) throw new Error(`Cloudflare ${method} ${path} -> ${r.status}: ${j.errors?.map(e => e.message).join("; ")}`);
  return j.result;
}

export interface DnsRecord { id?: string; type: string; name: string; content: string; ttl?: number; proxied?: boolean; priority?: number }

export const cloudflare = {
  isConfigured: () => vault.has("cloudflare.apiToken"),
  async test() {
    const acct = vault.has("cloudflare.accountId") ? vault.get("cloudflare.accountId") : undefined;
    await call("GET", acct ? `/accounts/${acct}/tokens/verify` : "/user/tokens/verify");
    return true;
  },
  listZones: () => call<{ id: string; name: string; status: string; paused: boolean; plan: { name: string } }[]>("GET", "/zones?per_page=50"),
  listDns: (zoneId: string) => call<DnsRecord[]>("GET", `/zones/${zoneId}/dns_records?per_page=500`),
  zoneSettings: (zoneId: string) => call("GET", `/zones/${zoneId}/settings`),
  createDns: (zoneId: string, rec: DnsRecord) => call("POST", `/zones/${zoneId}/dns_records`, rec),
  updateDns: (zoneId: string, id: string, rec: DnsRecord) => call("PATCH", `/zones/${zoneId}/dns_records/${id}`, rec),
  deleteDns: (zoneId: string, id: string) => call("DELETE", `/zones/${zoneId}/dns_records/${id}`),

  /** Mail-auth audit for a zone: SPF, DMARC, DKIM-looking records, MX. Pure read. */
  async mailAudit(zoneId: string, zoneName: string) {
    const recs = await cloudflare.listDns(zoneId);
    const txt = recs.filter(r => r.type === "TXT");
    const spf = txt.filter(r => r.name === zoneName && /v=spf1/i.test(r.content));
    const dmarc = txt.find(r => r.name === `_dmarc.${zoneName}`);
    const dkim = recs.filter(r => /_domainkey/i.test(r.name));
    const mx = recs.filter(r => r.type === "MX");
    const issues: string[] = [];
    if (spf.length === 0) issues.push("no SPF record");
    if (spf.length > 1) issues.push("multiple SPF records (invalid)");
    if (spf[0] && !/[-~]all/.test(spf[0].content)) issues.push("SPF does not end in -all/~all");
    if (!dmarc) issues.push("no DMARC record");
    else if (/p=none/i.test(dmarc.content)) issues.push("DMARC policy is p=none (monitor only)");
    if (dkim.length === 0) issues.push("no DKIM selector records found");
    if (mx.length === 0) issues.push("no MX records");
    return { zone: zoneName, spf: spf.map(r => r.content), dmarc: dmarc?.content, dkimSelectors: dkim.map(r => r.name), mx: mx.map(r => `${r.priority} ${r.content}`), issues };
  },
};

import { vault } from "../vault.js";
import { registerSecretForRedaction } from "../tasklog.js";

/**
 * Self-hosted WordPress REST API with an Application Password
 * (Users > Profile > Application Passwords). Vault: wordpress.sites as JSON:
 *   [{"url":"https://example.com","user":"opsbot","appPassword":"xxxx xxxx ..."}]
 * Read-only use: site info, plugins (with active/inactive state), users count.
 * Plugin updates/installs are gated as user_impact.
 */
interface Site { url: string; user: string; appPassword: string }
const sites = (): Site[] => { const s = vault.get("wordpress.sites", "wordpress"); return s ? JSON.parse(s) : []; };

async function call(site: Site, path: string, init: RequestInit = {}) {
  registerSecretForRedaction(site.appPassword);
  const auth = Buffer.from(`${site.user}:${site.appPassword}`).toString("base64");
  const r = await fetch(`${site.url.replace(/\/$/, "")}/wp-json${path}`, { ...init, headers: { authorization: `Basic ${auth}`, "content-type": "application/json", ...(init.headers ?? {}) } });
  if (!r.ok) throw new Error(`WordPress ${site.url}${path} -> ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
const find = (url: string) => { const s = sites().find(x => x.url.replace(/\/$/, "") === url.replace(/\/$/, "")); if (!s) throw new Error(`unknown WordPress site ${url}`); return s; };

export const wordpress = {
  isConfigured: () => vault.has("wordpress.sites"),
  accounts: () => sites().map(s => s.url),
  test: async () => { for (const s of sites()) await call(s, "/"); return true; },
  listSites: () => sites().map(s => s.url),
  siteInfo: async (url: string) => { const j: any = await call(find(url), "/"); return { name: j.name, url: j.url, namespaces: j.namespaces?.length }; },
  plugins: async (url: string) => (await call(find(url), "/wp/v2/plugins") as any[]).map(p => ({ plugin: p.plugin, name: p.name, version: p.version, status: p.status })),
  setPluginStatus: (url: string, plugin: string, status: "active" | "inactive") => call(find(url), `/wp/v2/plugins/${plugin}`, { method: "POST", body: JSON.stringify({ status }) }),
};

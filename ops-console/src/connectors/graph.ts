import crypto from "node:crypto";
import { PublicClientApplication, type AccountInfo, type ICachePlugin } from "@azure/msal-node";
import { config } from "../config.js";
import { vault } from "../vault.js";

/**
 * Microsoft sign-in (dashboard) + Microsoft Graph (delegated) with one Entra
 * app registration: "Mobile and desktop applications" platform, redirect URI
 * http://localhost:8787/auth/callback, public client flows enabled.
 * PKCE, no client secret. The MSAL token cache is kept encrypted in the vault.
 * Read scopes only in Phase 1; write scopes are added together with their gates.
 */

export const SCOPES = [
  "User.Read", "offline_access",
  "User.Read.All", "Directory.Read.All", "Organization.Read.All",
  "DeviceManagementManagedDevices.Read.All", "DeviceManagementConfiguration.Read.All",
  "Notes.Read.All",
  // Write scopes: only requested when OPS_GRAPH_WRITE=1. Every action that uses them is approval-gated.
  ...(process.env.OPS_GRAPH_WRITE === "1" ? ["DeviceManagementManagedDevices.PrivilegedOperations.All", "User.RevokeSessions.All", "User.EnableDisableAccount.All"] : []),
];

const cachePlugin: ICachePlugin = {
  beforeCacheAccess: async (ctx) => { const c = vault.has("msal.cache") ? vault.get("msal.cache", "msal") : undefined; if (c) ctx.tokenCache.deserialize(c); },
  afterCacheAccess: async (ctx) => { if (ctx.cacheHasChanged) vault.set("msal.cache", ctx.tokenCache.serialize(), "microsoft", config.adminUpn, "msal"); },
};

let pca: PublicClientApplication | undefined;
function app() {
  if (!config.entra.clientId || !config.entra.tenantId) throw new Error("Microsoft sign-in not set up: run Start-XITConsole.cmd or Register-XITConsoleApp.ps1");
  pca ??= new PublicClientApplication({
    auth: { clientId: config.entra.clientId, authority: `https://login.microsoftonline.com/${config.entra.tenantId}` },
    cache: { cachePlugin },
  });
  return pca;
}

const pending = new Map<string, string>(); // state -> PKCE verifier

export const microsoft = {
  isConfigured: () => !!(config.entra.clientId && config.entra.tenantId),

  async loginUrl(): Promise<string> {
    const verifier = crypto.randomBytes(32).toString("base64url");
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    const state = crypto.randomBytes(16).toString("hex");
    pending.set(state, verifier);
    return app().getAuthCodeUrl({ scopes: SCOPES, redirectUri: config.entra.redirectUri, codeChallenge: challenge, codeChallengeMethod: "S256", state, loginHint: config.adminUpn, prompt: "select_account" });
  },

  async handleCallback(code: string, state: string): Promise<AccountInfo> {
    const verifier = pending.get(state);
    if (!verifier) throw new Error("Unknown or expired sign-in state");
    pending.delete(state);
    const r = await app().acquireTokenByCode({ code, scopes: SCOPES, redirectUri: config.entra.redirectUri, codeVerifier: verifier });
    if (!r?.account) throw new Error("Sign-in returned no account");
    return r.account;
  },

  async token(): Promise<string> {
    const accounts = await app().getTokenCache().getAllAccounts();
    const acct = accounts.find(a => a.username.toLowerCase() === config.adminUpn);
    if (!acct) throw new Error(`Not signed in to Microsoft as ${config.adminUpn}`);
    const r = await app().acquireTokenSilent({ account: acct, scopes: SCOPES });
    return r.accessToken;
  },
};

export async function graph<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const url = path.startsWith("http") ? path : `https://graph.microsoft.com/v1.0${path}`;
  const r = await fetch(url, { ...init, headers: { authorization: `Bearer ${await microsoft.token()}`, ...(init.headers ?? {}) } });
  if (!r.ok) throw new Error(`Graph ${path} -> ${r.status}: ${(await r.text()).slice(0, 400)}`);
  const ct = r.headers.get("content-type") ?? "";
  return (ct.includes("json") ? r.json() : r.text()) as Promise<T>;
}

/** Follows @odata.nextLink */
export async function graphAll<T = any>(path: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | undefined = path;
  while (next) { const page: any = await graph(next); out.push(...(page.value ?? [])); next = page["@odata.nextLink"]; }
  return out;
}

/** Gated Intune / Entra actions (see policy.ts). */
export const graphActions = {
  findDevice: async (name: string) => (await graphAll<any>(`/deviceManagement/managedDevices?$filter=deviceName eq '${name.replace(/'/g, "''")}'&$select=id,deviceName,userPrincipalName,operatingSystem`))[0],
  sync: (id: string) => graph(`/deviceManagement/managedDevices/${id}/syncDevice`, { method: "POST" }),
  reboot: (id: string) => graph(`/deviceManagement/managedDevices/${id}/rebootNow`, { method: "POST" }),
  wipe: (id: string, keepUserData: boolean) => graph(`/deviceManagement/managedDevices/${id}/wipe`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ keepUserData, keepEnrollmentData: false }) }),
  revokeSessions: (upn: string) => graph(`/users/${encodeURIComponent(upn)}/revokeSignInSessions`, { method: "POST" }),
  disableUser: (upn: string) => graph(`/users/${encodeURIComponent(upn)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ accountEnabled: false }) }),
};

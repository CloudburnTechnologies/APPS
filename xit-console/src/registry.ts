import { vault } from "./vault.js";
import { ninja } from "./connectors/ninjaone.js";
import { screenconnect } from "./connectors/screenconnect.js";
import { microsoft } from "./connectors/graph.js";
import { ironscales } from "./connectors/ironscales.js";
import { cloudflare } from "./connectors/cloudflare.js";
import { github } from "./connectors/github.js";
import { wordpress } from "./connectors/wordpress.js";
import { NINJA_REDIRECT_URI } from "./connectors/ninjaone.js";

/**
 * Every service the console knows about. Drives the connector buttons and the
 * globe. `kind: planned` = shown on the globe but no connector code yet.
 * Logos: drop official logo files into web/logos/<id>.png|svg (brand assets
 * from each vendor's press kit); the globe falls back to a colored monogram.
 */
export interface Service {
  id: string; name: string; mark: string; color: string; category: string;
  kind: "core" | "live" | "planned";
  secrets: string[]; // vault names this connector needs
  optional?: string[]; // vault names it can also use
  signIn?: string; // path that starts a browser sign-in (the vendor's own login page)
  hint?: string; // one line shown on the card
  docs?: string;
}

export const SERVICES: Service[] = [
  { id: "claude", mark: "C", name: "Claude", color: "#d97757", category: "AI", kind: "core", secrets: ["anthropic.apiKey"] },
  { id: "microsoft", mark: "MS", name: "Microsoft 365 / Intune", color: "#0078d4", category: "Identity & endpoint", kind: "live", secrets: [] },
  { id: "ninjaone", mark: "N1", name: "NinjaOne", color: "#1ba1e2", category: "RMM / ticketing", kind: "live", secrets: ["ninjaone.clientId"], optional: ["ninjaone.clientSecret", "ninjaone.baseUrl"], signIn: "/connect/ninjaone",
    hint: "One time: in NinjaOne, Administration > Apps > API > Client App IDs > Add (Web, Authorization Code + Refresh Token, Monitoring/Management/Control, redirect URI below). Paste the Client ID and Secret here, then Sign in with NinjaOne." },
  { id: "screenconnect", mark: "SC", name: "ScreenConnect", color: "#e8562a", category: "Remote access", kind: "live", secrets: ["screenconnect.baseUrl"], optional: ["screenconnect.extensionUrl", "screenconnect.secret"],
    hint: "Only your ScreenConnect web address is needed: Open uses your own browser sign-in. The two optional values (RESTful API Manager extension) are only for letting the agent run ScreenConnect commands; NinjaOne covers that otherwise." },
  { id: "splashtop", mark: "ST", name: "Splashtop", color: "#2a9d4b", category: "Remote access", kind: "live", secrets: [] },
  { id: "ironscales", mark: "IS", name: "IRONSCALES", color: "#5b2dd8", category: "Email security", kind: "live", secrets: ["ironscales.apiKey", "ironscales.companyId"] },
  { id: "appriver", mark: "AR", name: "AppRiver / Zix", color: "#00a3e0", category: "Email security", kind: "planned", secrets: [] },
  { id: "cloudflare", mark: "CF", name: "Cloudflare", color: "#f38020", category: "DNS / edge", kind: "live", secrets: ["cloudflare.apiToken"] },
  { id: "github", mark: "GH", name: "GitHub", color: "#8b949e", category: "Code", kind: "live", secrets: ["github.token"] },
  { id: "wordpress", mark: "WP", name: "WordPress", color: "#21759b", category: "Web", kind: "live", secrets: ["wordpress.sites"] },
  { id: "unity", mark: "U", name: "Unity", color: "#cccccc", category: "Dev", kind: "planned", secrets: [] },
  { id: "muse", mark: "M", name: "Muse", color: "#ff5aa5", category: "Apps", kind: "planned", secrets: [] },
];

export type Health = "connected" | "not_configured" | "error" | "planned";
const lastTest = new Map<string, { ok: boolean; at: string; error?: string }>();

export async function testService(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    if (id === "ninjaone") await ninja.test();
    else if (id === "screenconnect") await screenconnect.test();
    else if (id === "ironscales") await ironscales.test();
    else if (id === "cloudflare") await cloudflare.test();
    else if (id === "github") await github.test();
    else if (id === "wordpress") await wordpress.test();
    else if (id === "microsoft") await microsoft.token();
    else if (id === "claude") { if (!vault.has("anthropic.apiKey") && !process.env.ANTHROPIC_API_KEY) throw new Error("no API key"); }
    else throw new Error("no connector yet");
    lastTest.set(id, { ok: true, at: new Date().toISOString() });
    return { ok: true };
  } catch (e) {
    const error = (e as Error).message;
    lastTest.set(id, { ok: false, at: new Date().toISOString(), error });
    return { ok: false, error };
  }
}

export function snapshot() {
  const secrets = vault.list();
  return SERVICES.map(s => {
    const configured =
      s.id === "microsoft" ? microsoft.isConfigured() :
      s.id === "ninjaone" ? ninja.isConfigured() :
      s.id === "screenconnect" ? screenconnect.isConfigured() :
      s.id === "claude" ? (vault.has("anthropic.apiKey") || !!process.env.ANTHROPIC_API_KEY) :
      s.id === "splashtop" ? true :
      s.secrets.length > 0 && s.secrets.every(n => vault.has(n));
    const t = lastTest.get(s.id);
    const health: Health = s.kind === "planned" && !configured ? "planned" : !configured ? "not_configured" : t && !t.ok ? "error" : "connected";
    const accounts = [...new Set([...secrets.filter(x => x.service === s.id && x.account).map(x => x.account!), ...(s.id === "wordpress" && configured ? safe(() => wordpress.accounts()) : [])])];
    const set = new Set(secrets.map(x => x.name));
    const consoleUrl =
      s.id === "ninjaone" ? (vault.has("ninjaone.baseUrl") ? vault.get("ninjaone.baseUrl") : "https://app.ninjarmm.com") :
      s.id === "screenconnect" ? screenconnect.consoleUrl() : undefined;
    const fields = [...s.secrets.map(name => ({ name, required: true })), ...(s.optional ?? []).map(name => ({ name, required: false }))]
      .map(f => ({ ...f, set: set.has(f.name) }));
    const extra =
      s.id === "ninjaone" ? { redirectUri: NINJA_REDIRECT_URI, signedIn: ninja.signedIn() } :
      s.id === "screenconnect" ? { mode: screenconnect.apiReady() ? "automation" : configured ? "launch only" : undefined } : {};
    return { ...s, configured, health, lastTest: t, accounts, fields, consoleUrl, ...extra };
  });
}

function safe<T>(f: () => T[]): T[] { try { return f(); } catch { return []; } }

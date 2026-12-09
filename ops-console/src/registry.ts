import { vault } from "./vault.js";
import { ninja } from "./connectors/ninjaone.js";
import { screenconnect } from "./connectors/screenconnect.js";
import { microsoft } from "./connectors/graph.js";
import { ironscales } from "./connectors/ironscales.js";
import { cloudflare } from "./connectors/cloudflare.js";
import { github } from "./connectors/github.js";
import { wordpress } from "./connectors/wordpress.js";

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
  docs?: string;
}

export const SERVICES: Service[] = [
  { id: "claude", mark: "C", name: "Claude", color: "#d97757", category: "AI", kind: "core", secrets: ["anthropic.apiKey"] },
  { id: "microsoft", mark: "MS", name: "Microsoft 365 / Intune", color: "#0078d4", category: "Identity & endpoint", kind: "live", secrets: [] },
  { id: "ninjaone", mark: "N1", name: "NinjaOne", color: "#1ba1e2", category: "RMM / ticketing", kind: "live", secrets: ["ninjaone.baseUrl", "ninjaone.clientId", "ninjaone.clientSecret"] },
  { id: "screenconnect", mark: "SC", name: "ScreenConnect", color: "#e8562a", category: "Remote access", kind: "live", secrets: ["screenconnect.baseUrl", "screenconnect.extensionUrl", "screenconnect.secret"] },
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
    return { ...s, configured, health, lastTest: t, accounts };
  });
}

function safe<T>(f: () => T[]): T[] { try { return f(); } catch { return []; } }

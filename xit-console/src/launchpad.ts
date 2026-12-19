import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { vault } from "./vault.js";
import { snapshot } from "./registry.js";
import { microsoft } from "./connectors/graph.js";
import { claudeAvailable } from "./agent.js";
import { loadBridgeConfig, safeLinks, type BridgeConfig } from "./bridge.js";

/**
 * Launchpad: one page that shows what the console and the Command Bridge still
 * need, and connects it. Secrets are only ever typed into the page (they go to
 * the encrypted vault through /api/credentials). A setup file can carry
 * non-secret settings only: base URLs, ids, quick-launch apps, customer links.
 */

// Vault names a setup file may set. Everything else (tokens, secrets, passwords) is refused.
export const IMPORTABLE = new Set(["ninjaone.baseUrl", "screenconnect.baseUrl", "cloudflare.accountId", "github.org", "splashtop.consoleUrl"]);

const bridgeFile = () => path.join(config.dataDir, "bridge.json");

export function launchpadState() {
  const services = snapshot();
  const by = (id: string) => services.find(s => s.id === id);
  const step = (id: string, label: string, done: boolean, weight: number, detail: string) => ({ id, label, done, weight, detail });
  const ninja = by("ninjaone") as any, sc = by("screenconnect");
  const steps = [
    step("microsoft", "Microsoft sign-in", microsoft.isConfigured(), 20, "Entra app registration (Register-XITConsoleApp.ps1 does it for you), then sign in."),
    step("ninjaone", "NinjaOne", !!ninja?.configured && ninja?.health !== "error", 35, "Tickets, customers, devices, alerts and script runs."),
    step("screenconnect", "ScreenConnect", !!sc?.configured, 15, "Your ScreenConnect address, for one-click remote sessions."),
    step("bridge", "Bridge settings", fs.existsSync(bridgeFile()), 10, "Quick-launch apps, customer contacts, links and docs."),
    step("claude", "Claude API key", claudeAvailable(), 10, "Optional: lets the agent reason about tasks. Built-in playbooks work without it."),
    step("extras", "Extras", ["cloudflare", "github", "wordpress", "ironscales"].some(id => by(id)?.configured && by(id)?.health !== "error"), 10, "Cloudflare, GitHub, WordPress, IRONSCALES (any one counts)."),
  ];
  const readiness = steps.reduce((n, s) => n + (s.done ? s.weight : 0), 0);
  return { readiness, steps, services, bridgeConfigured: fs.existsSync(bridgeFile()), bridge: loadBridgeConfig(), liveReady: steps[1].done };
}

export interface SetupFile { vault?: Record<string, string>; bridge?: BridgeConfig }

/** Applies a setup file. Returns what was applied and what was refused, so the page can say so. */
export function importSetup(file: SetupFile, who: string) {
  const applied: string[] = [], refused: string[] = [];
  for (const [name, value] of Object.entries(file.vault ?? {})) {
    if (!IMPORTABLE.has(name)) { refused.push(`${name} (secrets are typed into the page, never imported)`); continue; }
    const v = String(value).trim();
    if (name.endsWith("Url")) { try { const u = new URL(v); if (u.protocol !== "https:") throw 0; } catch { refused.push(`${name} (needs an https:// address)`); continue; } }
    vault.set(name, v.replace(/\/$/, ""), name.split(".")[0], undefined, who);
    applied.push(name);
  }
  if (file.bridge) {
    const cur = fs.existsSync(bridgeFile()) ? loadBridgeConfig() : {};
    const b = file.bridge;
    const customers: BridgeConfig["customers"] = { ...cur.customers };
    for (const [k, c] of Object.entries(b.customers ?? {})) customers![String(k).slice(0, 80)] = {
      tier: c.tier?.slice(0, 20), contact: c.contact && { name: c.contact.name?.slice(0, 80), phone: c.contact.phone?.slice(0, 40), email: c.contact.email?.slice(0, 120) },
      links: safeLinks(c.links), docs: safeLinks(c.docs),
    };
    const next: BridgeConfig = {
      ...cur,
      ...(b.ticketBoardId ? { ticketBoardId: Number(b.ticketBoardId) } : {}),
      ...(b.slaHours ? { slaHours: Object.fromEntries(Object.entries(b.slaHours).filter(([k, v]) => /^P[1-4]$/.test(k) && Number(v) > 0).map(([k, v]) => [k, Number(v)])) } : {}),
      apps: b.apps ? safeLinks(b.apps) : cur.apps,
      customers,
      scriptRules: (b.scriptRules ?? cur.scriptRules ?? []).filter(r => { try { new RegExp(r.match); return !!r.script; } catch { return false; } }),
    };
    fs.writeFileSync(bridgeFile(), JSON.stringify(next, null, 2));
    applied.push(`bridge.json (${next.apps?.length ?? 0} apps, ${Object.keys(customers!).length} customers)`);
  }
  return { applied, refused };
}

import fs from "node:fs";
import path from "node:path";
import { config, ROOT } from "./config.js";
import { vault } from "./vault.js";
import { ninja } from "./connectors/ninjaone.js";
import { screenconnect } from "./connectors/screenconnect.js";
import { snapshot } from "./registry.js";
import { loadLibrary } from "./library.js";
import { tasks } from "./tasks.js";

/**
 * Command Bridge data. One call (`GET /api/bridge`) returns everything the
 * bridge page draws: fleet numbers, customers, open tickets with remote links
 * and a recommended library script, alerts, quick-launch apps.
 *
 * Without NinjaOne credentials it returns { demo: true } plus your bridge.json
 * apps and links, and the page fills the rest with labelled demo data.
 *
 * Endpoints and URL formats marked VERIFY come from vendor docs/community
 * modules and need one check against your tenant.
 */

export interface Link { label: string; url: string; icon?: string; group?: string }
export interface ScriptRule { match: string; script: string; mode?: string; reason?: string }
export interface BridgeConfig {
  ticketBoardId?: number;
  slaHours?: Record<string, number>;
  apps?: Link[];
  customers?: Record<string, { links?: Link[]; docs?: Link[]; contact?: { name?: string; phone?: string; email?: string }; tier?: string }>;
  scriptRules?: ScriptRule[];
}

export const DEFAULT_RULES: ScriptRule[] = [
  { match: "slow|disk|space|storage|full|temp|cache|sluggish|freez", script: "pc-cleanup", mode: "report", reason: "Performance or disk complaint: check reclaimable space first" },
  { match: "update|patch|kb\\d+|windows update|cumulative", script: "windows-updates", mode: "report", reason: "Update or patch problem: list pending updates first" },
  { match: "entra|intune|autopilot|azure ad|aad|join|enrol", script: "entra-readiness", mode: "report", reason: "Join/enrolment issue: check Entra/Intune readiness" },
  { match: ".*", script: "health-check", mode: "report", reason: "No specific match: start with a health check" },
];
export const DEFAULT_SLA: Record<string, number> = { P1: 1, P2: 4, P3: 24, P4: 72 };

const cfgFile = () => path.join(config.dataDir, "bridge.json");
export function loadBridgeConfig(): BridgeConfig {
  const f = fs.existsSync(cfgFile()) ? cfgFile() : path.join(ROOT, "bridge.example.json");
  try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return {}; }
}

/** Only http(s) links reach the page; anything else (javascript:, data:, file:) is dropped. */
export function safeLinks(list: Link[] = []): Link[] {
  return list.filter(l => { try { return ["http:", "https:"].includes(new URL(l.url).protocol) && !!l.label; } catch { return false; } })
    .map(l => ({ label: String(l.label).slice(0, 60), url: l.url, icon: l.icon?.slice(0, 4), group: l.group?.slice(0, 30) }));
}

export function recommend(text: string, rules: ScriptRule[] = DEFAULT_RULES, library = loadLibrary()) {
  const ids = new Set(library.map(s => s.id));
  for (const r of [...rules, ...DEFAULT_RULES]) {
    let re: RegExp; try { re = new RegExp(r.match, "i"); } catch { continue; }
    if (re.test(text) && ids.has(r.script)) {
      const s = library.find(x => x.id === r.script)!;
      const mode = r.mode && s.modes[r.mode] ? r.mode : Object.keys(s.modes)[0] ?? "report";
      return { scriptId: s.id, title: s.title, mode, modes: Object.keys(s.modes), reason: r.reason ?? `Matched "${r.match}"` };
    }
  }
  return undefined;
}

export function normPriority(p: unknown): "P1" | "P2" | "P3" | "P4" {
  const s = String(p ?? "").toUpperCase();
  if (/URGENT|CRITICAL|P1|^1$/.test(s)) return "P1";
  if (/HIGH|MAJOR|P2|^2$/.test(s)) return "P2";
  if (/LOW|NONE|P4|^4$/.test(s)) return "P4";
  return "P3";
}

const epochMs = (v: unknown) => { const n = Number(v); return !n ? Date.now() : n < 1e12 ? n * 1000 : n; };

/** ScreenConnect host join link. VERIFY the "All Machines" group name on your instance. */
export function scJoinUrl(base: string | undefined, sessionId: string | undefined) {
  if (!base || !sessionId || !/^[0-9a-f-]{36}$/i.test(sessionId)) return undefined;
  return `${base.replace(/\/$/, "")}/Host#Access/All%20Machines//${sessionId}/Join`;
}
/** NinjaOne web-app deep links. VERIFY the hash routes on your instance. */
export function ninjaLinks(base: string) {
  const b = base.replace(/\/$/, "");
  return {
    ticket: (id: number) => `${b}/#/ticketing/ticket/${id}`,
    device: (id: number) => `${b}/#/deviceDashboard/${id}/overview`,
    org: (id: number) => `${b}/#/customerDashboard/${id}/overview`,
  };
}

/** Maps one NinjaOne ticket row (board run result) to the bridge shape. Field names VERIFY. */
export function mapTicket(t: Record<string, any>, now = Date.now(), sla = DEFAULT_SLA) {
  const priority = normPriority(t.priority ?? t.severity);
  const createdAt = epochMs(t.createTime ?? t.createdAt ?? t.created);
  return {
    id: Number(t.id),
    subject: String(t.summary ?? t.subject ?? t.title ?? `Ticket ${t.id}`),
    description: String(t.description?.body ?? t.description ?? "").slice(0, 2000),
    status: String(t.status?.displayName ?? t.status?.name ?? t.status ?? "Open"),
    priority,
    customerId: Number(t.clientId ?? t.organizationId ?? t.organization?.id ?? 0) || undefined,
    deviceId: Number(t.nodeId ?? t.deviceId ?? t.device?.id ?? 0) || undefined,
    requester: String(t.requester?.name ?? t.requesterName ?? t.requester ?? ""),
    assignee: String(t.assignedAppUser?.name ?? t.assignee ?? ""),
    createdAt: new Date(createdAt).toISOString(),
    slaDueAt: new Date(createdAt + (sla[priority] ?? 24) * 3600_000).toISOString(),
    overdue: now > createdAt + (sla[priority] ?? 24) * 3600_000,
  };
}

let cache: { at: number; data: unknown } | undefined;

export async function getBridge(force = false) {
  if (!force && cache && Date.now() - cache.at < 30_000) return cache.data;
  const cfg = loadBridgeConfig();
  const library = loadLibrary();
  const base = {
    generatedAt: new Date().toISOString(),
    connectors: snapshot().map(s => ({ id: s.id, name: s.name, mark: s.mark, health: s.health })),
    apps: safeLinks(cfg.apps),
    scripts: library.map(s => ({ id: s.id, title: s.title, description: s.description, modes: Object.keys(s.modes) })),
    feed: tasks.list(12).map(t => ({ at: t.createdAt, text: `${t.title} · ${t.status}` })),
  };
  if (!ninja.isConfigured()) { cache = { at: Date.now(), data: { demo: true, ...base } }; return cache.data; }

  const warnings: string[] = [];
  const soft = async <T>(label: string, f: () => Promise<T>, d: T) => { try { return await f(); } catch (e) { warnings.push(`${label}: ${(e as Error).message.slice(0, 160)}`); return d; } };
  const nBase = vault.get("ninjaone.baseUrl") ?? "https://app.ninjarmm.com";
  const nl = ninjaLinks(nBase);
  const sla = { ...DEFAULT_SLA, ...cfg.slaHours };

  const [orgs, devices, alerts, rawTickets, scSessions] = await Promise.all([
    soft("organizations", () => ninja.listOrganizations(), []),
    soft("devices", () => ninja.listDevices(), []),
    soft("alerts", () => ninja.listAlerts() as Promise<any[]>, [] as any[]),
    soft("tickets", () => ninja.listOpenTickets(cfg.ticketBoardId ?? 1), [] as any[]),
    screenconnect.isConfigured() ? soft("screenconnect", () => screenconnect.listAccessSessions() as Promise<any[]>, [] as any[]) : Promise.resolve([] as any[]),
  ]);

  const scBase = vault.get("screenconnect.baseUrl");
  const scByName = new Map<string, string>();
  for (const s of Array.isArray(scSessions) ? scSessions : []) if (s?.Name && s?.SessionID) scByName.set(String(s.Name).toLowerCase(), String(s.SessionID));
  const devById = new Map(devices.map(d => [d.id, d]));
  const now = Date.now();

  const tickets = (Array.isArray(rawTickets) ? rawTickets : []).map(raw => {
    const t = mapTicket(raw, now, sla);
    const dev = t.deviceId ? devById.get(t.deviceId) : undefined;
    const deviceName = dev?.systemName ?? String(raw.nodeName ?? raw.deviceName ?? "");
    return {
      ...t,
      customerId: t.customerId ?? dev?.organizationId,
      deviceName: deviceName || undefined,
      links: {
        ninjaTicket: nl.ticket(t.id),
        ninjaDevice: t.deviceId ? nl.device(t.deviceId) : undefined,
        // Exact join link when the API extension is set up; otherwise the Host page (launch-only mode).
        screenconnect: scJoinUrl(scBase, scByName.get(deviceName.toLowerCase())) ?? (scBase ? `${scBase.replace(/\/$/, "")}/Host#Access` : undefined),
      },
      recommend: recommend(`${t.subject} ${t.description}`, cfg.scriptRules, library),
    };
  }).sort((a, b) => a.slaDueAt.localeCompare(b.slaDueAt));

  const sevOf = (a: any) => String(a.severity ?? a.priority ?? "").toUpperCase();
  const customers = orgs.map(o => {
    const devs = devices.filter(d => d.organizationId === o.id);
    const online = devs.filter(d => !d.offline).length;
    const orgAlerts = alerts.filter(a => devById.get(a.deviceId)?.organizationId === o.id);
    const crit = orgAlerts.filter(a => /CRIT/.test(sevOf(a))).length;
    const open = tickets.filter(t => t.customerId === o.id);
    const extra = cfg.customers?.[o.name] ?? cfg.customers?.[String(o.id)] ?? {};
    return {
      id: o.id, name: o.name, tier: extra.tier, devices: devs.length, online, alerts: orgAlerts.length, tickets: open.length,
      health: crit || open.some(t => t.overdue) ? "crit" : orgAlerts.length || online < devs.length * 0.9 ? "warn" : "ok",
      contact: extra.contact, links: [{ label: "NinjaOne organization", url: nl.org(o.id) }, ...safeLinks(extra.links)], docs: safeLinks(extra.docs),
    };
  });

  const alertList = alerts.slice(0, 40).map(a => ({
    severity: /CRIT/.test(sevOf(a)) ? "crit" : /MAJOR|HIGH|WARN/.test(sevOf(a)) ? "warn" : "info",
    text: `${devById.get(a.deviceId)?.systemName ?? "device"} · ${String(a.message ?? a.subject ?? "alert").slice(0, 120)}`,
    customerId: devById.get(a.deviceId)?.organizationId,
  }));

  const closedSoFar = tickets.length || 1;
  const data = {
    demo: false, ...base, warnings, customers, tickets, alerts: alertList,
    fleet: {
      total: devices.length, online: devices.filter(d => !d.offline).length,
      patched: null, // needs the os-patches query report; shown as "—" until wired
      alerts: { crit: alertList.filter(a => a.severity === "crit").length, warn: alertList.filter(a => a.severity === "warn").length, info: alertList.filter(a => a.severity === "info").length },
      slaMet: Math.round(100 * tickets.filter(t => !t.overdue).length / closedSoFar),
      openTickets: tickets.length,
    },
  };
  cache = { at: Date.now(), data };
  return data;
}

/** Turns a bridge "Launch" click into a normal agent task: gates, log and ticket note still apply. */
export function launchFromBridge(b: { ticketId?: number; deviceId?: number; deviceName?: string; scriptId: string; mode: string }, who: string) {
  const s = loadLibrary().find(x => x.id === b.scriptId);
  if (!s) throw new Error("unknown library script");
  if (!s.modes[b.mode]) throw new Error(`script ${s.id} has no mode ${b.mode}`);
  const device = b.deviceId ? `NinjaOne device id ${Number(b.deviceId)}` : b.deviceName ? `device named "${String(b.deviceName).replace(/["\n\r]/g, "").slice(0, 64)}"` : "";
  if (!device) throw new Error("device required");
  const ticket = b.ticketId ? Number(b.ticketId) : undefined;
  const prompt = `Run library script ${s.id} in ${b.mode} mode on ${device}${ticket ? ` for NinjaOne ticket #${ticket}` : ""}. ` +
    (b.mode === "report" ? "Report what it finds and recommend whether apply mode is warranted." : "Run report mode first if it has not run in this task, then apply, and report before/after numbers.") +
    " Launched from the Command Bridge.";
  return tasks.create(`🛰 ${s.title} (${b.mode})${ticket ? ` · #${ticket}` : ""}`, prompt, who, ticket).task;
}

/**
 * Built-in playbooks: the Utilities buttons without Claude (no API key, no cost).
 * Each playbook is a fixed sequence of the same tool calls the agent uses, run through
 * execute(), so every step still goes through the approval gates, the .txt log, the
 * PDF report and the NinjaOne internal note. Rules are written in code instead of judged
 * by the model; anything that needs judgment is listed as a finding for you to decide.
 */
import { tasks, type Task } from "./tasks.js";
import type { TaskLog } from "./tasklog.js";
import { execute, completeTask, type Finished, type Finding } from "./agent.js";
import { ninja } from "./connectors/ninjaone.js";

type Ctx = { task: Task; log: TaskLog; device?: string; findings: Finding[]; lines: string[] };
type Playbook = { title: string; needsDevice: boolean; run: (c: Ctx) => Promise<void> };

const SEC = /critical|important|security/i;

async function call(c: Ctx, tool: string, input: any): Promise<any> {
  const out = await execute(c.task, c.log, tool, input);
  if (out.startsWith("ERROR")) throw new Error(out);
  if (out.startsWith("DENIED")) return { denied: out };
  try { return JSON.parse(out); } catch { return out; }
}

/** Accepts a Ninja device id or a device name. */
async function resolveDevice(c: Ctx): Promise<{ id: number; name: string }> {
  const d = (c.device ?? "").trim();
  if (!d) throw new Error("enter a device (Ninja device id or name) first");
  if (/^\d+$/.test(d)) { const dev: any = await ninja.getDevice(Number(d)); return { id: Number(d), name: dev?.systemName ?? d }; }
  const all = await ninja.listDevices();
  const hit = all.find(x => x.systemName?.toLowerCase() === d.toLowerCase()) ?? all.find(x => x.systemName?.toLowerCase().includes(d.toLowerCase()));
  if (!hit) throw new Error(`no NinjaOne device named "${d}"`);
  return { id: hit.id, name: hit.systemName };
}

const f = (c: Ctx, severity: Finding["severity"], device: string, finding: string, action: string) => c.findings.push({ severity, device, finding, action });

function healthFindings(c: Ctx, name: string, h: any) {
  for (const d of h.disks ?? []) if (d.pct_free < 15) f(c, d.pct_free < 8 ? "critical" : "warning", name, `${d.drive} only ${d.pct_free}% free (${d.free_gb} GB)`, "Run PC cleanup; check large folders");
  if (h.pending_reboot) f(c, "warning", name, "Reboot pending", "Schedule a reboot outside business hours");
  if (h.uptime_days > 30) f(c, "info", name, `Up ${h.uptime_days} days`, "Reboot during the next maintenance window");
  if (h.defender && h.defender.realtime === false) f(c, "critical", name, "Defender real-time protection is off", "Turn it back on / check the AV policy");
  if (h.defender?.sig_age_days > 3) f(c, "warning", name, `Defender signatures ${h.defender.sig_age_days} days old`, "Force a signature update");
  if (h.bitlocker_c && !/^On$/i.test(h.bitlocker_c)) f(c, "warning", name, `BitLocker on C: is ${h.bitlocker_c}`, "Enable BitLocker / escrow the key");
  for (const p of h.physical_disks ?? []) if (p.health && !/healthy/i.test(p.health)) f(c, "critical", name, `Disk ${p.name ?? ""} health ${p.health}`, "Back up and replace the disk");
  if ((h.stopped_auto_services ?? []).length) f(c, "info", name, `Stopped automatic services: ${h.stopped_auto_services.join(", ")}`, "Check whether they should be running");
  for (const e of h.top_error_sources_24h ?? []) if (e.Count >= 20) f(c, "info", name, `${e.Count} errors in 24h from ${e.source}`, "Review the event log");
}

const PLAYBOOKS: Record<string, Playbook> = {
  cleanup: { title: "PC cleanup", needsDevice: true, run: async c => {
    const d = await resolveDevice(c);
    const r = await call(c, "ninja_run_library_script", { device_id: d.id, script_id: "pc-cleanup", mode: "report", reason: "measure reclaimable space" });
    const h0 = await call(c, "ninja_run_library_script", { device_id: d.id, script_id: "health-check", mode: "report", reason: "disk space before" });
    const c0 = (h0.disks ?? []).find((x: any) => /^C:/i.test(x.drive));
    c.lines.push(`Reclaimable: ${r.reclaimable_mb} MB. C: ${c0 ? `${c0.pct_free}% free (${c0.free_gb} GB)` : "unknown"}.`);
    if (r.reclaimable_mb > 500 || (c0 && c0.pct_free < 15)) {
      const a = await call(c, "ninja_run_library_script", { device_id: d.id, script_id: "pc-cleanup", mode: "apply", reason: `reclaim ~${r.reclaimable_mb} MB` });
      if (a.denied) c.lines.push("Cleanup not applied (denied)."); else c.lines.push(`Cleanup applied: freed ${a.freed_mb} MB, ${a.free_gb_now} GB free now.`);
      const h1 = await call(c, "ninja_run_library_script", { device_id: d.id, script_id: "health-check", mode: "report", reason: "disk space after" });
      healthFindings(c, d.name, h1);
    } else { c.lines.push("Below the cleanup threshold (500 MB and 15% free); nothing removed."); healthFindings(c, d.name, h0); }
  } },
  health: { title: "Health check", needsDevice: true, run: async c => {
    const d = await resolveDevice(c);
    const h = await call(c, "ninja_run_library_script", { device_id: d.id, script_id: "health-check", mode: "report", reason: "health check" });
    c.lines.push(`${h.computer ?? d.name}: ${h.os}, up ${h.uptime_days} days.`);
    healthFindings(c, d.name, h);
  } },
  updates: { title: "Windows updates", needsDevice: true, run: async c => {
    const d = await resolveDevice(c);
    const patches = await call(c, "ninja_pending_patches", { device_id: d.id, reason: "list pending OS patches" });
    const w = await call(c, "ninja_run_library_script", { device_id: d.id, script_id: "windows-updates", mode: "report", reason: "list available updates" });
    const avail: any[] = w.available ?? [];
    const sec = avail.filter(u => SEC.test(`${u.severity} ${u.title}`));
    c.lines.push(`${avail.length} update(s) available (${sec.length} security). Ninja pending patches: ${Array.isArray(patches) ? patches.length : (patches?.results?.length ?? "?")}.`);
    for (const u of avail) f(c, SEC.test(`${u.severity} ${u.title}`) ? "critical" : "info", d.name, `${u.title}${u.kb ? ` (KB${u.kb})` : ""}`, u.reboot ? "Install; needs a reboot" : "Install");
    if (sec.length) {
      const a = await call(c, "ninja_apply_patches", { device_id: d.id, reason: `${sec.length} security update(s) pending` });
      c.lines.push(a?.denied ? "Install not approved." : "Patch install requested through NinjaOne (no forced reboot).");
    }
  } },
  readiness: { title: "Entra/Intune readiness", needsDevice: true, run: async c => {
    const d = await resolveDevice(c);
    const r = await call(c, "ninja_run_library_script", { device_id: d.id, script_id: "entra-readiness", mode: "report", reason: "migration readiness" });
    const j = r.join ?? {};
    c.lines.push(`${r.computer ?? d.name}: ${r.os}. AzureAdJoined=${j.AzureAdJoined} DomainJoined=${j.DomainJoined} (${j.DomainName ?? "-"}).`);
    if (!r.tpm?.present || !r.tpm?.ready) f(c, "critical", d.name, "TPM missing or not ready", "Enable TPM 2.0 in firmware (needed for Autopilot/Windows 11)");
    if (r.secure_boot !== true) f(c, "warning", d.name, "Secure Boot off or unsupported", "Enable Secure Boot in UEFI");
    if (/YES/i.test(j.DomainJoined)) f(c, "warning", d.name, "Device is on-prem AD joined", "Plan reset + Autopilot (no in-place hybrid-to-Entra conversion)");
    if (!r.mdm_enrollment) f(c, "warning", d.name, "Not enrolled in Intune", "Enroll during the Autopilot re-provision");
    if ((r.mapped_drives ?? []).length) f(c, "info", d.name, `Mapped drives: ${r.mapped_drives.join(", ")}`, "Move to SharePoint/OneDrive or re-map via Intune");
    if ((r.printers ?? []).length) f(c, "info", d.name, `Printers: ${r.printers.join(", ")}`, "Recreate via Universal Print or an Intune script");
    if ((r.profiles ?? []).length > 1) f(c, "info", d.name, `${r.profiles.length} local profiles`, "Back up user data (OneDrive KFM) before reset");
    if (r.applied_gpo_lines > 0) f(c, "info", d.name, `${r.applied_gpo_lines} computer GPO lines applied`, "Map GPOs to Intune settings (Group Policy analytics)");
  } },
  alerts: { title: "Alert triage", needsDevice: false, run: async c => {
    const a = await call(c, "ninja_list_alerts", { reason: "triage" });
    const list: any[] = Array.isArray(a) ? a : (a?.results ?? []);
    const groups = new Map<string, number>();
    for (const x of list) { const k = `${x.severity ?? x.sourceType ?? "alert"}`; groups.set(k, (groups.get(k) ?? 0) + 1); }
    c.lines.push(`${list.length} active alert(s)${groups.size ? `: ${[...groups].map(([k, n]) => `${n} ${k}`).join(", ")}` : ""}.`);
    for (const x of list.slice(0, 100)) f(c, /crit|major|high/i.test(`${x.severity}`) ? "critical" : /mod|medium|minor/i.test(`${x.severity}`) ? "warning" : "info", `${x.deviceId ?? x.device?.systemName ?? "-"}`, `${x.message ?? x.subject ?? x.sourceName ?? "alert"}`, "Review in NinjaOne");
  } },
  phishing: { title: "Phishing review", needsDevice: false, run: async c => {
    const r = await call(c, "ironscales_list_incidents", { period: "last_week", reason: "weekly review" });
    const list: any[] = r?.incidents ?? r?.results ?? (Array.isArray(r) ? r : []);
    const open = list.filter(i => !/closed|resolved/i.test(`${i.state ?? i.status ?? ""}`));
    c.lines.push(`${list.length} incident(s) last week, ${open.length} open. Nothing was classified: classify in IRONSCALES (or with Claude mode) after review.`);
    for (const i of open.slice(0, 100)) f(c, /high|attack/i.test(`${i.risk ?? i.severity ?? ""}`) ? "critical" : "warning", `${i.recipient_email ?? i.affected_mailboxes_count ?? "-"}`, `${i.subject ?? i.email_subject ?? "incident"} from ${i.sender_email ?? i.sender ?? "?"} (id ${i.incident_id ?? i.id})`, "Review and classify");
  } },
  dnsaudit: { title: "Mail DNS audit", needsDevice: false, run: async c => {
    const zones: any[] = await call(c, "cloudflare_list_zones", { reason: "audit" });
    for (const z of zones) {
      const r = await call(c, "cloudflare_mail_audit", { zone_id: z.id, zone_name: z.name, reason: "SPF/DKIM/DMARC/MX" });
      for (const i of r.issues ?? []) f(c, /no SPF|no DMARC|multiple SPF|no MX/i.test(i) ? "critical" : "warning", z.name, i,
        /no DMARC/.test(i) ? `Add TXT _dmarc.${z.name} "v=DMARC1; p=quarantine; rua=mailto:dmarc@${z.name}"` :
        /p=none/.test(i) ? "Move DMARC to p=quarantine after checking reports" :
        /no SPF/.test(i) ? `Add TXT ${z.name} "v=spf1 include:spf.protection.outlook.com -all" (adjust senders)` :
        /DKIM/.test(i) ? "Enable DKIM in Microsoft 365 Defender and add the two CNAME selectors" : "Fix the record");
    }
    c.lines.push(`${zones.length} domain(s) checked. DNS was not changed.`);
  } },
  github: { title: "GitHub security", needsDevice: false, run: async c => {
    const alerts: any[] = await call(c, "github_dependabot_alerts", { reason: "security review" });
    for (const a of alerts) f(c, /critical|high/i.test(a.severity) ? "critical" : "warning", a.repo, `${a.package}: ${a.summary}`, "Merge the Dependabot PR or upgrade");
    const repos: any[] = await call(c, "github_list_repos", { reason: "find recent repos" });
    let failed = 0;
    for (const r of repos.slice(0, 5)) { const runs: any[] = await call(c, "github_failed_runs", { repo: r.name, reason: "failed CI" }); failed += runs.length; for (const w of runs.slice(0, 3)) f(c, "info", r.name, `Failed run: ${w.name} on ${w.branch}`, w.url); }
    c.lines.push(`${alerts.length} open Dependabot alert(s); ${failed} failed run(s) in the 5 most recently pushed repos.`);
  } },
  wordpress: { title: "WordPress plugins", needsDevice: false, run: async c => {
    const sites: any[] = await call(c, "wordpress_list_sites", { reason: "audit" });
    for (const s of sites) {
      const url = s.url ?? s;
      const pl: any[] = await call(c, "wordpress_plugins", { site: url, reason: "plugin audit" });
      const inactive = pl.filter(p => p.status !== "active");
      c.lines.push(`${url}: ${pl.length} plugins, ${inactive.length} inactive.`);
      for (const p of inactive) f(c, "info", url, `Inactive plugin ${p.name} ${p.version}`, "Delete if not needed (inactive plugins can still be exploited)");
    }
  } },
};

export const playbookIds = Object.keys(PLAYBOOKS);

export async function runPlaybook(taskId: string, id: string, device?: string) {
  const task = tasks.get(taskId)!;
  const log = tasks.log(taskId)!;
  const pb = PLAYBOOKS[id];
  tasks.update(taskId, { status: "running" });
  log.info(`playbook "${pb.title}" (built-in, no Claude)${device ? ` on ${device}` : ""}`);
  const c: Ctx = { task, log, device, findings: [], lines: [] };
  try {
    await pb.run(c);
    const order = { critical: 0, warning: 1, info: 2 } as const;
    c.findings.sort((a, b) => order[a.severity] - order[b.severity]);
    const top = c.findings.filter(x => x.severity !== "info").slice(0, 10);
    const summary = `${pb.title}${device ? ` on ${device}` : ""}: ${c.lines.join(" ")} ${c.findings.length} finding(s).`;
    const finished: Finished = {
      summary,
      findings: c.findings,
      ticket_note: [`${pb.title} (XIT Console, automated)`, ...c.lines, ...(top.length ? ["", "Needs attention:", ...top.map(x => `- [${x.severity}] ${x.device}: ${x.finding} -> ${x.action}`)] : ["", "No issues needing attention."])].join("\n"),
    };
    await completeTask(taskId, finished);
  } catch (e) {
    log.error((e as Error).message);
    tasks.update(taskId, { status: "failed", error: (e as Error).message, finishedAt: new Date().toISOString() });
  }
}

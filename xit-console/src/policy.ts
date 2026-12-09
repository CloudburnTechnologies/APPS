import { config } from "./config.js";

/**
 * Approval gates. Enforced in code, not by the model: every tool call is
 * classified here BEFORE it runs, and anything gated is parked until the
 * admin approves it in the dashboard.
 *
 * Gates (agreed with the admin):
 *   new_account  - creating any user, service account, mailbox, API client
 *   new_service  - connecting/enabling a new service or integration
 *   cost         - licenses, subscriptions, purchases, anything that adds fees
 *   user_impact  - anything users feel: reboots, logoffs, patch installs that may
 *                  restart, app removal, policy/config changes, password resets
 *   destructive  - delete / wipe / retire / reset / disable
 *   server_hours - server reboot or service stop during business hours
 *   unknown      - free-form commands we can't classify (always asks)
 */

export type Gate = "new_account" | "new_service" | "cost" | "user_impact" | "destructive" | "server_hours" | "unknown";

export interface Classification {
  readOnly: boolean;
  gates: Gate[];
  reasons: string[];
}

export interface ActionContext {
  tool: string;
  input: Record<string, unknown>;
  deviceRole?: "workstation" | "server" | "unknown";
  /** declared impact from the script library, if a library script is used */
  declared?: { readOnly?: boolean; gates?: Gate[] };
  now?: Date;
}

const DESTRUCTIVE = /\b(Remove-(Item|ADUser|ADComputer|Mailbox|MgUser|MgDevice|AppxPackage)|Uninstall-|Format-Volume|Clear-Disk|Reset-ComputerMachinePassword|Disable-(ADAccount|LocalUser|BitLocker)|wipe|retire|Stop-Computer|rm\s+-rf|del\s+\/[sq]|rd\s+\/s)\b/i;
const REBOOT = /\b(Restart-Computer|shutdown(\.exe)?\s+\/[rsg]|Restart-Service|Stop-Service|logoff|Invoke-WUJob.*-AutoReboot|-AutoReboot)\b/i;
const ACCOUNT = /\b(New-(ADUser|LocalUser|Mailbox|MgUser|MgServicePrincipal|MgApplication)|net\s+user\s+\S+\s+\S+\s+\/add|Add-LocalGroupMember)\b/i;
const COST = /\b(Set-MgUserLicense|assignLicense|New-MgSubscription|purchase|subscribe|Add-.*License)\b/i;
const CONFIG = /\b(Set-ItemProperty\s+.*HKLM|Set-GPRegistryValue|Set-ExecutionPolicy|Set-NetFirewall|netsh|bcdedit|Set-ADUser|Set-ADAccountPassword|Set-LocalUser)\b/i;

export function inBusinessHours(d = new Date()): boolean {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: config.businessHours.tz, hour: "numeric", hour12: false, weekday: "short" }).formatToParts(d);
  const hour = Number(parts.find(p => p.type === "hour")?.value ?? "0") % 24;
  const wd = parts.find(p => p.type === "weekday")?.value ?? "Mon";
  const weekend = wd === "Sat" || wd === "Sun";
  return !weekend && hour >= config.businessHours.start && hour < config.businessHours.end;
}

/** Per-tool static rules. Tools not listed here are treated as unknown + gated. */
const TOOL_RULES: Record<string, { readOnly: boolean; gates?: Gate[] }> = {
  ninja_list_devices: { readOnly: true },
  ninja_get_device: { readOnly: true },
  ninja_list_alerts: { readOnly: true },
  ninja_device_activities: { readOnly: true },
  ninja_pending_patches: { readOnly: true },
  ninja_get_ticket: { readOnly: true },
  sc_list_sessions: { readOnly: true },
  graph_list_users: { readOnly: true },
  graph_list_devices: { readOnly: true },
  graph_list_licenses: { readOnly: true },
  docs_search: { readOnly: true },
  library_list_scripts: { readOnly: true },
  // writes that are internal-only (no user impact): drafting an internal ticket note
  ninja_add_internal_note: { readOnly: false },
  report_generate_pdf: { readOnly: false },
  // device actions: classified dynamically below
  ninja_run_library_script: { readOnly: false },
  ninja_run_powershell: { readOnly: false },
  sc_send_command: { readOnly: false },
  ninja_apply_patches: { readOnly: false, gates: ["user_impact"] },
  ninja_reboot_device: { readOnly: false, gates: ["user_impact"] },
  graph_assign_license: { readOnly: false, gates: ["cost", "user_impact"] },
  graph_create_user: { readOnly: false, gates: ["new_account", "cost"] },
  connector_add: { readOnly: false, gates: ["new_service"] },
  // IRONSCALES
  ironscales_list_incidents: { readOnly: true },
  ironscales_incident_details: { readOnly: true },
  ironscales_classify_incident: { readOnly: false, gates: ["user_impact"] }, // remediates mail in user mailboxes
  // Cloudflare
  cloudflare_list_zones: { readOnly: true },
  cloudflare_list_dns: { readOnly: true },
  cloudflare_mail_audit: { readOnly: true },
  cloudflare_change_dns: { readOnly: false, gates: ["user_impact"] }, // DNS changes can break mail/web
  // GitHub
  github_list_repos: { readOnly: true },
  github_failed_runs: { readOnly: true },
  github_dependabot_alerts: { readOnly: true },
  // WordPress
  wordpress_list_sites: { readOnly: true },
  wordpress_plugins: { readOnly: true },
  wordpress_set_plugin_status: { readOnly: false, gates: ["user_impact"] },
  // Microsoft Graph / Intune actions
  graph_intune_sync: { readOnly: false },
  graph_intune_reboot: { readOnly: false, gates: ["user_impact"] },
  graph_intune_wipe: { readOnly: false, gates: ["destructive", "user_impact"] },
  graph_revoke_sessions: { readOnly: false, gates: ["user_impact"] },
  graph_disable_user: { readOnly: false, gates: ["user_impact", "destructive"] },
  // spending past the Claude budget
  budget_continue: { readOnly: false, gates: ["cost"] },
};

export function classify(ctx: ActionContext): Classification {
  const rule = TOOL_RULES[ctx.tool];
  const gates = new Set<Gate>(rule?.gates ?? []);
  const reasons: string[] = [];
  if (!rule) { gates.add("unknown"); reasons.push(`tool ${ctx.tool} has no policy rule`); }

  // Library scripts carry their own declared impact
  if (ctx.declared) {
    for (const g of ctx.declared.gates ?? []) { gates.add(g); reasons.push(`script declares ${g}`); }
  }

  // Inspect any command text that will reach a device
  const cmd = String(ctx.input.command ?? ctx.input.script ?? "");
  if (cmd) {
    if (ctx.tool === "ninja_run_powershell" || ctx.tool === "sc_send_command") {
      gates.add("unknown"); reasons.push("free-form command: always previewed for approval");
    }
    if (DESTRUCTIVE.test(cmd)) { gates.add("destructive"); reasons.push("destructive command pattern"); }
    if (REBOOT.test(cmd)) { gates.add("user_impact"); reasons.push("reboot/logoff/service stop"); }
    if (ACCOUNT.test(cmd)) { gates.add("new_account"); reasons.push("creates an account"); }
    if (COST.test(cmd)) { gates.add("cost"); reasons.push("license/subscription change"); }
    if (CONFIG.test(cmd)) { gates.add("user_impact"); reasons.push("system/user configuration change"); }
  }

  const rebooting = gates.has("user_impact") && (REBOOT.test(cmd) || ["ninja_reboot_device", "ninja_apply_patches", "graph_intune_reboot"].includes(ctx.tool));
  if (rebooting && ctx.deviceRole === "server" && inBusinessHours(ctx.now)) {
    gates.add("server_hours"); reasons.push("server restart during business hours");
  }

  const readOnly = (rule?.readOnly ?? false) && (ctx.declared?.readOnly ?? true) && gates.size === 0;
  return { readOnly, gates: [...gates], reasons };
}

export const needsApproval = (c: Classification) => c.gates.length > 0;

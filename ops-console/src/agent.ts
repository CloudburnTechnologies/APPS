import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { vault } from "./vault.js";
import { classify, needsApproval, type Gate } from "./policy.js";
import { tasks, type Task } from "./tasks.js";
import type { TaskLog } from "./tasklog.js";
import { ninja } from "./connectors/ninjaone.js";
import { screenconnect } from "./connectors/screenconnect.js";
import { graphAll } from "./connectors/graph.js";
import { loadLibrary, parseResult, scriptMap } from "./library.js";
import { buildTaskReport } from "./reports.js";

/**
 * The operations agent. Manual tool-use loop on the Claude Messages API so
 * every tool call passes through policy.classify() and the approval queue
 * before anything touches a device, and every step lands in the .txt log.
 */

const SYSTEM = `You are the CloudBurn Ops Console agent, an MSP systems administrator working for the admin through NinjaOne, ScreenConnect and Microsoft 365/Intune.

How you work:
- Investigate before acting: identify the exact device(s) first and confirm the device name, organization and online state from NinjaOne.
- Prefer library scripts (library_list_scripts) over free-form PowerShell. Run "report" mode before "apply"/"install" mode and include the report numbers in your reasoning.
- Every action is logged, and actions that are destructive, affect users, create accounts, add services or cost money are automatically held for the admin's approval. You don't need to ask in chat; just call the tool and explain in its "reason" field why it is needed. If an approval is denied, do not retry the same action in another form; record it and move on.
- Never invent device IDs, ticket numbers, results or outputs. If a tool fails or times out, say so plainly in the findings.
- Do not print, request or handle credentials. Connector authentication is handled outside of you.
- Finish every task by calling finish_task exactly once with: a 2-4 sentence summary, a findings list (each with severity info|warning|critical, the device, what you found and what you did or recommend), and an internal ticket note written for a technician (plain text, past tense, what was checked, what was done, results, follow-ups).`;

type ToolDef = Anthropic.Beta.BetaTool;
const S = (props: Record<string, unknown>, required: string[] = []) =>
  ({ type: "object" as const, properties: props, required, additionalProperties: false });

const TOOLS: ToolDef[] = [
  { name: "ninja_list_devices", description: "List NinjaOne devices with details. Optional NinjaOne device filter (df), e.g. 'class in (WINDOWS_WORKSTATION)' or 'org = 12'.", input_schema: S({ filter: { type: "string" } }) },
  { name: "ninja_get_device", description: "Get one NinjaOne device by id.", input_schema: S({ device_id: { type: "integer" } }, ["device_id"]) },
  { name: "ninja_list_alerts", description: "List active NinjaOne alerts across all devices.", input_schema: S({}) },
  { name: "ninja_device_activities", description: "Recent activity log for a device (script results, patches, reboots).", input_schema: S({ device_id: { type: "integer" } }, ["device_id"]) },
  { name: "ninja_pending_patches", description: "Pending OS patches for a device.", input_schema: S({ device_id: { type: "integer" } }, ["device_id"]) },
  { name: "ninja_get_ticket", description: "Read a NinjaOne ticket.", input_schema: S({ ticket_id: { type: "integer" } }, ["ticket_id"]) },
  { name: "library_list_scripts", description: "List the approved PowerShell script library with ids, modes and declared impact.", input_schema: S({}) },
  { name: "ninja_run_library_script", description: "Run a library script on a device through NinjaOne and wait for its output.", input_schema: S({ device_id: { type: "integer" }, script_id: { type: "string" }, mode: { type: "string" }, reason: { type: "string" } }, ["device_id", "script_id", "mode", "reason"]) },
  { name: "ninja_run_powershell", description: "Run free-form PowerShell on a device through NinjaOne (always held for approval). Use only when no library script fits.", input_schema: S({ device_id: { type: "integer" }, command: { type: "string" }, reason: { type: "string" } }, ["device_id", "command", "reason"]) },
  { name: "ninja_apply_patches", description: "Install pending OS patches through NinjaOne (held for approval: may restart).", input_schema: S({ device_id: { type: "integer" }, reason: { type: "string" } }, ["device_id", "reason"]) },
  { name: "ninja_reboot_device", description: "Reboot a device through NinjaOne (held for approval).", input_schema: S({ device_id: { type: "integer" }, reason: { type: "string" } }, ["device_id", "reason"]) },
  { name: "sc_list_sessions", description: "List ScreenConnect access sessions. Optional session filter expression.", input_schema: S({ filter: { type: "string" } }) },
  { name: "sc_send_command", description: "Send a backstage command to a ScreenConnect access session (always held for approval). Output appears in the session event log.", input_schema: S({ session_id: { type: "string" }, command: { type: "string" }, reason: { type: "string" } }, ["session_id", "command", "reason"]) },
  { name: "graph_list_users", description: "List Microsoft 365 users (displayName, UPN, accountEnabled, assigned licenses).", input_schema: S({}) },
  { name: "graph_list_devices", description: "List Intune managed devices with compliance state.", input_schema: S({}) },
  { name: "graph_list_licenses", description: "List tenant license SKUs with consumed/available counts.", input_schema: S({}) },
  { name: "docs_search", description: "Search the internal documentation (including the imported OneNote) for a phrase.", input_schema: S({ query: { type: "string" } }, ["query"]) },
  {
    name: "finish_task", description: "Finish the task with the final summary, findings and internal ticket note.",
    input_schema: S({
      summary: { type: "string" },
      findings: { type: "array", items: S({ severity: { type: "string", enum: ["info", "warning", "critical"] }, device: { type: "string" }, finding: { type: "string" }, action: { type: "string" } }, ["severity", "device", "finding", "action"]) },
      ticket_note: { type: "string" },
    }, ["summary", "findings", "ticket_note"]),
  },
];

const clip = (s: string, n = 20000) => (s.length > n ? `${s.slice(0, n)}\n…[truncated ${s.length - n} chars]` : s);

async function deviceRole(id?: number): Promise<"workstation" | "server" | "unknown"> {
  if (!id) return "unknown";
  try { const d = await ninja.getDevice(id); return /SERVER/i.test(d.nodeClass) ? "server" : "workstation"; } catch { return "unknown"; }
}

function searchDocs(q: string) {
  const hits: string[] = [];
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(md|txt)$/i.test(e.name)) {
        const lines = fs.readFileSync(p, "utf8").split("\n");
        lines.forEach((l, i) => { if (l.toLowerCase().includes(q.toLowerCase()) && hits.length < 40) hits.push(`${path.relative(config.docsDir, p)}:${i + 1}: ${l.trim().slice(0, 200)}`); });
      }
    }
  };
  walk(config.docsDir);
  return hits.length ? hits.join("\n") : "no matches";
}

async function execute(task: Task, log: TaskLog, name: string, input: any): Promise<string> {
  // 1. classify (code-enforced gates)
  let declared: { readOnly?: boolean; gates?: Gate[] } | undefined;
  if (name === "ninja_run_library_script") {
    const s = loadLibrary().find(x => x.id === input.script_id);
    if (!s) return `ERROR: unknown library script ${input.script_id}`;
    const m = s.modes[input.mode];
    if (!m) return `ERROR: script ${s.id} has no mode "${input.mode}" (modes: ${Object.keys(s.modes).join(", ")})`;
    declared = m;
  }
  const role = await deviceRole(input.device_id);
  const c = classify({ tool: name, input, deviceRole: role, declared });
  const target = input.device_id ? `ninja:${input.device_id}` : input.session_id ? `sc:${input.session_id}` : "-";
  log.cmd(target, `${name} ${JSON.stringify(input)} :: gates=[${c.gates.join(",")}]`);

  // 2. approval gate
  if (needsApproval(c)) {
    const ap = await tasks.requestApproval({
      taskId: task.id, tool: name, input, target, classification: c,
      summary: `${name} on ${target}: ${input.reason ?? ""}${input.command ? `\n---\n${input.command}` : ""}`,
    });
    if (ap.status !== "approved") return `DENIED by admin${ap.note ? `: ${ap.note}` : ""}. Do not retry this action.`;
  }

  // 3. run
  switch (name) {
    case "ninja_list_devices": return JSON.stringify((await ninja.listDevices(input.filter)).map(d => ({ id: d.id, name: d.systemName, class: d.nodeClass, org: d.organizationId, offline: d.offline, lastContact: d.lastContact })));
    case "ninja_get_device": return JSON.stringify(await ninja.getDevice(input.device_id));
    case "ninja_list_alerts": return JSON.stringify(await ninja.listAlerts());
    case "ninja_device_activities": return JSON.stringify(await ninja.deviceActivities(input.device_id));
    case "ninja_pending_patches": return JSON.stringify(await ninja.pendingOsPatches(input.device_id));
    case "ninja_get_ticket": return JSON.stringify(await ninja.getTicket(input.ticket_id));
    case "library_list_scripts": return JSON.stringify(loadLibrary().map(({ id, title, description, modes, ninjaScriptId }) => ({ id, title, description, modes, uploadedToNinja: !!ninjaScriptId })));
    case "ninja_run_library_script": {
      const s = loadLibrary().find(x => x.id === input.script_id)!;
      if (!s.ninjaScriptId) return `ERROR: script ${s.id} is not uploaded to NinjaOne yet (set its Ninja script id in Utilities > Script library).`;
      const since = Date.now();
      await ninja.runScript(input.device_id, s.ninjaScriptId, `-Mode ${input.mode}`);
      log.info(`script ${s.id} (${input.mode}) dispatched; waiting for result`);
      const out = await ninja.waitForScriptResult(input.device_id, since);
      log.output(clip(out, 8000));
      const parsed = parseResult(out);
      return clip(parsed ? JSON.stringify(parsed) : out);
    }
    case "ninja_run_powershell": {
      const runner = scriptMap()["runner"];
      if (!runner) return "ERROR: OpsConsole-Runner.ps1 is not uploaded to NinjaOne yet (set its Ninja script id as \"runner\" in Utilities > Script library).";
      const since = Date.now();
      const enc = Buffer.from(String(input.command), "utf16le").toString("base64");
      await ninja.runScript(input.device_id, runner, `-EncodedCommand ${enc}`);
      const out = await ninja.waitForScriptResult(input.device_id, since);
      log.output(clip(out, 8000));
      return clip(out);
    }
    case "ninja_apply_patches": await ninja.applyOsPatches(input.device_id); return "patch install requested; check ninja_device_activities for progress";
    case "ninja_reboot_device": await ninja.rebootDevice(input.device_id); return "reboot requested";
    case "sc_list_sessions": return clip(JSON.stringify(await screenconnect.listAccessSessions(input.filter)));
    case "sc_send_command": return clip(JSON.stringify(await screenconnect.sendCommand(input.session_id, input.command)));
    case "graph_list_users": return clip(JSON.stringify(await graphAll("/users?$select=displayName,userPrincipalName,accountEnabled,assignedLicenses&$top=999")));
    case "graph_list_devices": return clip(JSON.stringify(await graphAll("/deviceManagement/managedDevices?$select=deviceName,operatingSystem,osVersion,complianceState,lastSyncDateTime,userPrincipalName,joinType")));
    case "graph_list_licenses": return JSON.stringify(await graphAll("/subscribedSkus?$select=skuPartNumber,consumedUnits,prepaidUnits"));
    case "docs_search": return searchDocs(input.query);
    default: return `ERROR: unknown tool ${name}`;
  }
}

function client() {
  const apiKey = vault.has("anthropic.apiKey") ? vault.get("anthropic.apiKey", "agent") : undefined;
  try { return new Anthropic(apiKey ? { apiKey } : {}); } // falls back to ANTHROPIC_API_KEY / `ant auth login` profile
  catch (e) { throw new Error(`Claude not connected: save anthropic.apiKey in Credentials or run \`ant auth login\` on this machine (${(e as Error).message})`); }
}

export async function runAgentTask(taskId: string) {
  const task = tasks.get(taskId)!;
  const log = tasks.log(taskId)!;
  tasks.update(taskId, { status: "running" });
  const anthropic = client();
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: `${task.prompt}${task.ticketId ? `\n\nNinjaOne ticket: #${task.ticketId}` : ""}` }];
  let finished: { summary: string; findings: unknown[]; ticket_note: string } | undefined;

  try {
    for (let turn = 0; turn < 40 && !finished; turn++) {
      const res = await anthropic.beta.messages.stream({
        model: config.model,
        max_tokens: 32000,
        system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
        tools: TOOLS,
        messages,
        output_config: { effort: "high" },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      }).finalMessage();

      if (res.stop_reason === "refusal") throw new Error(`model declined (${res.stop_details?.category ?? "unspecified"})`);
      messages.push({ role: "assistant", content: res.content });
      for (const b of res.content) if (b.type === "text" && b.text.trim()) log.write("AGENT", b.text.trim());

      if (res.stop_reason === "pause_turn") continue;
      const uses = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if (!uses.length) {
        if (res.stop_reason === "max_tokens") throw new Error("response hit max_tokens");
        messages.push({ role: "user", content: "Call finish_task now with the summary, findings and ticket note." });
        continue;
      }
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const u of uses) {
        if (u.name === "finish_task") { finished = u.input as typeof finished; results.push({ type: "tool_result", tool_use_id: u.id, content: "recorded" }); continue; }
        try {
          const out = await execute(task, log, u.name, u.input);
          results.push({ type: "tool_result", tool_use_id: u.id, content: out });
        } catch (e) {
          log.error(`${u.name}: ${(e as Error).message}`);
          results.push({ type: "tool_result", tool_use_id: u.id, content: `ERROR: ${(e as Error).message}`, is_error: true });
        }
      }
      messages.push({ role: "user", content: results });
    }
    if (!finished) throw new Error("agent stopped without calling finish_task (turn limit)");

    log.info(`SUMMARY: ${finished.summary}`);
    for (const f of finished.findings as any[]) log.info(`FINDING [${f.severity}] ${f.device}: ${f.finding} -> ${f.action}`);
    tasks.update(taskId, { summary: finished.summary, findings: finished.findings });

    if (task.ticketId) {
      try {
        await ninja.addInternalNote(task.ticketId, `${finished.ticket_note}\n\n[Ops Console task ${task.id}]`);
        log.info(`internal note added to ticket #${task.ticketId}`);
      } catch (e) { log.error(`ticket note failed: ${(e as Error).message}`); }
    }
    const report = await buildTaskReport(tasks.get(taskId)!);
    log.info(`report: ${report}`);
    tasks.update(taskId, { status: "done", finishedAt: new Date().toISOString(), reportFile: report });
  } catch (e) {
    log.error((e as Error).message);
    tasks.update(taskId, { status: "failed", error: (e as Error).message, finishedAt: new Date().toISOString() });
  }
}

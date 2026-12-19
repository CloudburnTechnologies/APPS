import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ops-test-"));
process.env.OPS_DATA_DIR = tmp;
process.env.OPS_VAULT_KEY = "a".repeat(64);
process.env.OPS_TZ = "America/New_York";

const { classify, needsApproval } = await import("../src/policy.js");
const { vault } = await import("../src/vault.js");
const { TaskLog, verifyLog, registerSecretForRedaction } = await import("../src/tasklog.js");

const tueNoonNY = new Date("2026-12-08T17:00:00Z");
const sunNY = new Date("2026-12-06T17:00:00Z");

test("read-only tools run without approval", () => {
  const c = classify({ tool: "ninja_list_devices", input: {} });
  assert.equal(needsApproval(c), false); assert.equal(c.readOnly, true);
});

test("report-mode library script runs, apply-mode with declared impact asks", () => {
  assert.equal(needsApproval(classify({ tool: "ninja_run_library_script", input: { mode: "report" }, declared: { readOnly: true, gates: [] } })), false);
  const c = classify({ tool: "ninja_run_library_script", input: { mode: "install" }, declared: { readOnly: false, gates: ["user_impact"] } });
  assert.deepEqual(c.gates, ["user_impact"]);
});

test("free-form PowerShell always asks; destructive and reboot patterns flagged", () => {
  const c = classify({ tool: "ninja_run_powershell", input: { command: "Remove-Item C:\\Users\\bob -Recurse; Restart-Computer -Force" } });
  for (const g of ["unknown", "destructive", "user_impact"]) assert.ok(c.gates.includes(g as any), g);
});

test("accounts, licenses and new services are gated", () => {
  assert.ok(classify({ tool: "graph_create_user", input: {} }).gates.includes("new_account"));
  assert.ok(classify({ tool: "graph_assign_license", input: {} }).gates.includes("cost"));
  assert.ok(classify({ tool: "connector_add", input: {} }).gates.includes("new_service"));
  assert.ok(classify({ tool: "ninja_run_powershell", input: { command: "Set-MgUserLicense -UserId x" } }).gates.includes("cost"));
});

test("unknown tools are gated", () => {
  assert.ok(classify({ tool: "something_new", input: {} }).gates.includes("unknown"));
});

test("server reboot in business hours adds server_hours gate; weekend does not", () => {
  assert.ok(classify({ tool: "ninja_reboot_device", input: {}, deviceRole: "server", now: tueNoonNY }).gates.includes("server_hours"));
  assert.ok(!classify({ tool: "ninja_reboot_device", input: {}, deviceRole: "server", now: sunNY }).gates.includes("server_hours"));
});

test("vault encrypts at rest and lists only masked metadata", () => {
  vault.set("ninjaone.clientSecret", "super-secret-value-123", "ninjaone", "acme", "test");
  const raw = fs.readFileSync(path.join(tmp, "vault.enc.json"), "utf8");
  assert.ok(!raw.includes("super-secret-value-123"));
  assert.equal(vault.get("ninjaone.clientSecret"), "super-secret-value-123");
  assert.ok(!JSON.stringify(vault.list()).includes("super-secret"));
  assert.equal(vault.audit()[0].action, "read");
});

test("task log redacts secrets and detects tampering", () => {
  registerSecretForRedaction("super-secret-value-123");
  const log = new TaskLog("T-test", "unit test", "tester");
  log.cmd("ninja:1", "token=super-secret-value-123 Bearer abc.def.ghi");
  log.output("done");
  const text = fs.readFileSync(log.file, "utf8");
  assert.ok(!text.includes("super-secret-value-123") && !text.includes("abc.def.ghi"));
  assert.equal(verifyLog(log.file), 0);
  fs.writeFileSync(log.file, text.replace("done", "DONE"));
  assert.ok(verifyLog(log.file) > 0);
});

test("approval queue parks the action until the admin decides", async () => {
  const { tasks } = await import("../src/tasks.js");
  const { task } = tasks.create("gate test", "reboot server", "tester");
  const c = classify({ tool: "ninja_reboot_device", input: {}, deviceRole: "server", now: tueNoonNY });
  let resolved = false;
  const p = tasks.requestApproval({ taskId: task.id, tool: "ninja_reboot_device", input: {}, target: "ninja:1", classification: c, summary: "reboot" }).then(a => { resolved = true; return a; });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(resolved, false);
  assert.equal(tasks.get(task.id)!.status, "waiting_approval");
  const pending = tasks.approvals("pending")[0];
  tasks.decide(pending.id, false, "admin", "not during hours");
  const a = await p;
  assert.equal(a.status, "denied");
  assert.match(fs.readFileSync(task.logFile, "utf8"), /APPROVAL.*DENIED.*by=admin/);
});

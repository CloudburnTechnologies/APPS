import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.OPS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "xit-pb-"));
process.env.OPS_VAULT_KEY = "c".repeat(64);
delete process.env.ANTHROPIC_API_KEY;

const { ninja } = await import("../src/connectors/ninjaone.js");
const { cloudflare } = await import("../src/connectors/cloudflare.js");
const { setScriptMap } = await import("../src/library.js");
const { tasks } = await import("../src/tasks.js");
const { runPlaybook } = await import("../src/playbooks.js");
const { claudeAvailable } = await import("../src/agent.js");

const health = { computer: "FRONTDESK-01", os: "Windows 11 Pro 26100", uptime_days: 41, disks: [{ drive: "C:", free_gb: 9, size_gb: 237, pct_free: 4 }],
  defender: { realtime: true, sig_age_days: 0 }, bitlocker_c: "Off", pending_reboot: true, physical_disks: [], top_error_sources_24h: [], stopped_auto_services: [] };

test("no API key: Claude is reported unavailable", () => { assert.equal(claudeAvailable(), false); });

test("health playbook runs through NinjaOne without Claude and finishes with findings + PDF", async () => {
  setScriptMap("health-check", 77);
  const m: any = ninja;
  m.listDevices = async () => [{ id: 1042, systemName: "FRONTDESK-01", nodeClass: "WINDOWS_WORKSTATION", organizationId: 1 }];
  m.getDevice = async () => ({ id: 1042, systemName: "FRONTDESK-01", nodeClass: "WINDOWS_WORKSTATION" });
  m.runScript = async () => undefined;
  m.waitForScriptResult = async () => `noise\n===OPS-RESULT===\n${JSON.stringify(health)}`;
  const { task } = tasks.create("health", "health", "test");
  await runPlaybook(task.id, "health", "frontdesk-01");
  const t = tasks.get(task.id)!;
  assert.equal(t.status, "done", t.error);
  const sev = (t.findings as any[]).map(f => `${f.severity}:${f.finding}`);
  assert.ok(sev.some(s => s.startsWith("critical:C: only 4%")), sev.join(" | "));
  assert.ok(sev.some(s => /Reboot pending/.test(s)));
  assert.ok(sev.some(s => /BitLocker/.test(s)));
  assert.ok(t.reportFile && fs.existsSync(t.reportFile));
  assert.match(fs.readFileSync(t.logFile, "utf8"), /built-in, no Claude/);
});

test("DNS audit playbook lists fixes and changes nothing", async () => {
  const m: any = cloudflare;
  m.listZones = async () => [{ id: "z1", name: "example.com", status: "active" }];
  m.listDns = async () => [{ type: "TXT", name: "example.com", content: "v=spf1 include:spf.protection.outlook.com -all" }, { type: "MX", name: "example.com", content: "mx.example", priority: 0 }];
  let changed = false; m.createDns = m.updateDns = m.deleteDns = async () => { changed = true; };
  const { task } = tasks.create("dns", "dns", "test");
  await runPlaybook(task.id, "dnsaudit");
  const t = tasks.get(task.id)!;
  assert.equal(t.status, "done", t.error);
  assert.ok((t.findings as any[]).some(f => /no DMARC/.test(f.finding) && /_dmarc\.example\.com/.test(f.action)));
  assert.equal(changed, false);
});

test("device playbook without a device fails with a clear message", async () => {
  const { task } = tasks.create("x", "x", "test");
  await runPlaybook(task.id, "cleanup", "");
  assert.match(tasks.get(task.id)!.error ?? "", /enter a device/);
});

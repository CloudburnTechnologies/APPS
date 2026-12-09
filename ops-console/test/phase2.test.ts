import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.OPS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ops-p2-"));
process.env.OPS_VAULT_KEY = "b".repeat(64);
process.env.OPS_TZ = "America/New_York";

const { classify, needsApproval } = await import("../src/policy.js");
const { costOf, usage, saveSettings } = await import("../src/usage.js");
const { schedules, dueNow } = await import("../src/scheduler.js");

test("new read tools run freely; mail/DNS/plugin/Intune changes are gated", () => {
  for (const t of ["ironscales_list_incidents", "cloudflare_list_dns", "cloudflare_mail_audit", "github_dependabot_alerts", "wordpress_plugins"])
    assert.equal(needsApproval(classify({ tool: t, input: {} })), false, t);
  for (const t of ["ironscales_classify_incident", "cloudflare_change_dns", "wordpress_set_plugin_status", "graph_intune_reboot", "graph_revoke_sessions"])
    assert.ok(classify({ tool: t, input: {} }).gates.includes("user_impact"), t);
  assert.ok(classify({ tool: "graph_intune_wipe", input: {} }).gates.includes("destructive"));
  assert.ok(classify({ tool: "budget_continue", input: {} }).gates.includes("cost"));
});

test("cost math uses per-model prices including cache", () => {
  const c = costOf("claude-opus-5-5", { input_tokens: 1_000_000, output_tokens: 100_000, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 0 });
  assert.equal(c.usd.toFixed(2), (4 + 2 + 0.2).toFixed(2));
});

test("usage accumulates per task and month", () => {
  usage.record("T1", "claude-opus-5-5", { input_tokens: 500_000, output_tokens: 0 });
  usage.record("T1", "claude-opus-5-5", { input_tokens: 500_000, output_tokens: 0 });
  assert.equal(usage.taskUsd("T1").toFixed(2), "4.00");
  saveSettings({ monthlyBudgetUsd: 3 });
  assert.equal(usage.summary().pctOfBudget >= 100, true);
});

test("scheduler fires once per matching minute in local time", () => {
  // 2026-12-08 is a Tuesday; 07:15Z = 02:15 New York
  schedules.upsert({ name: "sweep", prompt: "x", time: "02:15", days: [2], enabled: true });
  const at = new Date("2026-12-08T07:15:10Z");
  assert.equal(dueNow(at).length, 1);
  assert.equal(dueNow(at).length, 0, "no double fire in the same minute");
  assert.equal(dueNow(new Date("2026-12-09T07:15:10Z")).length, 0, "Wednesday not selected");
  assert.throws(() => schedules.upsert({ name: "bad", prompt: "x", time: "25:00", days: [1], enabled: true }));
});

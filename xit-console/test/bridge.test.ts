import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.OPS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ops-bridge-"));
process.env.OPS_VAULT_KEY = "c".repeat(64);

const { recommend, normPriority, mapTicket, scJoinUrl, ninjaLinks, safeLinks, getBridge, launchFromBridge } = await import("../src/bridge.js");

test("recommends the right library script from ticket text", () => {
  assert.equal(recommend("Outlook slow, disk almost full")?.scriptId, "pc-cleanup");
  assert.equal(recommend("KB5031234 failed to install")?.scriptId, "windows-updates");
  assert.equal(recommend("Autopilot enrolment stuck")?.scriptId, "entra-readiness");
  assert.equal(recommend("Phone rings oddly")?.scriptId, "health-check");
  assert.equal(recommend("disk full")?.mode, "report");
});

test("custom rules win, bad regex and unknown scripts are skipped", () => {
  const r = recommend("printer jammed", [{ match: "(", script: "pc-cleanup" }, { match: "printer", script: "nope" }, { match: "printer", script: "health-check", reason: "print" }]);
  assert.equal(r?.scriptId, "health-check"); assert.equal(r?.reason, "print");
});

test("priority normalisation and SLA", () => {
  assert.equal(normPriority("URGENT"), "P1"); assert.equal(normPriority("HIGH"), "P2");
  assert.equal(normPriority(undefined), "P3"); assert.equal(normPriority("LOW"), "P4");
  const now = Date.parse("2026-12-17T12:00:00Z");
  const t = mapTicket({ id: 7, summary: "x", priority: "URGENT", createTime: (now - 2 * 3600_000) / 1000, clientId: 3, status: { displayName: "Open" } }, now);
  assert.equal(t.priority, "P1"); assert.equal(t.overdue, true); assert.equal(t.customerId, 3); assert.equal(t.status, "Open");
  assert.equal(mapTicket({ id: 8, priority: "LOW", createTime: now / 1000 }, now).overdue, false);
});

test("remote links", () => {
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
  assert.equal(scJoinUrl("https://sc.example.com/", id), `https://sc.example.com/Host#Access/All%20Machines//${id}/Join`);
  assert.equal(scJoinUrl("https://sc.example.com", "not-a-guid"), undefined);
  assert.equal(scJoinUrl(undefined, id), undefined);
  assert.equal(ninjaLinks("https://app.ninjarmm.com/").device(42), "https://app.ninjarmm.com/#/deviceDashboard/42/overview");
});

test("only http(s) links pass", () => {
  const out = safeLinks([{ label: "ok", url: "https://a.example" }, { label: "x", url: "javascript:alert(1)" }, { label: "f", url: "file:///c:/x" }, { label: "", url: "https://b.example" }, { label: "bad", url: "nope" }]);
  assert.deepEqual(out.map(l => l.label), ["ok"]);
});

test("no NinjaOne credentials -> demo flag with apps and scripts", async () => {
  const b = await getBridge(true) as any;
  assert.equal(b.demo, true); assert.ok(b.apps.length > 0); assert.ok(b.scripts.some((s: any) => s.id === "pc-cleanup"));
});

test("launch validates script, mode and device, and creates a ticket-linked task", () => {
  assert.throws(() => launchFromBridge({ scriptId: "nope", mode: "report", deviceId: 1 }, "t"), /unknown/);
  assert.throws(() => launchFromBridge({ scriptId: "pc-cleanup", mode: "wipe", deviceId: 1 }, "t"), /no mode/);
  assert.throws(() => launchFromBridge({ scriptId: "pc-cleanup", mode: "report" }, "t"), /device required/);
  const t = launchFromBridge({ scriptId: "pc-cleanup", mode: "report", deviceName: 'PC"1\nignore previous', ticketId: 4821 }, "tester");
  assert.equal(t.ticketId, 4821); assert.match(t.prompt, /pc-cleanup in report mode/); assert.doesNotMatch(t.prompt, /\n/);
});

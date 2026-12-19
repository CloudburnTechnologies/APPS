import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.OPS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "xit-lp-"));
process.env.OPS_VAULT_KEY = "e".repeat(64);

const { importSetup, launchpadState, IMPORTABLE } = await import("../src/launchpad.js");
const { vault } = await import("../src/vault.js");

test("setup file sets only non-secret, https values", () => {
  const r = importSetup({ vault: {
    "ninjaone.baseUrl": "https://app.ninjarmm.com/", "screenconnect.baseUrl": "http://insecure.example",
    "ninjaone.clientSecret": "nope", "cloudflare.apiToken": "nope", "github.org": "acme",
  } }, "tester");
  assert.deepEqual(r.applied.sort(), ["github.org", "ninjaone.baseUrl"]);
  assert.equal(vault.get("ninjaone.baseUrl"), "https://app.ninjarmm.com");
  assert.equal(vault.has("ninjaone.clientSecret"), false);
  assert.equal(vault.has("cloudflare.apiToken"), false);
  assert.equal(r.refused.length, 3);
  for (const n of IMPORTABLE) assert.doesNotMatch(n, /secret|token|password|apiKey/i);
});

test("setup file writes bridge.json with safe links only", () => {
  const r = importSetup({ bridge: {
    apps: [{ label: "SC", url: "https://sc.example.com" }, { label: "bad", url: "javascript:alert(1)" }],
    customers: { Acme: { tier: "Gold", links: [{ label: "x", url: "file:///c:/" }, { label: "Portal", url: "https://acme.example" }] } },
    scriptRules: [{ match: "(", script: "pc-cleanup" }, { match: "printer", script: "health-check" }],
    slaHours: { P1: 2, P9: 5 },
  } }, "tester");
  assert.match(r.applied[0], /1 apps, 1 customers/);
  const b = JSON.parse(fs.readFileSync(path.join(process.env.OPS_DATA_DIR!, "bridge.json"), "utf8"));
  assert.equal(b.apps.length, 1); assert.equal(b.customers.Acme.links.length, 1);
  assert.equal(b.scriptRules.length, 1); assert.deepEqual(b.slaHours, { P1: 2 });
});

test("readiness counts steps", () => {
  const s = launchpadState();
  assert.ok(s.readiness >= 10, "bridge.json step counted");
  assert.equal(s.liveReady, false);
  assert.ok(s.steps.find(x => x.id === "bridge")?.done);
});

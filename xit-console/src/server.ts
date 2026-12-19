import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Fastify, { type FastifyRequest } from "fastify";
import fastifyStatic from "@fastify/static";
import fastifyCookie from "@fastify/cookie";
import { config, ROOT } from "./config.js";
import { vault } from "./vault.js";
import { microsoft } from "./connectors/graph.js";
import { splashtop } from "./connectors/screenconnect.js";
import { ninja } from "./connectors/ninjaone.js";
import { snapshot, testService, SERVICES } from "./registry.js";
import { tasks, bus } from "./tasks.js";
import { runAgentTask, claudeAvailable } from "./agent.js";
import { runPlaybook, playbookIds } from "./playbooks.js";
import { buildRangeReport, buildTaskReport } from "./reports.js";
import { loadLibrary, scriptMap, setScriptMap } from "./library.js";
import { verifyLog } from "./tasklog.js";
import { usage, saveSettings, getSettings } from "./usage.js";
import { schedules, dueNow } from "./scheduler.js";
import { getBridge, launchFromBridge } from "./bridge.js";
import { launchpadState, importSetup } from "./launchpad.js";

const app = Fastify({ logger: { level: "info" } });
const loopback = ["127.0.0.1", "::1", "localhost"].includes(config.host);
if (config.devNoAuth && !loopback) throw new Error("OPS_DEV_NO_AUTH=1 is only allowed when OPS_HOST is loopback");

await app.register(fastifyCookie, { secret: crypto.createHash("sha256").update(`cookie:${config.vaultKey}`).digest("hex") });
await app.register(fastifyStatic, { root: path.join(ROOT, "web"), prefix: "/" });
await app.register(fastifyStatic, { root: path.join(ROOT, "node_modules", "three"), prefix: "/vendor/three/", decorateReply: false });

// ---------- auth: Microsoft sign-in, single admin account ----------
const sessions = new Map<string, { upn: string; exp: number }>();
function currentUser(req: FastifyRequest): string | undefined {
  if (config.devNoAuth) return `${config.adminUpn} (dev)`;
  const raw = req.cookies.ops_sid; if (!raw) return;
  const u = req.unsignCookie(raw); if (!u.valid || !u.value) return;
  const s = sessions.get(u.value); if (!s || s.exp < Date.now()) return;
  return s.upn;
}

app.get("/auth/login", async (_req, reply) => reply.redirect(await microsoft.loginUrl()));
app.get("/auth/callback", async (req, reply) => {
  const q = req.query as { code?: string; state?: string; error_description?: string };
  if (!q.code || !q.state) return reply.code(400).send(q.error_description ?? "missing code");
  const acct = await microsoft.handleCallback(q.code, q.state);
  if (acct.username.toLowerCase() !== config.adminUpn) return reply.code(403).send(`Only ${config.adminUpn} may use this console.`);
  const sid = crypto.randomBytes(32).toString("hex");
  sessions.set(sid, { upn: acct.username.toLowerCase(), exp: Date.now() + 10 * 3600_000 });
  reply.setCookie("ops_sid", sid, { signed: true, httpOnly: true, sameSite: "strict", secure: !loopback, path: "/" });
  return reply.redirect("/");
});
app.get("/auth/logout", async (req, reply) => { const u = req.cookies.ops_sid && req.unsignCookie(req.cookies.ops_sid); if (u && u.valid && u.value) sessions.delete(u.value); reply.clearCookie("ops_sid", { path: "/" }); return reply.redirect("/"); });
app.get("/auth/me", async (req) => ({ user: currentUser(req) ?? null, msConfigured: microsoft.isConfigured(), dev: config.devNoAuth, claude: claudeAvailable() }));

// ---------- connector sign-in in the browser (vendor's own login page; SSO/autofill work there) ----------
const page = (title: string, msg: string) => `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;background:#0b1220;color:#e6edf3;padding:40px"><h2>${title}</h2><p>${msg.replace(/[<>&]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]!))}</p><p><a style="color:#7cc4ff" href="/#connectors">Back to Connectors</a></p>`;
app.get("/connect/ninjaone", async (req, reply) => {
  const user = currentUser(req);
  if (!user) return reply.redirect("/");
  try { return reply.redirect(ninja.authorizeUrl(user)); }
  catch (e) { return reply.code(400).type("text/html").send(page("NinjaOne sign-in", (e as Error).message)); }
});
app.get("/connect/ninjaone/callback", async (req, reply) => {
  const q = req.query as { code?: string; state?: string; error?: string; error_description?: string };
  if (!q.code || !q.state) return reply.code(400).type("text/html").send(page("NinjaOne sign-in", q.error_description ?? q.error ?? "NinjaOne did not send a sign-in code."));
  try { await ninja.finishSignIn(q.code, q.state); }
  catch (e) { return reply.code(400).type("text/html").send(page("NinjaOne sign-in failed", (e as Error).message)); }
  void testService("ninjaone");
  // An HTML hop (not a 302) so the next load is same-site and the SameSite=Strict session cookie is sent.
  return reply.type("text/html").send(`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/?connected=ninjaone#connectors"><title>NinjaOne connected</title><body style="font:16px system-ui;background:#0b1220;color:#e6edf3;padding:40px">NinjaOne connected. <a style="color:#7cc4ff" href="/?connected=ninjaone#connectors">Continue</a>`);
});

app.addHook("preHandler", async (req, reply) => {
  if (!req.url.startsWith("/api/")) return;
  const user = currentUser(req);
  if (!user) return reply.code(401).send({ error: "sign in" });
  (req as any).user = user;
  // CSRF: state-changing calls must come from our own JS
  if (req.method !== "GET" && req.headers["x-ops"] !== "1") return reply.code(403).send({ error: "csrf" });
});
const who = (req: FastifyRequest) => (req as any).user as string;

// ---------- services / connectors / globe ----------
app.get("/api/services", async () => snapshot());
app.post("/api/services/:id/test", async (req) => testService((req.params as any).id));
const SERVICE_MARKERS: Record<string, RegExp> = { ninjaone: /\bninja_/, screenconnect: /\bsc_/, microsoft: /\bgraph_/ };
app.get("/api/globe", async () => {
  const days = 14, now = Date.now();
  const recent = tasks.list(1000).filter(t => Date.parse(t.createdAt) > now - days * 86400_000);
  const used = recent.map(t => {
    const text = fs.existsSync(t.logFile) ? fs.readFileSync(t.logFile, "utf8") : "";
    const ids = new Set(["claude", ...Object.keys(SERVICE_MARKERS).filter(k => SERVICE_MARKERS[k].test(text))]);
    return { day: Math.floor((Date.parse(t.createdAt) - (now - days * 86400_000)) / 86400_000), ids };
  });
  const activity = SERVICES.map(s => ({ id: s.id, perDay: Array.from({ length: days }, (_, i) => used.filter(u => u.day === i && u.ids.has(s.id)).length) }));
  return { services: snapshot(), activity, days };
});
app.get("/api/logos", async () => { const d = path.join(ROOT, "web", "logos"); return fs.existsSync(d) ? Object.fromEntries(fs.readdirSync(d).filter(f => /\.(svg|png)$/i.test(f)).map(f => [f.replace(/\.(svg|png)$/i, ""), `/logos/${f}`])) : {}; });
app.get("/api/splashtop", async () => ({ url: splashtop.consoleUrl() }));

// ---------- credential manager (values never leave the server) ----------
app.get("/api/credentials", async () => vault.list());
app.get("/api/credentials/audit", async () => vault.audit());
app.post("/api/credentials", async (req) => {
  const b = req.body as { name: string; value: string; service: string; account?: string };
  if (!/^[a-z0-9]+\.[A-Za-z0-9_.-]+$/.test(b.name ?? "")) throw new Error("name must look like service.key");
  if (!b.value) throw new Error("value required");
  vault.set(b.name, b.value, b.service || b.name.split(".")[0], b.account || undefined, who(req));
  return { ok: true };
});
app.delete("/api/credentials/:name", async (req) => { vault.remove((req.params as any).name, who(req)); return { ok: true }; });

// ---------- tasks / agent ----------
app.get("/api/tasks", async () => tasks.list().map(t => ({ ...t, usd: +usage.taskUsd(t.id).toFixed(4) })));
app.get("/api/tasks/:id", async (req) => tasks.get((req.params as any).id));
app.get("/api/tasks/:id/log", async (req, reply) => {
  const t = tasks.get((req.params as any).id); if (!t) return reply.code(404).send();
  const tampered = verifyLog(t.logFile);
  reply.header("content-type", "text/plain; charset=utf-8").header("x-log-integrity", tampered ? `broken-at-line-${tampered}` : "ok");
  if ((req.query as any).download) reply.header("content-disposition", `attachment; filename="${path.basename(t.logFile)}"`);
  return fs.readFileSync(t.logFile, "utf8");
});
app.post("/api/tasks", async (req) => {
  const b = req.body as { title?: string; prompt: string; ticketId?: number };
  if (!b.prompt?.trim()) throw new Error("prompt required");
  if (!claudeAvailable()) throw new Error("Free-form asks need a Claude API key (pay-as-you-go). Without one, use the Utilities buttons: they run built-in playbooks at no cost.");
  const { task } = tasks.create(b.title?.trim() || b.prompt.slice(0, 80), b.prompt, who(req), b.ticketId ? Number(b.ticketId) : undefined);
  void runAgentTask(task.id);
  return task;
});

const UTILITIES: Record<string, (d: string) => string> = {
  cleanup: d => `Run a PC cleanup on device ${d}: first run the pc-cleanup library script in report mode, then apply mode if more than 500 MB is reclaimable or C: has under 15% free. Then run health-check and report disk space before/after.`,
  health: d => `Run the health-check library script on device ${d} and report anything that needs attention.`,
  updates: d => `Check Windows updates on device ${d}: list pending OS patches in NinjaOne and run windows-updates in report mode. If security updates are pending, request approval to install them (no reboot during business hours).`,
  readiness: d => `Run the entra-readiness library script on device ${d} and assess readiness to move from on-prem AD join to Microsoft Entra join + Intune. List blockers.`,
  alerts: () => `Review all active NinjaOne alerts, group them by organization and severity, and recommend actions.`,
  phishing: () => `List IRONSCALES incidents from the last week, summarize open ones by risk (sender, reports, affected mailboxes) and recommend a classification for each. Request approval before classifying anything.`,
  dnsaudit: () => `For every Cloudflare zone, run the mail audit (SPF, DKIM, DMARC, MX) and report issues per domain with the exact record to add or change. Do not change DNS unless I approve it.`,
  github: () => `List open Dependabot alerts by severity across the GitHub organization and any failed Actions runs in the most recently pushed repositories.`,
  wordpress: () => `For every managed WordPress site, list plugins and flag inactive plugins (candidates for removal) and anything that looks outdated or abandoned. Do not change anything.`,
};
app.get("/api/utilities", async () => Object.keys(UTILITIES));
app.post("/api/utilities/:action", async (req) => {
  const fn = UTILITIES[(req.params as any).action]; if (!fn) throw new Error("unknown utility");
  const action = (req.params as any).action as string;
  const b = req.body as { device?: string; ticketId?: number; engine?: "claude" | "playbook" };
  const useClaude = b.engine === "claude" || (b.engine !== "playbook" && claudeAvailable());
  if (b.engine === "claude" && !claudeAvailable()) throw new Error("Claude mode needs a Claude API key; leave it on Built-in.");
  const { task } = tasks.create(`${action}${b.device ? ` · ${b.device}` : ""}${useClaude ? "" : " (built-in)"}`, fn(b.device ?? "(ask me)"), who(req), b.ticketId ? Number(b.ticketId) : undefined);
  if (useClaude) void runAgentTask(task.id); else void runPlaybook(task.id, action, b.device);
  return task;
});

app.get("/api/approvals", async (req) => tasks.approvals((req.query as any).status));
app.post("/api/approvals/:id", async (req) => {
  const b = req.body as { approve: boolean; note?: string };
  return tasks.decide((req.params as any).id, !!b.approve, who(req), b.note);
});

// ---------- reports ----------
app.post("/api/reports/task/:id", async (req) => { const t = tasks.get((req.params as any).id); if (!t) throw new Error("no task"); return { file: path.basename(await buildTaskReport(t)) }; });
app.post("/api/reports/range", async (req) => {
  const { from, to } = req.body as { from: string; to: string };
  const list = tasks.list(10000).filter(t => t.createdAt.slice(0, 10) >= from && t.createdAt.slice(0, 10) <= to);
  return { file: path.basename(await buildRangeReport(list, from, to)) };
});
app.get("/api/reports", async () => fs.readdirSync(config.reportsDir).filter(f => f.endsWith(".pdf")).sort().reverse());
app.get("/api/reports/:file", async (req, reply) => {
  const f = path.basename((req.params as any).file);
  const p = path.join(config.reportsDir, f);
  if (!fs.existsSync(p)) return reply.code(404).send();
  reply.header("content-type", "application/pdf").header("content-disposition", `inline; filename="${f}"`);
  return fs.createReadStream(p);
});

// ---------- script library ----------
app.get("/api/library", async () => [...loadLibrary(), { id: "runner", title: "OpsConsole Runner (free-form PowerShell)", description: "Required for ninja_run_powershell. Every command it carries is approval-gated in the console.", modes: {}, file: "OpsConsole-Runner.ps1", ninjaScriptId: scriptMap().runner }]);
app.post("/api/library/:id/ninja", async (req) => { setScriptMap((req.params as any).id, Number((req.body as any).ninjaScriptId)); return { ok: true }; });
app.get("/api/library/:id/source", async (req, reply) => {
  const s = loadLibrary().find(x => x.id === (req.params as any).id) ?? (((req.params as any).id === "runner") ? { file: "OpsConsole-Runner.ps1" } : undefined);
  if (!s) return reply.code(404).send();
  reply.header("content-type", "text/plain; charset=utf-8"); return fs.readFileSync(path.join(config.scriptsDir, s.file), "utf8");
});

// ---------- documentation ----------
function tree(dir: string, rel = ""): any[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).filter(e => !e.name.startsWith(".")).sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
    .map(e => e.isDirectory() ? { name: e.name, children: tree(path.join(dir, e.name), path.join(rel, e.name)) } : { name: e.name, path: path.join(rel, e.name) })
    .filter(e => e.children ? e.children.length : /\.(md|txt)$/i.test(e.name));
}
app.get("/api/docs", async () => tree(config.docsDir));
app.get("/api/docs/file", async (req, reply) => {
  const p = path.resolve(config.docsDir, String((req.query as any).path ?? ""));
  if (!p.startsWith(config.docsDir + path.sep) || !fs.existsSync(p)) return reply.code(404).send();
  reply.header("content-type", "text/plain; charset=utf-8"); return fs.readFileSync(p, "utf8");
});

// ---------- launchpad ----------
app.get("/api/launchpad", async () => launchpadState());
app.post("/api/launchpad/import", async (req) => { const r = importSetup(req.body as any, who(req)); void getBridge(true).catch(() => {}); return r; });

// ---------- command bridge ----------
app.get("/api/bridge", async (req) => getBridge((req.query as any).refresh === "1"));
app.post("/api/bridge/launch", async (req) => {
  const task = launchFromBridge(req.body as any, who(req));
  void runAgentTask(task.id);
  return task;
});

// ---------- usage / budget ----------
app.get("/api/usage", async () => usage.summary());
app.get("/api/settings", async () => getSettings());
app.post("/api/settings", async (req) => saveSettings(req.body as any));

// ---------- schedules ----------
app.get("/api/schedules", async () => schedules.list());
app.post("/api/schedules", async (req) => schedules.upsert(req.body as any));
app.delete("/api/schedules/:id", async (req) => { schedules.remove((req.params as any).id); return { ok: true }; });
setInterval(() => {
  for (const s of dueNow()) {
    // "playbook:<utility>[:<device>]" runs a built-in playbook (no Claude); anything else is a Claude prompt.
    const pb = /^playbook:([a-z]+)(?::(.+))?$/i.exec(s.prompt.trim());
    const { task } = tasks.create(`⏱ ${s.name}`, s.prompt, `schedule:${s.id}`, s.ticketId);
    if (pb && playbookIds.includes(pb[1].toLowerCase())) void runPlaybook(task.id, pb[1].toLowerCase(), pb[2]?.trim());
    else if (claudeAvailable()) void runAgentTask(task.id);
    else { tasks.log(task.id)?.error("skipped: this schedule is a Claude prompt and no Claude API key is set. Use playbook:<utility>:<device> instead."); tasks.update(task.id, { status: "failed", error: "no Claude API key", finishedAt: new Date().toISOString() }); }
  }
}, 20_000).unref();

// ---------- live events (SSE) ----------
app.get("/api/events", (req, reply) => {
  reply.raw.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  const send = (type: string) => (data: unknown) => reply.raw.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  const onTask = send("task"), onApproval = send("approval");
  bus.on("task", onTask); bus.on("approval", onApproval);
  const ping = setInterval(() => reply.raw.write(": ping\n\n"), 25000);
  req.raw.on("close", () => { clearInterval(ping); bus.off("task", onTask); bus.off("approval", onApproval); });
});

app.setErrorHandler((err: any, _req, reply) => { reply.code(err?.statusCode ?? 400).send({ error: err?.message ?? String(err) }); });

await app.listen({ host: config.host, port: config.port });
app.log.info(`XIT Console App on http://${config.host}:${config.port}  (admin: ${config.adminUpn}${config.devNoAuth ? ", DEV NO-AUTH" : ""})`);

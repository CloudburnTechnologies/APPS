import { createGlobe } from "/globe.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const api = async (path, opts = {}) => {
  const r = await fetch(`/api${path}`, { ...opts, headers: { ...(opts.body !== undefined ? { "content-type": "application/json" } : {}), "x-ops": "1", ...(opts.headers ?? {}) }, body: opts.body && JSON.stringify(opts.body) })
    .catch(() => { throw new Error("Can't reach the XIT Console app on this PC. If its black window was closed, start it again from the desktop shortcut."); });
  if (r.status === 401) { showSignin(); throw new Error("signed out"); }
  const ct = r.headers.get("content-type") ?? "";
  const data = ct.includes("json") ? await r.json() : await r.text();
  if (!r.ok) throw new Error(data?.error ?? r.statusText);
  return data;
};
const toast = (msg, bad = false) => {
  let t = $("#toast"); if (!t) { t = document.createElement("div"); t.id = "toast"; t.setAttribute("role", "status"); document.body.append(t); }
  t.textContent = msg; t.className = bad ? "bad" : ""; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), bad ? 9000 : 4000);
};
// Every failed action ends here: say what happened in the toast, and keep the console clean.
window.addEventListener("unhandledrejection", (e) => { e.preventDefault(); if (e.reason?.message !== "signed out") toast(e.reason?.message ?? String(e.reason), true); });

const LABELS = {
  "ninjaone.clientId": "Client ID", "ninjaone.clientSecret": "Client Secret", "ninjaone.baseUrl": "Region URL (default https://app.ninjarmm.com)",
  "screenconnect.baseUrl": "ScreenConnect web address, e.g. https://xit.screenconnect.com",
  "screenconnect.extensionUrl": "RESTful API Manager extension URL", "screenconnect.secret": "RESTful API Manager secret",
    "anthropic.apiKey": "Claude API key (optional)", "ironscales.apiKey": "API key", "ironscales.companyId": "Company ID",
    "cloudflare.apiToken": "API token (read DNS)", "github.token": "Personal access token",
    "wordpress.sites": 'Sites as JSON: [{"url","user","appPassword"}]',
};
const isSecret = (n) => /secret|token|key|password/i.test(n);

// ---------- auth ----------
function showSignin(hint = "") { document.body.classList.add("signed-out"); $("#signin").hidden = false; $("#app").hidden = true; $("#signinHint").textContent = hint; }
// Short timestamps in the mono face: "16 Dec · 02:30".
const when = (iso) => { const d = new Date(iso); return `${d.toLocaleDateString(undefined, { day: "2-digit", month: "short" })} · ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`; };
const me = await fetch("/auth/me").then(r => r.json());
if (!me.user) showSignin(me.msConfigured ? "" : "Microsoft sign-in isn't set up yet. Close the app's black window, then double-click Start-XITConsole.cmd: it creates the sign-in for you (one Microsoft login + type Y).");
else start(me);

async function start(me) {
  document.body.classList.remove("signed-out");
  $("#app").hidden = false;
  await document.fonts.ready; // the globe paints its labels once, so wait for Geist
  $("#user").innerHTML = `<span class="email">${esc(me.user)}</span><a href="/auth/logout">Sign out</a>`;
  // Keep the sticky tabs tucked exactly under the top bar, whatever height it wraps to.
  new ResizeObserver(([e]) => document.documentElement.style.setProperty("--topbar-h", `${Math.round(e.borderBoxSize[0].blockSize)}px`)).observe($(".topbar"));

  // ---------- globe ----------
  const card = $("#nodeCard");
  const globe = createGlobe($("#globe"), {
    onSelect(s) {
      if (!s) { card.hidden = true; return; }
      card.hidden = false;
      card.innerHTML = `<h3>${esc(s.name)}</h3><div class="muted">${esc(s.category)} · ${esc(s.health.replace("_", " "))}</div>
        ${s.accounts?.length ? `<p>Accounts: ${s.accounts.map(esc).join(", ")}</p>` : ""}
        ${s.lastTest?.error ? `<p style="color:var(--err)">${esc(s.lastTest.error)}</p>` : ""}
        <button data-test="${esc(s.id)}">Test connection</button>`;
      card.querySelector("[data-test]")?.addEventListener("click", async (e) => { e.target.textContent = "Testing…"; await api(`/services/${s.id}/test`, { method: "POST" }); refreshGlobe(); card.hidden = true; });
    },
  });
  let days = 14;
  let logos = {};
  async function refreshGlobe() { const [g, l] = await Promise.all([api("/globe"), api("/logos")]); logos = l; days = g.days; globe.update(g.services, g.activity, logos); renderConnectors(g.services); }
  await refreshGlobe();

  const slider = $("#tlSlider"), label = $("#tlLabel");
  const setDay = (v) => { const live = Number(v) >= days; globe.setDay(live ? null : Number(v)); label.textContent = live ? "live" : new Date(Date.now() - (days - Number(v)) * 864e5).toLocaleDateString(); };
  slider.addEventListener("input", () => setDay(slider.value));
  let playing;
  $("#tlPlay").addEventListener("click", () => {
    if (playing) { clearInterval(playing); playing = null; $("#tlPlay").textContent = "▶"; return; }
    $("#tlPlay").textContent = "❚❚"; slider.value = 0; setDay(0);
    playing = setInterval(() => { slider.value = Number(slider.value) + 1; setDay(slider.value); if (Number(slider.value) >= days) { clearInterval(playing); playing = null; $("#tlPlay").textContent = "▶"; } }, 700);
  });

  // ---------- tabs ----------
  const tabBtns = [...document.querySelectorAll(".tabs [role=tab]")];
  tabBtns.forEach((b, i) => b.addEventListener("keydown", (e) => {
    const k = { ArrowRight: 1, ArrowLeft: -1, Home: -i, End: tabBtns.length - 1 - i }[e.key];
    if (k === undefined) return;
    e.preventDefault(); const t = tabBtns[(i + k + tabBtns.length) % tabBtns.length]; t.focus(); t.click();
  }));
  tabBtns.forEach(b => b.addEventListener("click", () => {
    tabBtns.forEach(x => { const on = x === b; x.classList.toggle("active", on); x.setAttribute("aria-selected", String(on)); x.tabIndex = on ? 0 : -1; });
    b.scrollIntoView({ block: "nearest", inline: "nearest" });
    document.querySelectorAll(".panel").forEach(p => (p.hidden = p.id !== `tab-${b.dataset.tab}`));
    ({ tasks: loadTasks, credentials: loadCreds, reports: loadReports, docs: loadDocs, library: loadLibrary, automation: loadAutomation })[b.dataset.tab]?.();
  }));

  // ---------- ask / utilities ----------
  // No Claude API key: Utilities run built-in playbooks (free); the ask bar needs Claude.
  const eng = $("#utilEngine");
  if (!me.claude) {
    $("#askPrompt").placeholder = matchMedia("(max-width: 900px)").matches ? "Asks need a Claude key. Utilities are free." : "Free-form asks need a Claude API key (optional). The Utilities below work without one.";
    eng.value = "playbook"; eng.querySelector('option[value="claude"]').disabled = true;
    $("#noClaude").hidden = false;
  } else eng.value = "claude";
  $("#ask").addEventListener("submit", async (e) => {
    e.preventDefault();
    const prompt = $("#askPrompt").value.trim(); if (!prompt) return;
    if (!me.claude) { toast("Free-form asks need a Claude API key. The Utilities buttons below run built-in playbooks at no cost.", true); openTab("utilities"); return; }
    await api("/tasks", { method: "POST", body: { prompt, ticketId: $("#askTicket").value || undefined } });
    $("#askPrompt").value = ""; openTab("tasks");
  });
  document.querySelectorAll("[data-util]").forEach(b => b.addEventListener("click", async () => {
    const device = $("#utilDevice").value.trim();
    const perDevice = !["alerts", "phishing", "dnsaudit", "github", "wordpress"].includes(b.dataset.util);
    if (perDevice && !device) { toast(`${b.querySelector("b").textContent} runs on one device. Enter its NinjaOne id or name first.`, true); $("#utilDevice").focus(); return; }
    await api(`/utilities/${b.dataset.util}`, { method: "POST", body: { device: perDevice ? device : "", ticketId: $("#utilTicket").value || undefined, engine: eng.value } });
    toast(`${b.querySelector("b").textContent} started (${eng.value === "claude" ? "Claude" : "built-in"}). Watch it in Tasks & approvals.`);
    openTab("tasks");
  }));
  $("#splashBtn").addEventListener("click", async () => window.open((await api("/splashtop")).url, "_blank", "noopener"));
  function openTab(name) { document.querySelector(`.tabs button[data-tab="${name}"]`).click(); }

  // ---------- tasks & approvals ----------
  async function loadTasks() {
    const [list, pending] = await Promise.all([api("/tasks"), api("/approvals?status=pending")]);
    $("#approvals").innerHTML = pending.length ? pending.map(a => `
      <div class="item approval">
        <div class="row"><span class="title">${esc(a.tool)} → ${esc(a.target)}</span>${a.classification.gates.map(g => `<span class="gate">${esc(g)}</span>`).join("")}</div>
        <div class="muted">${esc(a.classification.reasons.join(" · "))}</div>
        <pre class="pre">${esc(a.summary)}</pre>
        <div class="row"><input placeholder="note (optional)" data-note="${a.id}" style="flex:1">
          <button class="primary" data-approve="${a.id}">Approve</button><button data-deny="${a.id}">Deny</button></div>
      </div>`).join("") : `<p class="empty">Nothing is waiting for you. Changes that need sign-off appear here first.</p>`;
    const decide = (id, approve) => api(`/approvals/${id}`, { method: "POST", body: { approve, note: $(`[data-note="${id}"]`)?.value } }).then(loadTasks);
    document.querySelectorAll("[data-approve]").forEach(b => b.onclick = () => decide(b.dataset.approve, true));
    document.querySelectorAll("[data-deny]").forEach(b => b.onclick = () => decide(b.dataset.deny, false));
    setBadge(pending.length);

    $("#tasks").innerHTML = list.map(t => `
      <div class="item">
        <div class="row"><span class="title">${esc(t.title)}</span><span class="pill ${esc(t.status)}">${esc(t.status.replace("_", " "))}</span>
          ${t.ticketId ? `<span class="pill plain">#${esc(t.ticketId)}</span>` : ""}${t.usd ? `<span class="pill plain">$${Number(t.usd).toFixed(3)}</span>` : ""}<time class="when" datetime="${esc(t.createdAt)}">${esc(when(t.createdAt))}</time></div>
        ${t.summary ? `<div>${esc(t.summary)}</div>` : ""}${t.error ? `<div class="error">${esc(t.error)}</div>` : ""}
        ${(t.findings ?? []).map(f => `<div class="muted">[${esc(f.severity)}] ${esc(f.device)}: ${esc(f.finding)} → ${esc(f.action)}</div>`).join("")}
        <div class="row"><button data-log="${t.id}">View log</button><a class="btn" href="/api/tasks/${t.id}/log?download=1">Download .txt</a>
          <button data-pdf="${t.id}">PDF report</button></div>
      </div>`).join("") || `<p class="empty">No tasks yet. Run a utility or ask the agent, and its log appears here.</p>`;
    document.querySelectorAll("[data-log]").forEach(b => b.onclick = async () => { $("#logText").textContent = await api(`/tasks/${b.dataset.log}/log`); $("#logDialog").showModal(); });
    document.querySelectorAll("[data-pdf]").forEach(b => b.onclick = async () => { const { file } = await api(`/reports/task/${b.dataset.pdf}`, { method: "POST" }); window.open(`/api/reports/${encodeURIComponent(file)}`, "_blank"); });
  }
  function setBadge(n) { for (const el of [$("#pendingBadge"), $("#tabBadge")]) { el.hidden = !n; el.textContent = n; } }
  api("/approvals?status=pending").then(p => setBadge(p.length));

  // live updates
  const es = new EventSource("/api/events");
  es.addEventListener("approval", () => { loadTasks(); });
  es.addEventListener("task", () => { if (!$("#tab-tasks").hidden) loadTasks(); refreshSpend(); });

  // ---------- spend chip ----------
  async function refreshSpend() {
    const u = await api("/usage");
    const chip = $("#spendChip");
    chip.textContent = `$${u.monthUsd.toFixed(2)}${u.budgetUsd ? ` / $${u.budgetUsd}` : ""}`;
    chip.classList.toggle("warn", u.pctOfBudget >= 75 && u.pctOfBudget < 100);
    chip.classList.toggle("over", u.pctOfBudget >= 100);
    return u;
  }
  refreshSpend();
  $("#spendChip").addEventListener("click", () => openTab("automation"));

  // ---------- automation & cost ----------
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const PRESETS = {
    "Nightly health sweep": "For every online Windows server in NinjaOne, run the health-check library script and report anything at warning or critical. Do not change anything.",
    "Weekly alert triage": "Review all active NinjaOne alerts, group them by organization and severity, and recommend actions. Do not change anything.",
    "Daily phishing review": "List IRONSCALES incidents from the last 24 hours, summarize open ones by risk, and recommend classifications. Request approval before classifying any incident.",
    "Weekly DNS mail audit": "For every Cloudflare zone, run the mail audit (SPF, DKIM, DMARC, MX) and list issues per domain. Do not change DNS.",
    "Weekly GitHub security": "List open Dependabot alerts by severity and any failed GitHub Actions runs from the last week.",
    "Patch status report": "For every Windows device in NinjaOne, list pending OS patches and devices with a pending reboot. Do not install anything.",
  };
  const presetSel = $("#schedForm [name=preset]");
  for (const k of Object.keys(PRESETS)) presetSel.add(new Option(k, k));
  presetSel.addEventListener("change", () => { if (presetSel.value) { $("#schedForm [name=prompt]").value = PRESETS[presetSel.value]; $("#schedForm [name=name]").value = presetSel.value; } });
  $("#daysPick").innerHTML = DAYS.map((d, i) => `<label><input type="checkbox" value="${i}" ${i > 0 && i < 6 ? "checked" : ""}><span>${d}</span></label>`).join("");

  async function loadAutomation() {
    const [u, st, list] = await Promise.all([refreshSpend(), api("/settings"), api("/schedules")]);
    $("#meterBar").style.width = `${Math.min(100, u.pctOfBudget)}%`;
    $("#meterText").textContent = `$${u.monthUsd.toFixed(2)} this month${u.budgetUsd ? ` of $${u.budgetUsd} (${u.pctOfBudget}%)` : " (no budget set)"} · per-task cap $${u.perTaskCapUsd}`;
    const max = Math.max(0.0001, ...u.last30.map(d => d.usd));
    const pts = u.last30.map((d, i) => `${(i / Math.max(1, u.last30.length - 1)) * 300},${48 - (d.usd / max) * 44}`).join(" ");
    $("#spark").hidden = !u.last30.some(d => d.usd > 0);
    $("#spark").innerHTML = u.last30.length ? `<polyline points="${pts}" fill="none" stroke="#d9c29a" stroke-width="2" vector-effect="non-scaling-stroke"/>` : "";
    $("#budgetForm [name=monthlyBudgetUsd]").value = st.monthlyBudgetUsd;
    $("#budgetForm [name=perTaskCapUsd]").value = st.perTaskCapUsd;
    $("#schedules").innerHTML = list.map(x => `<div class="item"><div class="row"><span class="title">${esc(x.name)}</span>
        <span class="pill plain">${esc(x.time)} · ${x.days.map(d => DAYS[d]).join(" ")}</span><span class="pill ${x.enabled ? "done" : ""}">${x.enabled ? "enabled" : "paused"}</span>
        <span class="muted">${x.lastRun ? "last " + esc(x.lastRun) : "never run"}</span>
        <button data-toggle="${esc(x.id)}">${x.enabled ? "Pause" : "Enable"}</button><button data-sdel="${esc(x.id)}">Remove</button></div>
        <div class="muted">${esc(x.prompt)}</div></div>`).join("") || `<p class="empty">No schedules yet. Pick a preset above to start one.</p>`;
    document.querySelectorAll("[data-toggle]").forEach(b => b.onclick = async () => { const x = list.find(y => y.id === b.dataset.toggle); await api("/schedules", { method: "POST", body: { ...x, enabled: !x.enabled } }); loadAutomation(); });
    document.querySelectorAll("[data-sdel]").forEach(b => b.onclick = async () => { if (confirm("Remove this schedule?")) { await api(`/schedules/${b.dataset.sdel}`, { method: "DELETE" }); loadAutomation(); } });
  }
  $("#budgetForm").addEventListener("submit", async (e) => { e.preventDefault(); const f = new FormData(e.target); await api("/settings", { method: "POST", body: { monthlyBudgetUsd: Number(f.get("monthlyBudgetUsd")), perTaskCapUsd: Number(f.get("perTaskCapUsd")) } }); loadAutomation(); });
  $("#schedForm").addEventListener("submit", async (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    const days = [...document.querySelectorAll("#daysPick input:checked")].map(i => Number(i.value));
    await api("/schedules", { method: "POST", body: { name: f.get("name"), time: f.get("time"), prompt: f.get("prompt"), days, enabled: true } });
    e.target.reset(); loadAutomation();
  });


  // ---------- connectors ----------
  // Each card takes its own values inline (no trip to the Credentials tab). Values go
  // straight into the encrypted vault and are never shown again, only "saved".
  function renderConnectors(services) {
    $("#connectors").innerHTML = services.map(s => {
      const req = s.fields.filter(f => f.required), opt = s.fields.filter(f => !f.required);
      const field = (f) => `<label class="cfield"><span>${esc(LABELS[f.name] ?? f.name)}${f.required ? "" : " <i>(optional)</i>"}${f.set ? ` <b class="ok">✓ saved</b>` : ""}</span>
        <input name="${esc(f.name)}" type="${isSecret(f.name) ? "password" : "text"}" autocomplete="off" placeholder="${f.set ? "saved: type to replace" : ""}"></label>`;
      return `<div class="conn">
        <header><div class="logo" style="background:${esc(s.color)}">${logos[s.id] ? `<img alt="" src="${esc(logos[s.id])}">` : esc(s.mark)}</div>
          <div><b>${esc(s.name)}</b><div class="muted">${esc(s.category)}</div></div></header>
        <div><span class="pill ${({ connected: "done", error: "failed", planned: "plain-dot" })[s.health] ?? "pending"}">${esc(s.health.replace("_", " "))}</span>
          ${s.mode ? `<span class="muted"> · ${esc(s.mode)}</span>` : ""}
          ${s.id === "ninjaone" && s.configured ? `<span class="muted"> · ${s.signedIn ? "signed in" : "app credentials"}</span>` : ""}
          ${s.accounts.length ? `<span class="muted"> · ${s.accounts.length} account(s)</span>` : ""}</div>
        ${s.lastTest?.error ? `<div class="err">${esc(s.lastTest.error)}</div>` : ""}
        ${s.hint ? `<div class="muted">${esc(s.hint)}</div>` : ""}
        ${s.redirectUri ? `<div class="muted">Redirect URI: <code>${esc(s.redirectUri)}</code> <button type="button" data-copy="${esc(s.redirectUri)}">Copy</button></div>` : ""}
        ${s.fields.length ? `<form class="cform" data-cform="${esc(s.id)}">${req.map(field).join("")}
          ${opt.length ? `<details ${opt.some(f => f.set) ? "open" : ""}><summary class="muted">Optional</summary>${opt.map(field).join("")}</details>` : ""}
          <button>Save</button></form>` : ""}
        <div class="row"><button data-ctest="${esc(s.id)}">Test</button>
          ${s.signIn ? `<a class="btn primary" href="${esc(s.signIn)}">Sign in with ${esc(s.name)}</a>` : ""}
          ${s.consoleUrl ? `<a class="btn" target="_blank" rel="noopener" href="${esc(s.consoleUrl)}">Open ${esc(s.name)}</a>` : ""}
          ${s.id === "microsoft" ? `<a class="btn" href="/auth/login">Re-consent</a>` : ""}</div>
      </div>`;
    }).join("");
    document.querySelectorAll("[data-ctest]").forEach(b => b.onclick = async () => { b.textContent = "…"; const r = await api(`/services/${b.dataset.ctest}/test`, { method: "POST" }); b.textContent = r.ok ? "OK" : "Failed"; b.title = r.error ?? ""; if (!r.ok) toast(r.error, true); refreshGlobe(); });
    document.querySelectorAll("[data-copy]").forEach(b => b.onclick = async () => { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "Copied"; });
    document.querySelectorAll("[data-cform]").forEach(f => f.onsubmit = async (e) => {
      e.preventDefault();
      const vals = [...f.querySelectorAll("input")].filter(i => i.value.trim());
      if (!vals.length) { toast("Nothing to save: type a value first.", true); return; }
      for (const i of vals) await api("/credentials", { method: "POST", body: { name: i.name, value: i.value.trim(), service: f.dataset.cform } });
      toast(`${vals.length} value(s) saved.`); refreshGlobe(); if (typeof loadCreds === "function") loadCreds();
    });
  }
  const qs = new URLSearchParams(location.search);
  if (qs.get("connected")) { toast(`${qs.get("connected") === "ninjaone" ? "NinjaOne" : qs.get("connected")} connected.`); history.replaceState(null, "", "/"); openTab("connectors"); }
  else if (location.hash === "#connectors") openTab("connectors");

  // ---------- credentials ----------
  async function loadCreds() {
    const list = await api("/credentials");
    $("#creds").innerHTML = list.map(c => `<tr><td><code>${esc(c.name)}</code></td><td>${esc(c.service)}</td><td>${esc(c.account ?? "")}</td>
      <td>${new Date(c.updatedAt).toLocaleString()}</td><td>${c.lastUsedAt ? new Date(c.lastUsedAt).toLocaleString() : "never"}</td>
      <td><button data-rotate="${esc(c.name)}">Rotate</button> <button data-del="${esc(c.name)}">Delete</button></td></tr>`).join("") || `<tr><td colspan="6" class="muted">No credentials yet. Most are added from the Connectors tab.</td></tr>`;
    document.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => { if (confirm(`Delete ${b.dataset.del}?`)) { await api(`/credentials/${encodeURIComponent(b.dataset.del)}`, { method: "DELETE" }); loadCreds(); refreshGlobe(); } });
    document.querySelectorAll("[data-rotate]").forEach(b => b.onclick = () => { $("#credForm [name=name]").value = b.dataset.rotate; $("#credForm [name=value]").focus(); });
    $("#credAudit").textContent = (await api("/credentials/audit")).map(a => `${a.at}  ${a.action.padEnd(6)} ${a.name}  by ${a.by}`).join("\n");
  }
  $("#credForm").addEventListener("submit", async (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    await api("/credentials", { method: "POST", body: { name: f.get("name"), value: f.get("value"), account: f.get("account"), service: String(f.get("name")).split(".")[0] } });
    e.target.reset(); loadCreds(); refreshGlobe();
  });

  // ---------- reports ----------
  async function loadReports() {
    const files = await api("/reports");
    $("#reports").innerHTML = files.map(f => `<div class="item"><div class="row"><span class="title">${esc(f)}</span><a class="btn" target="_blank" href="/api/reports/${encodeURIComponent(f)}">Open</a></div></div>`).join("") || `<p class="empty">No reports yet. Build one for a date range above, or from any task.</p>`;
  }
  $("#rangeForm").addEventListener("submit", async (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    const { file } = await api("/reports/range", { method: "POST", body: { from: f.get("from"), to: f.get("to") } });
    window.open(`/api/reports/${encodeURIComponent(file)}`, "_blank"); loadReports();
  });

  // ---------- docs ----------
  async function loadDocs() {
    const t = await api("/docs");
    const render = (nodes) => nodes.map(n => n.children ? `<details><summary>${esc(n.name)}</summary>${render(n.children)}</details>` : `<a href="#" data-doc="${esc(n.path)}">${esc(n.name.replace(/\.(md|txt)$/, ""))}</a>`).join("");
    $("#docTree").innerHTML = render(t) || `<p class="muted">No documentation yet. Run <code>npm run onenote:import</code>.</p>`;
    document.querySelectorAll("[data-doc]").forEach(a => a.onclick = async (e) => { e.preventDefault(); $("#docView").innerHTML = `<pre class="pre">${esc(await api(`/docs/file?path=${encodeURIComponent(a.dataset.doc)}`))}</pre>`; });
  }

  // ---------- script library ----------
  async function loadLibrary() {
    const lib = await api("/library");
    const rows = lib;
    $("#library").innerHTML = rows.map(s => `<div class="item">
      <div class="row"><span class="title">${esc(s.title)}</span><code>${esc(s.id)}</code>
        ${Object.entries(s.modes).map(([m, v]) => `<span class="pill">${esc(m)}${v.gates.length ? ": " + v.gates.map(esc).join(",") : v.readOnly ? ": read-only" : ""}</span>`).join("")}</div>
      <div class="muted">${esc(s.description)}</div>
      <div class="row"><a class="btn" target="_blank" href="/api/library/${esc(s.id)}/source">View source</a>
        <input placeholder="Ninja script id" value="${esc(s.ninjaScriptId ?? "")}" data-map="${esc(s.id)}" style="width:150px"><button data-save="${esc(s.id)}">Save id</button></div></div>`).join("");
    document.querySelectorAll("[data-save]").forEach(b => b.onclick = async () => { await api(`/library/${b.dataset.save}/ninja`, { method: "POST", body: { ninjaScriptId: $(`[data-map="${b.dataset.save}"]`).value } }); b.textContent = "Saved"; });
  }
}

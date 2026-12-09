import { createGlobe } from "/globe.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const api = async (path, opts = {}) => {
  const r = await fetch(`/api${path}`, { ...opts, headers: { "content-type": "application/json", "x-ops": "1", ...(opts.headers ?? {}) }, body: opts.body && JSON.stringify(opts.body) });
  if (r.status === 401) { showSignin(); throw new Error("signed out"); }
  const ct = r.headers.get("content-type") ?? "";
  const data = ct.includes("json") ? await r.json() : await r.text();
  if (!r.ok) throw new Error(data?.error ?? r.statusText);
  return data;
};
const toast = (msg) => console.info(msg);

// ---------- auth ----------
function showSignin(hint = "") { $("#signin").hidden = false; $("#app").hidden = true; $("#signinHint").textContent = hint; }
const me = await fetch("/auth/me").then(r => r.json());
if (!me.user) showSignin(me.msConfigured ? "" : "Entra app not configured yet: set ENTRA_TENANT_ID / ENTRA_CLIENT_ID in .env (see SETUP.md).");
else start(me);

async function start(me) {
  $("#app").hidden = false;
  $("#user").innerHTML = `${esc(me.user)} · <a href="/auth/logout">sign out</a>`;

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
  document.querySelectorAll(".tabs button").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll(".tabs button").forEach(x => x.classList.toggle("active", x === b));
    document.querySelectorAll(".panel").forEach(p => (p.hidden = p.id !== `tab-${b.dataset.tab}`));
    ({ tasks: loadTasks, credentials: loadCreds, reports: loadReports, docs: loadDocs, library: loadLibrary })[b.dataset.tab]?.();
  }));

  // ---------- ask / utilities ----------
  $("#ask").addEventListener("submit", async (e) => {
    e.preventDefault();
    const prompt = $("#askPrompt").value.trim(); if (!prompt) return;
    await api("/tasks", { method: "POST", body: { prompt, ticketId: $("#askTicket").value || undefined } });
    $("#askPrompt").value = ""; openTab("tasks");
  });
  document.querySelectorAll("[data-util]").forEach(b => b.addEventListener("click", async () => {
    const device = $("#utilDevice").value.trim();
    if (b.dataset.util !== "alerts" && !device) { $("#utilDevice").focus(); return; }
    await api(`/utilities/${b.dataset.util}`, { method: "POST", body: { device, ticketId: $("#utilTicket").value || undefined } });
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
      </div>`).join("") : `<p class="muted">Nothing waiting.</p>`;
    const decide = (id, approve) => api(`/approvals/${id}`, { method: "POST", body: { approve, note: $(`[data-note="${id}"]`)?.value } }).then(loadTasks);
    document.querySelectorAll("[data-approve]").forEach(b => b.onclick = () => decide(b.dataset.approve, true));
    document.querySelectorAll("[data-deny]").forEach(b => b.onclick = () => decide(b.dataset.deny, false));
    setBadge(pending.length);

    $("#tasks").innerHTML = list.map(t => `
      <div class="item">
        <div class="row"><span class="title">${esc(t.title)}</span><span class="pill ${esc(t.status)}">${esc(t.status.replace("_", " "))}</span>
          ${t.ticketId ? `<span class="pill">#${esc(t.ticketId)}</span>` : ""}<span class="muted">${new Date(t.createdAt).toLocaleString()}</span></div>
        ${t.summary ? `<div>${esc(t.summary)}</div>` : ""}${t.error ? `<div style="color:var(--err)">${esc(t.error)}</div>` : ""}
        ${(t.findings ?? []).map(f => `<div class="muted">[${esc(f.severity)}] ${esc(f.device)}: ${esc(f.finding)} → ${esc(f.action)}</div>`).join("")}
        <div class="row"><button data-log="${t.id}">View log</button><a class="btn" href="/api/tasks/${t.id}/log?download=1">Download .txt</a>
          <button data-pdf="${t.id}">PDF report</button></div>
      </div>`).join("") || `<p class="muted">No tasks yet.</p>`;
    document.querySelectorAll("[data-log]").forEach(b => b.onclick = async () => { $("#logText").textContent = await api(`/tasks/${b.dataset.log}/log`); $("#logDialog").showModal(); });
    document.querySelectorAll("[data-pdf]").forEach(b => b.onclick = async () => { const { file } = await api(`/reports/task/${b.dataset.pdf}`, { method: "POST" }); window.open(`/api/reports/${encodeURIComponent(file)}`, "_blank"); });
  }
  function setBadge(n) { for (const el of [$("#pendingBadge"), $("#tabBadge")]) { el.hidden = !n; el.textContent = n; } }
  api("/approvals?status=pending").then(p => setBadge(p.length));

  // live updates
  const es = new EventSource("/api/events");
  es.addEventListener("approval", () => { loadTasks(); });
  es.addEventListener("task", () => { if (!$("#tab-tasks").hidden) loadTasks(); });

  // ---------- connectors ----------
  function renderConnectors(services) {
    $("#connectors").innerHTML = services.map(s => `
      <div class="conn">
        <header><div class="logo" style="background:${esc(s.color)}">${logos[s.id] ? `<img alt="" src="${esc(logos[s.id])}">` : esc(s.mark)}</div>
          <div><b>${esc(s.name)}</b><div class="muted">${esc(s.category)}</div></div></header>
        <div><span class="pill ${s.health === "connected" ? "done" : s.health === "error" ? "failed" : "pending"}">${esc(s.health.replace("_", " "))}</span>
          ${s.accounts.length ? `<span class="muted"> · ${s.accounts.length} account(s)</span>` : ""}</div>
        ${s.secrets.length ? `<div class="muted">Needs: ${s.secrets.map(n => `<code>${esc(n)}</code>`).join(" ")}</div>` : ""}
        <div class="row"><button data-ctest="${esc(s.id)}">Test</button>
          ${s.secrets.length ? `<button data-cadd="${esc(s.secrets[0])}">Add credentials</button>` : ""}
          ${s.id === "microsoft" ? `<a class="btn" href="/auth/login">Re-consent</a>` : ""}</div>
      </div>`).join("");
    document.querySelectorAll("[data-ctest]").forEach(b => b.onclick = async () => { b.textContent = "…"; const r = await api(`/services/${b.dataset.ctest}/test`, { method: "POST" }); b.textContent = r.ok ? "OK" : "Failed"; b.title = r.error ?? ""; refreshGlobe(); });
    document.querySelectorAll("[data-cadd]").forEach(b => b.onclick = () => { openTab("credentials"); $("#credForm [name=name]").value = b.dataset.cadd; $("#credForm [name=value]").focus(); });
  }

  // ---------- credentials ----------
  async function loadCreds() {
    const list = await api("/credentials");
    $("#creds").innerHTML = list.map(c => `<tr><td><code>${esc(c.name)}</code></td><td>${esc(c.service)}</td><td>${esc(c.account ?? "")}</td>
      <td>${new Date(c.updatedAt).toLocaleString()}</td><td>${c.lastUsedAt ? new Date(c.lastUsedAt).toLocaleString() : "never"}</td>
      <td><button data-rotate="${esc(c.name)}">Rotate</button> <button data-del="${esc(c.name)}">Delete</button></td></tr>`).join("") || `<tr><td colspan="6" class="muted">No credentials yet.</td></tr>`;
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
    $("#reports").innerHTML = files.map(f => `<div class="item"><div class="row"><span class="title">${esc(f)}</span><a class="btn" target="_blank" href="/api/reports/${encodeURIComponent(f)}">Open</a></div></div>`).join("") || `<p class="muted">No reports yet.</p>`;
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

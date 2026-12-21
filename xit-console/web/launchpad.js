const $ = s => document.querySelector(s);
const root = document.documentElement;
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = u => { try { const x = new URL(u, location.href); return ["http:", "https:"].includes(x.protocol) ? x.href : ""; } catch { return ""; } };
const api = async (p, opt = {}) => {
  const r = await fetch(p, { ...opt, headers: { "content-type": "application/json", "x-ops": "1", ...(opt.headers ?? {}) } });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error ?? `${r.status}`), { status: r.status }); return j;
};

/* ---------- theme toggles (shared with the bridge through localStorage) ---------- */
function setTheme(theme, mode, animate = true) {
  if (animate && document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) { document.startViewTransition(() => setTheme(theme, mode, false)); return; }
  if (theme) root.dataset.theme = theme; if (mode) root.dataset.mode = mode;
  try { localStorage.setItem("bridge.theme", root.dataset.theme); localStorage.setItem("bridge.mode", root.dataset.mode); } catch {}
  for (const b of document.querySelectorAll("#themeSeg button")) b.setAttribute("aria-checked", String(b.dataset.theme === root.dataset.theme));
  for (const b of document.querySelectorAll("#modeSeg button")) b.setAttribute("aria-checked", String(b.dataset.mode === root.dataset.mode));
}
$("#themeSeg").addEventListener("click", e => { const b = e.target.closest("button"); if (b) setTheme(b.dataset.theme); });
$("#modeSeg").addEventListener("click", e => { const b = e.target.closest("button"); if (b) setTheme(null, b.dataset.mode); });
setTheme(["xit", "starship", "obsidian", "neon", "mission", "nebula", "mono"].includes(root.dataset.theme) ? root.dataset.theme : "xit", root.dataset.mode, false);

/* ---------- where each credential comes from ---------- */
const WHERE = {
  claude: { url: "https://console.anthropic.com/settings/keys", text: "Create an API key" },
  ninjaone: { text: "Administration › Apps › API › Client App IDs › Add" },
  screenconnect: { text: "Your ScreenConnect web address (e.g. https://yourname.screenconnect.com)" },
  cloudflare: { url: "https://dash.cloudflare.com/profile/api-tokens", text: "Create a read-only API token" },
  github: { url: "https://github.com/settings/personal-access-tokens/new", text: "Fine-grained token, read-only" },
  ironscales: { url: "https://members.ironscales.com/", text: "Settings › Account Settings › General & Security" },
  wordpress: { text: "Each site: Users › Profile › Application Passwords" },
};
const SECRETISH = /secret|token|key|password|sites/i;
const FIELD_HELP = {
  "wordpress.sites": 'JSON: [{"url":"https://site","user":"opsbot","appPassword":"xxxx xxxx"}]',
  "screenconnect.baseUrl": "https://yourname.screenconnect.com",
  "ninjaone.baseUrl": "https://app.ninjarmm.com (US) · eu. · ca. · oc. · us2.",
};

let me = null, state = null;

function ring(pct) {
  const r = 42, C = 2 * Math.PI * r, ticks = Array.from({ length: 60 }, (_, i) => {
    const a = i / 60 * 2 * Math.PI - Math.PI / 2, on = i / 60 < pct / 100;
    return `<line x1="${50 + Math.cos(a) * 47}" y1="${50 + Math.sin(a) * 47}" x2="${50 + Math.cos(a) * (i % 5 ? 49 : 50.5)}" y2="${50 + Math.sin(a) * (i % 5 ? 49 : 50.5)}" stroke="${on ? "var(--ac)" : "var(--ln)"}" stroke-width=".7"/>`;
  }).join("");
  const col = pct >= 80 ? "var(--ok)" : pct >= 45 ? "var(--ac)" : "var(--warn)";
  return `<svg viewBox="0 0 100 100" role="img" aria-label="Launch readiness ${pct} percent">${ticks}
    <circle cx="50" cy="50" r="${r}" fill="none" stroke="var(--ln)" stroke-width="5" opacity=".5"/>
    <circle cx="50" cy="50" r="${r}" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round" opacity="${pct ? 1 : 0}" stroke-dasharray="${C * pct / 100} ${C}" transform="rotate(-90 50 50)" style="filter:drop-shadow(0 0 4px var(--glow));transition:stroke-dasharray .8s"/>
    <text class="v" x="50" y="53" text-anchor="middle">${pct}%</text><text class="u" x="50" y="63" text-anchor="middle">systems go</text></svg>`;
}

function renderCountdown() {
  const pct = state?.readiness ?? 0, steps = state?.steps ?? [
    { id: "microsoft", label: "Microsoft sign-in", done: !!me?.user, weight: 20, detail: "Sign in to unlock the rest." }];
  $("#bigRing").innerHTML = ring(pct);
  const left = steps.filter(s => !s.done && s.id !== "claude" && s.id !== "extras");
  $("#statusLine").textContent = !me?.user ? "Sign in with Microsoft to begin" : left.length ? `T-minus ${left.length} system${left.length > 1 ? "s" : ""}` : "All core systems go";
  $("#steps").innerHTML = steps.map((s, i) => `<li><button data-go="${s.id}" data-done="${s.done ? 1 : 0}"><span class="ck">${s.done ? "✓" : i + 1}</span>
    <span>${esc(s.label)}<small>${esc(s.detail)}</small></span><span class="w">${s.done ? "GO" : `+${s.weight}%`}</span></button></li>`).join("");
  const live = !!state?.liveReady, b = $("#launchBtn");
  b.classList.toggle("demo", !live); b.textContent = live ? "🚀 Launch Bridge" : "🛰 Launch Bridge (demo data)";
  $("#launchNote").textContent = live ? "NinjaOne is connected: the bridge shows your real tickets and customers." : "Until NinjaOne is connected the bridge runs on labelled demo data.";
}
$("#steps").addEventListener("click", e => {
  const b = e.target.closest("[data-go]"); if (!b) return;
  const id = b.dataset.go === "bridge" ? "drop" : b.dataset.go === "extras" ? "svc-cloudflare" : `svc-${b.dataset.go}`;
  const el = document.getElementById(id); if (!el) return;
  el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1400); el.querySelector("input, button, a")?.focus({ preventScroll: true });
});

function microsoftCard() {
  if (me?.user) return `<article class="svc core-step" id="svc-microsoft"><header><span class="mark">MS</span><div><h3>Microsoft 365 / Intune</h3><div class="cat">Identity &amp; sign-in</div></div><span class="state" data-h="connected">signed in</span></header>
    <p>Signed in as <b>${esc(me.user)}</b>. Only this admin account can use the console.</p>
    <div class="actions"><a class="btn" href="/auth/login">Re-consent / switch</a><a class="btn" href="https://entra.microsoft.com/" target="_blank" rel="noopener noreferrer">Entra ↗</a><a class="btn" href="https://intune.microsoft.com/" target="_blank" rel="noopener noreferrer">Intune ↗</a></div></article>`;
  if (!me?.msConfigured) return `<article class="svc core-step" id="svc-microsoft"><header><span class="mark">MS</span><div><h3>Microsoft sign-in</h3><div class="cat">Step 1 · one time</div></div><span class="state" data-h="not_configured">not set up</span></header>
    <p>The console needs its own Microsoft app registration. The launcher creates it for you: close the console and run it again from the desktop shortcut, or run this in the console folder and sign in as a Global Administrator when asked:</p>
    <div class="copy"><input readonly value="powershell -NoProfile -ExecutionPolicy Bypass -File .\\Register-XITConsoleApp.ps1"><button data-copy>Copy</button></div>
    <p>It shows what it will create and waits for Y. No secrets, licences or costs. Then restart the console and come back here.</p></article>`;
  return `<article class="svc core-step" id="svc-microsoft"><header><span class="mark">MS</span><div><h3>Microsoft sign-in</h3><div class="cat">Step 1</div></div><span class="state" data-h="not_configured">sign in</span></header>
    <p>The app registration is ready. Sign in with your admin account (MFA applies as usual).</p>
    <div class="actions"><a class="btn go" href="/auth/login">Sign in with Microsoft</a></div></article>`;
}

function serviceCard(s) {
  const w = WHERE[s.id] ?? {}, locked = !me?.user;
  const fields = (s.fields ?? []).map(f => `<div class="field"><label for="f-${esc(f.name)}">${esc(f.name)} ${f.set ? '<span class="saved">● saved</span>' : f.required ? '<span class="req">required</span>' : "<span>optional</span>"}</label>
    <input id="f-${esc(f.name)}" data-name="${esc(f.name)}" data-svc="${esc(s.id)}" type="${SECRETISH.test(f.name) ? "password" : "text"}" autocomplete="off" spellcheck="false"
      placeholder="${esc(f.set ? "saved · type to replace" : FIELD_HELP[f.name] ?? "")}"><button data-save="${esc(f.name)}">Save</button></div>`).join("");
  const err = s.lastTest && !s.lastTest.ok ? `<p class="err">Last test: ${esc(s.lastTest.error)}</p>` : "";
  const signIn = s.signIn ? `<a class="btn ${s.configured && !s.signedIn ? "go" : ""}" href="${esc(s.signIn)}" ${s.fields?.some(f => f.required && !f.set) ? 'aria-disabled="true" title="Save the Client ID first"' : ""}>Sign in with ${esc(s.name)}</a>` : "";
  const getKey = w.url ? `<a class="btn" href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">${esc(w.text)} ↗</a>` : "";
  const open = safeUrl(s.consoleUrl) ? `<a class="btn" href="${esc(safeUrl(s.consoleUrl))}" target="_blank" rel="noopener noreferrer">Open ${esc(s.name)} ↗</a>` : "";
  const redirect = s.redirectUri ? `<div class="copy"><input readonly value="${esc(s.redirectUri)}" aria-label="Redirect URI"><button data-copy>Copy redirect URI</button></div>` : "";
  const label = s.health === "connected" ? (s.signedIn === false && s.signIn ? "keys saved" : s.mode ?? "connected") : s.health === "not_configured" ? "not set up" : s.health;
  return `<article class="svc ${locked ? "locked" : ""} ${["ninjaone", "screenconnect"].includes(s.id) ? "core-step" : ""}" id="svc-${esc(s.id)}">
    <header><span class="mark" style="color:${esc(s.color)};border-color:${esc(s.color)}">${esc(s.mark)}</span><div><h3>${esc(s.name)}</h3><div class="cat">${esc(s.category)}</div></div><span class="state" data-h="${esc(s.health)}">${esc(label)}</span></header>
    ${s.hint ? `<p>${esc(s.hint)}</p>` : !w.url && w.text ? `<p>${esc(w.text)}</p>` : ""}
    ${redirect}${fields ? `<div class="fields">${fields}</div>` : ""}${err}
    <div class="actions">${signIn}${s.kind !== "planned" && s.id !== "splashtop" ? `<button class="btn" data-test="${esc(s.id)}">Test</button>` : ""}${getKey}${open}</div></article>`;
}

function render() {
  renderCountdown();
  const order = ["ninjaone", "screenconnect", "claude", "cloudflare", "github", "wordpress", "ironscales", "splashtop"];
  const svcs = (state?.services ?? []).filter(s => s.id !== "microsoft" && s.kind !== "planned").sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  $("#svcGrid").innerHTML = microsoftCard() + (me?.user ? svcs.map(serviceCard).join("") :
    `<article class="svc locked"><p>NinjaOne, ScreenConnect, Claude, Cloudflare, GitHub, WordPress and IRONSCALES unlock after Microsoft sign-in, so only your admin account can save keys.</p></article>`);
  $("#svcHint").textContent = me?.user ? "keys are encrypted on this PC and never sent to the browser or to Claude" : "";
}

$("#svcGrid").addEventListener("click", async e => {
  const cp = e.target.closest("[data-copy]");
  if (cp) { const i = cp.parentElement.querySelector("input"); try { await navigator.clipboard.writeText(i.value); toast("Copied."); } catch { i.select(); } return; }
  const sv = e.target.closest("[data-save]");
  if (sv) {
    const input = document.getElementById(`f-${sv.dataset.save}`), value = input.value.trim();
    if (!value) return toast("Type a value first.");
    try { await api("/api/credentials", { method: "POST", body: JSON.stringify({ name: input.dataset.name, value, service: input.dataset.svc }) }); input.value = ""; toast(`${input.dataset.name} saved.`); await refresh(); }
    catch (err) { toast(`Not saved: ${err.message}`); }
    return;
  }
  const t = e.target.closest("[data-test]");
  if (t) {
    t.textContent = "Testing…"; t.setAttribute("aria-disabled", "true");
    try { const r = await api(`/api/services/${t.dataset.test}/test`, { method: "POST", body: "{}" }); toast(r.ok ? `${t.dataset.test}: connected ✓` : `${t.dataset.test}: ${r.error}`); }
    catch (err) { toast(`Test failed: ${err.message}`); }
    await refresh();
  }
});
$("#svcGrid").addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches(".field input")) e.target.parentElement.querySelector("[data-save]").click(); });

/* ---------- setup file ---------- */
const drop = $("#drop"), fileIn = $("#setupFile");
async function importFile(f) {
  if (!me?.user) return toast("Sign in with Microsoft first.");
  if (f.size > 512_000) return toast("That file is too large for a setup file.");
  let json; try { json = JSON.parse(await f.text()); } catch { return toast("That is not a JSON setup file."); }
  try {
    const r = await api("/api/launchpad/import", { method: "POST", body: JSON.stringify(json) });
    $("#importResult").innerHTML = `${r.applied.length ? `Applied: ${r.applied.map(esc).join(", ")}.` : "Nothing applied."}${r.refused.length ? `<br>Refused: ${r.refused.map(esc).join("; ")}.` : ""}`;
    await refresh();
  } catch (err) { toast(`Import failed: ${err.message}`); }
}
fileIn.addEventListener("change", () => fileIn.files[0] && importFile(fileIn.files[0]));
drop.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileIn.click(); } });
for (const ev of ["dragenter", "dragover"]) drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); });
for (const ev of ["dragleave", "drop"]) drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); });
drop.addEventListener("drop", e => { const f = e.dataTransfer.files[0]; if (f) importFile(f); });

let toastT; function toast(m) { const t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 5000); }

async function refresh() {
  try { me = await (await fetch("/auth/me")).json(); } catch { me = null; }
  state = null;
  if (me?.user) { try { state = await api("/api/launchpad"); } catch (err) { if (err.status !== 401) toast(`Could not read status: ${err.message}`); } }
  render();
}
await refresh();
const qs = new URLSearchParams(location.search);
if (qs.get("connected")) { toast(`${qs.get("connected")} connected.`); history.replaceState(null, "", location.pathname); }

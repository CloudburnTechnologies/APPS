import { demoBridge, DEFAULT_APPS, DEMO_CONNECTORS } from "./bridge-demo.js";

const $ = s => document.querySelector(s);
const root = document.documentElement;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = u => { try { const x = new URL(u, location.href); return ["http:", "https:"].includes(x.protocol) ? x.href : ""; } catch { return ""; } };
const ext = (url, label, cls = "btn") => { const u = safeUrl(url); return u ? `<a class="${cls}" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${label}</a>` : `<span class="${cls}" aria-disabled="true" title="Not linked yet">${label}</span>`; };
const css = n => getComputedStyle(root).getPropertyValue(n).trim();

let D = null; // bridge data
let ticketFilter = "all";

/* ---------------- theme + mode toggles ---------------- */
const THEMES = ["xit", "starship", "obsidian", "neon", "mission", "nebula", "mono"];
function setTheme(theme, mode, animate = true) { // cross-fade with a View Transition where supported
  if (animate && document.startViewTransition && !reduced.matches) { document.startViewTransition(() => setTheme(theme, mode, false)); return; }
  if (theme) root.dataset.theme = theme;
  if (mode) root.dataset.mode = mode;
  try { localStorage.setItem("bridge.theme", root.dataset.theme); localStorage.setItem("bridge.mode", root.dataset.mode); } catch {}
  for (const b of document.querySelectorAll("#themeSeg button")) b.setAttribute("aria-checked", String(b.dataset.theme === root.dataset.theme));
  for (const b of document.querySelectorAll("#modeSeg button")) b.setAttribute("aria-checked", String(b.dataset.mode === root.dataset.mode));
  if (D) render(); // ring/planet colors come from tokens
  fx.reset();
}
$("#themeSeg").addEventListener("click", e => { const b = e.target.closest("button"); if (b) setTheme(b.dataset.theme); });
$("#modeSeg").addEventListener("click", e => { const b = e.target.closest("button"); if (b) setTheme(null, b.dataset.mode); });
for (const seg of ["#themeSeg", "#modeSeg"]) $(seg).addEventListener("keydown", e => { // arrow keys inside a radiogroup
  if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
  const bs = [...$(seg).querySelectorAll("button")], i = bs.indexOf(document.activeElement); if (i < 0) return;
  const n = bs[(i + (e.key === "ArrowRight" ? 1 : bs.length - 1)) % bs.length]; n.focus(); n.click();
});

/* ---------------- background: starfield / warp ---------------- */
const fx = (() => {
  const c = $("#fx"), g = c.getContext("2d"); let stars = [], w = 0, h = 0, warp = 0, raf = 0, last = 0;
  function size() {
    const dpr = Math.min(devicePixelRatio || 1, 2), budget = 8.3e6; // cap the backing store near 4K
    w = innerWidth; h = innerHeight; const s = Math.min(dpr, Math.sqrt(budget / (w * h)));
    c.width = Math.round(w * s); c.height = Math.round(h * s); g.setTransform(s, 0, 0, s, 0, 0);
    stars = Array.from({ length: Math.round(Math.min(900, w * h / 2600)) }, () => ({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: Math.random(), s: Math.random() }));
  }
  function frame(t) {
    raf = 0; if (root.dataset.theme !== "starship" || document.hidden) return;
    const dt = Math.min(50, t - (last || t)); last = t;
    const rgb = css("--star") || "255,255,255", light = root.dataset.mode === "light";
    g.clearRect(0, 0, w, h);
    const speed = reduced.matches ? 0 : (0.00004 + warp * 0.0009) * dt; warp *= 0.94;
    const cx = w / 2, cy = h / 2;
    for (const st of stars) {
      st.z -= speed; if (st.z <= 0.02) { st.z = 1; st.x = Math.random() * 2 - 1; st.y = Math.random() * 2 - 1; }
      const k = 0.5 / st.z, x = cx + st.x * cx * k, y = cy + st.y * cy * k;
      if (x < 0 || x > w || y < 0 || y > h) continue;
      const a = Math.min(1, (1 - st.z) * 1.3) * (light ? 0.45 : 0.9), r = (1 - st.z) * 1.6 + st.s * 0.4;
      g.strokeStyle = g.fillStyle = `rgba(${rgb},${a})`;
      if (warp > 0.05) { const k2 = 0.5 / (st.z + speed * 6); g.lineWidth = r; g.beginPath(); g.moveTo(x, y); g.lineTo(cx + st.x * cx * k2, cy + st.y * cy * k2); g.stroke(); }
      else { g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill(); }
    }
    if (!reduced.matches) raf = requestAnimationFrame(frame);
  }
  const start = () => { if (!raf) raf = requestAnimationFrame(frame); };
  addEventListener("resize", () => { size(); start(); });
  document.addEventListener("visibilitychange", start);
  size();
  return { reset() { g.clearRect(0, 0, w, h); last = 0; start(); }, jump() { warp = 1; start(); } };
})();

/* ---------------- tooltip ---------------- */
const tip = $("#tip");
function showTip(html, e) { tip.innerHTML = html; tip.hidden = false; moveTip(e); }
function moveTip(e) { const r = tip.getBoundingClientRect(); tip.style.left = Math.min(innerWidth - r.width - 8, e.clientX + 14) + "px"; tip.style.top = Math.min(innerHeight - r.height - 8, e.clientY + 14) + "px"; }
const hideTip = () => { tip.hidden = true; };
document.addEventListener("pointermove", e => { if (!tip.hidden) moveTip(e); });

/* ---------------- rings ---------------- */
// segs: [{v, color, label}]. Each arc is hoverable and announces its value.
function ring({ segs, center, unit, caption, size = 100 }) {
  const r = 38, C = 2 * Math.PI * r, total = segs.reduce((n, s) => n + s.v, 0) || 1; let off = 0;
  const gap = segs.filter(s => s.v > 0).length > 1 ? 1.6 : 0;
  const arcs = segs.map(s => {
    const len = Math.max(0, (s.v / total) * C - gap);
    const a = `<circle class="seg-arc" cx="50" cy="50" r="${r}" fill="none" stroke="${s.color}" stroke-width="8" stroke-linecap="butt"
      stroke-dasharray="${len} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 50 50)" style="filter:drop-shadow(0 0 3px var(--glow))"
      data-tip="${esc(`<b>${s.label}</b> · ${s.v}${s.suffix ?? ""} (${Math.round(100 * s.v / total)}%)`)}" tabindex="0" role="img" aria-label="${esc(`${s.label}: ${s.v}`)}"></circle>`;
    off += (s.v / total) * C; return a;
  }).join("");
  return `<figure class="ring" style="margin:0"><svg viewBox="0 0 100 100" width="${size}">
    <circle cx="50" cy="50" r="${r}" fill="none" stroke="var(--ln)" stroke-width="8" opacity=".5"/>
    <circle cx="50" cy="50" r="${r + 7}" fill="none" stroke="var(--ln)" stroke-width=".6" stroke-dasharray="1 3"/>${arcs}
    <text class="v" x="50" y="53" text-anchor="middle">${esc(center)}</text><text class="u" x="50" y="64" text-anchor="middle">${esc(unit ?? "")}</text></svg>
    <figcaption>${esc(caption)}</figcaption></figure>`;
}
function bindTips(scope) {
  for (const el of scope.querySelectorAll("[data-tip]")) {
    el.addEventListener("pointerenter", e => showTip(el.dataset.tip, e));
    el.addEventListener("pointerleave", hideTip);
    el.addEventListener("focus", () => { const r = el.getBoundingClientRect(); showTip(el.dataset.tip, { clientX: r.right, clientY: r.top }); });
    el.addEventListener("blur", hideTip);
  }
}

function renderVitals() {
  const f = D.fleet, P = p => D.tickets.filter(t => t.priority === p).length, over = D.tickets.filter(t => t.overdue).length;
  $("#rings").innerHTML = [
    ring({ caption: "Fleet online", center: `${Math.round(100 * f.online / (f.total || 1))}%`, unit: `${f.online}/${f.total}`,
      segs: [{ v: f.online, color: "var(--ok)", label: "Online" }, { v: f.total - f.online, color: "var(--crit)", label: "Offline" }] }),
    ring({ caption: "Tickets by priority", center: D.tickets.length, unit: "open",
      segs: ["P1", "P2", "P3", "P4"].map(p => ({ v: P(p), color: `var(--${p.toLowerCase()})`, label: p })) }),
    ring({ caption: "Alerts", center: f.alerts.crit + f.alerts.warn + f.alerts.info, unit: "active",
      segs: [{ v: f.alerts.crit, color: "var(--crit)", label: "Critical" }, { v: f.alerts.warn, color: "var(--warn)", label: "Warning" }, { v: f.alerts.info, color: "var(--ac)", label: "Info" }] }),
    ring({ caption: "SLA on track", center: `${f.slaMet}%`, unit: `${over} overdue`,
      segs: [{ v: D.tickets.length - over, color: "var(--ok)", label: "On track" }, { v: over, color: "var(--crit)", label: "Overdue" }] }),
  ].join("");
  const stat = (k, v, s = "") => `<div><dt>${k}</dt><dd>${esc(v)} <small>${esc(s)}</small></dd></div>`;
  $("#stats").innerHTML = stat("Customers", D.customers.length) + stat("Devices", f.total) + stat("Patched", f.patched == null ? "—" : `${f.patched}%`, f.patched == null ? "not wired" : "")
    + stat("Overdue", over, "tickets") + (f.backupsOk != null ? stat("Backups OK", `${f.backupsOk}%`) : "") + (f.avgResponseMin != null ? stat("Avg response", f.avgResponseMin, "min") : "");
  bindTips($("#rings"));
  const load = [...D.customers].map(c => ({ c, n: D.tickets.filter(t => t.customerId === c.id).length, a: (D.alerts ?? []).filter(a => a.customerId === c.id).length }))
    .sort((x, y) => (y.n + y.a) - (x.n + x.a)).slice(0, 6), max = Math.max(1, ...load.map(l => l.n + l.a));
  $("#load").innerHTML = load.map(l => `<li><button data-cust="${l.c.id}" data-tip="${esc(`<b>${l.c.name}</b> · ${l.n} tickets · ${l.a} alerts`)}">
    <span class="nm">${esc(l.c.name)}</span><span class="bars"><i style="width:${100 * l.n / max}%;background:var(--ac)"></i><i style="width:${100 * l.a / max}%;background:var(--crit)"></i></span><b>${l.n + l.a}</b></button></li>`).join("");
  bindTips($("#load"));
}
$("#load").addEventListener("click", e => { const b = e.target.closest("[data-cust]"); if (b) openCustomer(Number(b.dataset.cust)); });

/* ---------------- star map ---------------- */
let orbitRaf = 0;
function renderMap() {
  const svg = $("#starmap"), W = 600, H = 260, cx = W / 2, cy = H / 2;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const cs = [...D.customers].sort((a, b) => b.devices - a.devices);
  const maxDev = Math.max(...cs.map(c => c.devices), 1);
  const rings = [0.42, 0.66, 0.9];
  const planets = cs.map((c, i) => ({ c, orbit: rings[i % 3], a0: (i / cs.length) * Math.PI * 2 + i * 0.7, speed: 0.00002 + (3 - i % 3) * 0.000012, r: 5 + 11 * Math.sqrt(c.devices / maxDev) }));
  const hc = h => `var(--${h === "crit" ? "crit" : h === "warn" ? "warn" : "ok"})`;
  svg.innerHTML = `<defs><radialGradient id="sunG"><stop offset="0" stop-color="var(--ac)" stop-opacity=".9"/><stop offset=".4" stop-color="var(--ac)" stop-opacity=".35"/><stop offset="1" stop-color="var(--ac)" stop-opacity="0"/></radialGradient></defs>
    ${rings.map(k => `<ellipse class="orbit" cx="${cx}" cy="${cy}" rx="${(W / 2 - 24) * k}" ry="${(H / 2 - 14) * k}"/>`).join("")}
    <circle cx="${cx}" cy="${cy}" r="34" fill="url(#sunG)" opacity=".22"/><circle class="core-ring" cx="${cx}" cy="${cy}" r="22"/>
    <use class="core-mark" href="#xit-mark" x="${cx - 19}" y="${cy - 14.4}" width="38" height="28.8"/>
    ${planets.map((p, i) => `<g class="planet" data-i="${i}" tabindex="0" role="button" aria-label="${esc(`${p.c.name}: ${p.c.devices} devices, ${p.c.tickets ?? 0} tickets, health ${p.c.health}`)}">
      <circle class="halo" r="${p.r + 4}" stroke="${hc(p.c.health)}" ${p.c.health === "crit" ? `stroke-dasharray="2 2"` : ""}/>
      <circle class="body" data-h="${p.c.health}" r="${p.r}" fill="${hc(p.c.health)}" style="filter:drop-shadow(0 0 5px ${hc(p.c.health)})"/>
      <text y="${p.r + 13}" text-anchor="middle">${esc(p.c.name)}</text></g>`).join("")}`;
  const gs = [...svg.querySelectorAll(".planet")];
  gs.forEach((g, i) => {
    const c = planets[i].c, open = D.tickets.filter(t => t.customerId === c.id).length;
    const html = `<b>${esc(c.name)}</b>${c.tier ? ` · ${esc(c.tier)}` : ""}<br>${c.online}/${c.devices} online · ${c.alerts} alerts · ${open} open tickets`;
    g.addEventListener("pointerenter", e => showTip(html, e)); g.addEventListener("pointerleave", hideTip);
    g.addEventListener("click", () => openCustomer(c.id));
    g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openCustomer(c.id); } });
  });
  const place = t => planets.forEach((p, i) => {
    const a = p.a0 + (reduced.matches ? 0 : t * p.speed);
    gs[i].setAttribute("transform", `translate(${(cx + Math.cos(a) * (W / 2 - 24) * p.orbit).toFixed(1)} ${(cy + Math.sin(a) * (H / 2 - 14) * p.orbit).toFixed(1)})`);
  });
  cancelAnimationFrame(orbitRaf);
  const loop = t => { place(t); if (!reduced.matches) orbitRaf = requestAnimationFrame(loop); };
  loop(performance.now());
}

/* ---------------- tickets ---------------- */
const custName = id => D.customers.find(c => c.id === id)?.name ?? "—";
function slaText(t, now = Date.now()) {
  const ms = Date.parse(t.slaDueAt) - now, over = ms < 0, m = Math.abs(ms) / 60000;
  const s = m < 60 ? `${Math.floor(m)}m ${String(Math.floor((Math.abs(ms) / 1000) % 60)).padStart(2, "0")}s` : m < 1440 ? `${Math.floor(m / 60)}h ${Math.floor(m % 60)}m` : `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`;
  return { over, text: over ? `−${s}` : s };
}
function renderTickets() {
  const risk = t => (Date.parse(t.slaDueAt) < Date.now() ? 0 : 10) + Number(t.priority[1]);
  const list = [...D.tickets].sort((a, b) => risk(a) - risk(b) || a.slaDueAt.localeCompare(b.slaDueAt)).filter(t => ticketFilter === "all" ? true : ticketFilter === "overdue" ? Date.parse(t.slaDueAt) < Date.now() : t.priority === ticketFilter);
  $("#ticketCount").textContent = D.tickets.length;
  $("#tickets").innerHTML = list.map((t, i) => { const s = slaText(t), sc = safeUrl(t.links?.screenconnect), nj = safeUrl(t.links?.ninjaDevice); return `<li class="tkrow" style="--i:${i}"><button class="tk" data-id="${t.id}" style="--pc:var(--${t.priority.toLowerCase()})">
    <span class="bar"></span>
    <span><span class="t"><b>#${t.id}</b>${esc(t.subject)}</span><small>${esc(custName(t.customerId))} · ${esc(t.deviceName ?? "no device")} · ${esc(t.priority)} · ${esc(t.status)}</small></span>
    ${t.recommend ? `<span class="chip" title="Recommended script">▶ ${esc(t.recommend.title)}</span>` : "<span></span>"}
    <span class="sla" data-sla="${t.id}" data-over="${s.over ? 1 : 0}">${s.text}<br><small>${s.over ? "overdue" : "SLA left"}</small></span></button>
    ${sc ? `<a class="zap" href="${esc(sc)}" target="_blank" rel="noopener noreferrer" title="ScreenConnect: join ${esc(t.deviceName ?? "")}" aria-label="ScreenConnect join ${esc(t.deviceName ?? "")}">⚡</a>` : `<span class="zap" aria-disabled="true" title="No ScreenConnect session matched">⚡</span>`}
    ${nj ? `<a class="zap nj" href="${esc(nj)}" target="_blank" rel="noopener noreferrer" title="NinjaOne: open ${esc(t.deviceName ?? "device")}" aria-label="NinjaOne device ${esc(t.deviceName ?? "")}">N1</a>` : `<span class="zap nj" aria-disabled="true" title="No NinjaOne device linked">N1</span>`}</li>`; }).join("")
    || `<li class="note">No tickets match this filter.</li>`;
}
$("#tickets").addEventListener("click", e => { const b = e.target.closest(".tk"); if (b) openTicket(Number(b.dataset.id)); });
$("#filters").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return; ticketFilter = b.dataset.f;
  for (const x of $("#filters").querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b)); renderTickets();
});
setInterval(() => { // live SLA countdown
  if (!D) return;
  for (const el of document.querySelectorAll("[data-sla]")) {
    const t = D.tickets.find(x => x.id === Number(el.dataset.sla)); if (!t) continue; const s = slaText(t);
    el.dataset.over = s.over ? 1 : 0; el.innerHTML = `${s.text}<br><small>${s.over ? "overdue" : "SLA left"}</small>`;
  }
  const d = new Date(), start = new Date(d.getFullYear(), 0, 0), doy = Math.floor((d - start) / 864e5);
  $("#clock").textContent = `SD ${d.getFullYear()}.${String(doy).padStart(3, "0")} · ${d.toLocaleTimeString([], { hour12: false })}`;
}, 1000);

/* ---------------- side + ticker + header ---------------- */
function renderSide() {
  const apps = D.apps?.length ? D.apps : DEFAULT_APPS;
  $("#apps").innerHTML = apps.map(a => { const u = safeUrl(a.url); return u ? `<a class="app" href="${esc(u)}" target="_blank" rel="noopener noreferrer" title="${esc(a.label)}"><b>${esc(a.icon ?? a.label.slice(0, 2).toUpperCase())}</b>${esc(a.label)}</a>` : ""; }).join("");
  $("#bay").innerHTML = (D.scripts ?? []).map(x => `<li data-tip="${esc(`<b>${x.title}</b><br>${x.description}`)}"><b>${esc(x.title)}</b><small>${esc(x.modes.join(" · "))}</small></li>`).join("");
  bindTips($("#bay"));
  $("#feed").innerHTML = (D.feed ?? []).map(f => `<li><time>${esc(new Date(f.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }))}</time>${esc(f.text)}</li>`).join("") || `<li>No tasks yet.</li>`;
  const items = (D.alerts ?? []).map((a, i) => `<button data-s="${esc(a.severity)}" data-c="${a.customerId ?? ""}"><i>● ${esc(a.severity.toUpperCase())}</i> ${esc(a.text)}</button>`).join("");
  $("#ticker").innerHTML = items ? items + items.replace(/<button /g, '<button aria-hidden="true" tabindex="-1" ') : "<span>No active alerts</span>"; // doubled for a seamless loop
  $("#lights").innerHTML = (D.connectors?.length ? D.connectors.filter(c => c.health !== "planned") : DEMO_CONNECTORS).slice(0, 7)
    .map(c => `<span class="light" data-h="${esc(D.demo && c.health !== "connected" ? "demo" : c.health)}" title="${esc(`${c.name}: ${c.health}`)}"><i></i>${esc(c.name.split(" ")[0])}</span>`).join("");
  $("#demoBadge").hidden = !D.demo;
  if ("static" in root.dataset) { $("#demoBadge").textContent = "DEMO DATA"; $("#demoBadge").removeAttribute("href"); }
}
$("#ticker").addEventListener("click", e => { const b = e.target.closest("button[data-c]"); if (b?.dataset.c) openCustomer(Number(b.dataset.c)); });

function render() { renderVitals(); renderMap(); renderTickets(); renderSide(); }

/* ---------------- HUD ---------------- */
const hud = $("#hud");
async function closeDialog(d) { // exit animation with fallback for browsers without overlay/display transitions
  if (!d.open) return;
  if (!(CSS.supports?.("overlay", "auto"))) {
    d.setAttribute("data-closing", "");
    const an = d.getAnimations({ subtree: true });
    if (an.length) await Promise.race([Promise.allSettled(an.map(a => a.finished)), new Promise(r => setTimeout(r, 400))]);
    else await new Promise(r => setTimeout(r, reduced.matches ? 100 : 280));
    d.removeAttribute("data-closing");
  }
  d.close();
}
for (const d of [hud, $("#palette")]) {
  d.addEventListener("click", e => { if (e.target === d) closeDialog(d); }); // light dismiss on backdrop
  d.addEventListener("cancel", e => { e.preventDefault(); closeDialog(d); });
}
$("#hudClose").addEventListener("click", () => closeDialog(hud));
const hudStack = []; let hudCur = null;
function openHud(html, view) { // view = ["ticket"|"customer", id]; keeps a back stack while the HUD is open
  if (!hud.open) hudStack.length = 0; else if (hudCur && view && hudCur.join() !== view.join()) hudStack.push(hudCur);
  hudCur = view ?? null;
  $("#hudBody").innerHTML = html + (hudStack.length ? `<button class="hud-back" data-back>‹ Back</button>` : ""); if (!hud.open) { hud.showModal(); fx.jump(); } bindTips($("#hudBody")); $("#hudClose").focus(); }

function scriptBlock(t, rec) {
  const s = D.scripts?.find(x => x.id === rec.scriptId);
  const modes = rec.modes ?? s?.modes ?? [rec.mode];
  return `<div class="rec"><div class="name">${esc(rec.title)}</div><div class="why">${esc(rec.reason)}</div>
    <div class="modes">${modes.map(m => `<button class="btn ${m === rec.mode ? "go" : ""}" data-launch="${esc(rec.scriptId)}" data-mode="${esc(m)}" data-ticket="${t?.id ?? ""}">▶ Launch ${esc(m)}</button>`).join("")}</div>
    <p class="note">Runs as a console task linked to the ticket: approval gates, the task log and the internal ticket note all apply. Modes other than report need a second click to confirm.</p></div>`;
}
function openTicket(id) {
  const t = D.tickets.find(x => x.id === id); if (!t) return;
  const c = D.customers.find(x => x.id === t.customerId) ?? {}, s = slaText(t);
  const others = (D.scripts ?? []).filter(x => x.id !== t.recommend?.scriptId);
  openHud(`<div class="kicker">Ticket #${t.id} · ${esc(t.priority)} · ${esc(t.status)}${D.demo ? " · DEMO" : ""}</div>
    <h3 id="hudTitle">${esc(t.subject)}</h3>
    <div class="meta"><span>Customer <b>${esc(c.name ?? "—")}</b></span><span>Requester <b>${esc(t.requester || "—")}</b></span><span>Device <b>${esc(t.deviceName ?? "—")}</b></span>
      <span>SLA <b style="color:var(--${s.over ? "crit" : "ok"})" data-sla="${t.id}" data-over="${s.over ? 1 : 0}">${s.text}</b></span><span>Opened <b>${esc(new Date(t.createdAt).toLocaleString())}</b></span></div>
    <div class="grid2">
      <div style="display:grid;gap:1.2rem;align-content:start">
        <section><h4>Remote &amp; links</h4><div class="actions">
          ${ext(t.links?.screenconnect, "⚡ ScreenConnect", "btn go")}${ext(t.links?.ninjaDevice, "NinjaOne device")}${ext(t.links?.ninjaTicket, "NinjaOne ticket")}
          ${c.contact?.phone ? `<a class="btn" href="tel:${esc(c.contact.phone.replace(/[^+\d]/g, ""))}">☎ ${esc(c.contact.phone)}</a>` : ""}
          ${c.contact?.email ? `<a class="btn" href="mailto:${esc(c.contact.email)}">✉ Email</a>` : ""}
          <button class="btn" data-cust="${c.id ?? ""}">Customer HUD</button></div>
          ${t.links?.screenconnect ? "" : `<p class="note">No ScreenConnect session matched this device name.</p>`}</section>
        <section><h4>Details</h4><p>${esc(t.description || "No description.")}</p></section>
      </div>
      <div style="display:grid;gap:1.2rem;align-content:start">
        <section><h4>Recommended script</h4>${t.recommend ? scriptBlock(t, t.recommend) : `<p class="note">No script matched.</p>`}
          ${others.length ? `<div class="other-scripts">${others.map(o => `<button data-pick="${esc(o.id)}">${esc(o.title)}<br><small>${esc(o.description).slice(0, 110)}</small></button>`).join("")}</div>` : ""}</section>
        <section><h4>Customer docs</h4><ul class="links">${(c.docs ?? []).map(d => `<li>${ext(d.url, `📄 ${esc(d.label)}`, "")}</li>`).join("") || `<li class="note">None yet: add them in data/bridge.json.</li>`}</ul></section>
      </div></div>`, ["ticket", t.id]);
  $("#hudBody").dataset.ticket = t.id;
}
function openCustomer(id) {
  const c = D.customers.find(x => x.id === id); if (!c) return;
  const ts = D.tickets.filter(t => t.customerId === id), al = (D.alerts ?? []).filter(a => a.customerId === id);
  openHud(`<div class="kicker">Customer${c.tier ? ` · ${esc(c.tier)}` : ""}${D.demo ? " · DEMO" : ""}</div><h3 id="hudTitle">${esc(c.name)}</h3>
    <div class="meta"><span>Contact <b>${esc(c.contact?.name ?? "—")}</b></span>${c.contact?.phone ? `<span>☎ <b>${esc(c.contact.phone)}</b></span>` : ""}${c.contact?.email ? `<span>✉ <b>${esc(c.contact.email)}</b></span>` : ""}</div>
    <div class="grid2">
      <div style="display:grid;gap:1.2rem;align-content:start">
        <section><h4>Health</h4><div class="mini-rings">
          ${ring({ caption: "Online", center: `${c.online}/${c.devices}`, unit: "devices", segs: [{ v: c.online, color: "var(--ok)", label: "Online" }, { v: c.devices - c.online, color: "var(--crit)", label: "Offline" }] })}
          ${ring({ caption: "Tickets", center: ts.length, unit: "open", segs: ["P1", "P2", "P3", "P4"].map(p => ({ v: ts.filter(t => t.priority === p).length, color: `var(--${p.toLowerCase()})`, label: p })) })}
          ${ring({ caption: "Alerts", center: al.length, unit: "active", segs: [{ v: al.filter(a => a.severity === "crit").length, color: "var(--crit)", label: "Critical" }, { v: al.filter(a => a.severity !== "crit").length || (al.length ? 0 : 1), color: al.length ? "var(--warn)" : "var(--ln)", label: al.length ? "Other" : "None" }] })}
        </div></section>
        <section><h4>Open tickets</h4><ol class="tickets" style="max-height:40vh">${ts.map(t => `<li><button class="tk" data-open="${t.id}" style="--pc:var(--${t.priority.toLowerCase()})"><span class="bar"></span><span><span class="t"><b>#${t.id}</b>${esc(t.subject)}</span><small>${esc(t.deviceName ?? "")} · ${esc(t.priority)}</small></span><span></span><span class="sla" data-over="${slaText(t).over ? 1 : 0}">${slaText(t).text}</span></button></li>`).join("") || `<li class="note">No open tickets.</li>`}</ol></section>
      </div>
      <div style="display:grid;gap:1.2rem;align-content:start">
        <section><h4>Links</h4><div class="actions">${(c.links ?? []).map(l => ext(l.url, esc(l.label))).join("") || `<span class="note">None yet.</span>`}</div></section>
        <section><h4>Documentation</h4><ul class="links">${(c.docs ?? []).map(d => `<li>${ext(d.url, `📄 ${esc(d.label)}`, "")}</li>`).join("") || `<li class="note">None yet: add them in data/bridge.json.</li>`}</ul></section>
        <section><h4>Alerts</h4><ul class="links">${al.map(a => `<li><span style="color:var(--${a.severity === "crit" ? "crit" : a.severity === "warn" ? "warn" : "ac"})">●</span> ${esc(a.text)}</li>`).join("") || `<li class="note">All clear.</li>`}</ul></section>
      </div></div>`, ["customer", c.id]);
}

$("#hudBody").addEventListener("click", async e => {
  if (e.target.closest("[data-back]")) { const [k, id] = hudStack.pop(); hudCur = null; (k === "ticket" ? openTicket : openCustomer)(id); return; }
  const cust = e.target.closest("[data-cust]"); if (cust?.dataset.cust) return openCustomer(Number(cust.dataset.cust));
  const op = e.target.closest("[data-open]"); if (op) return openTicket(Number(op.dataset.open));
  const pick = e.target.closest("[data-pick]");
  if (pick) { // swap the recommended block for another library script
    const t = D.tickets.find(x => x.id === Number($("#hudBody").dataset.ticket)), s = D.scripts.find(x => x.id === pick.dataset.pick);
    const rec = { scriptId: s.id, title: s.title, mode: s.modes[0], modes: s.modes, reason: "Picked by you" };
    pick.closest("section").querySelector(".rec").outerHTML = scriptBlock(t, rec); return;
  }
  const b = e.target.closest("[data-launch]"); if (!b) return;
  const mode = b.dataset.mode;
  if (mode !== "report" && !b.classList.contains("armed")) { // arm, then confirm
    b.classList.add("armed"); b.textContent = `⚠ Confirm ${mode}`; setTimeout(() => { if (b.isConnected) { b.classList.remove("armed"); b.textContent = `▶ Launch ${mode}`; } }, 5000); return;
  }
  const t = D.tickets.find(x => x.id === Number(b.dataset.ticket));
  const body = { scriptId: b.dataset.launch, mode, ticketId: t?.id, deviceId: t?.deviceId, deviceName: t?.deviceName };
  if (D.demo) return toast(`Demo mode: this would start "${b.dataset.launch}" (${mode}) on ${t?.deviceName ?? "the device"} for ticket #${t?.id}. Connect NinjaOne to run it for real.`);
  b.setAttribute("aria-disabled", "true");
  try {
    const r = await fetch("/api/bridge/launch", { method: "POST", headers: { "content-type": "application/json", "x-ops": "1" }, body: JSON.stringify(body) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error ?? r.status);
    toast(`Launched ${j.title}. Task ${j.id} is in Tasks & approvals.`); fx.jump();
  } catch (err) { toast(`Launch failed: ${err.message}`); b.removeAttribute("aria-disabled"); }
});

let toastT; function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 6000); }

/* ---------------- command palette ---------------- */
const pal = $("#palette"), pin = $("#paletteInput"), plist = $("#paletteList"); let pItems = [], pSel = 0;
function openPalette() { if (!D) return; pin.value = ""; pal.showModal(); filterPalette(); pin.focus(); }
function filterPalette() {
  const q = pin.value.trim().toLowerCase();
  const all = [
    ...D.tickets.map(t => ({ label: `#${t.id} ${t.subject}`, hint: `${t.priority} · ${custName(t.customerId)} · ${t.deviceName ?? ""}`, go: () => openTicket(t.id) })),
    ...D.customers.map(c => ({ label: c.name, hint: "customer", go: () => openCustomer(c.id) })),
    ...(D.apps?.length ? D.apps : DEFAULT_APPS).map(a => ({ label: a.label, hint: "open app ↗", go: () => { const u = safeUrl(a.url); if (u) window.open(u, "_blank", "noopener"); } })),
    ...THEMES.map(t => ({ label: `Theme: ${t}`, hint: "theme", go: () => setTheme(t) })),
    { label: "Light mode", hint: "mode", go: () => setTheme(null, "light") }, { label: "Dark mode", hint: "mode", go: () => setTheme(null, "dark") },
  ];
  pItems = (q ? all.filter(i => `${i.label} ${i.hint}`.toLowerCase().includes(q)) : all).slice(0, 40); pSel = 0; drawPalette();
}
function drawPalette() {
  plist.innerHTML = pItems.map((i, k) => `<li role="option" data-k="${k}" aria-selected="${k === pSel}">${esc(i.label)}<small>${esc(i.hint)}</small></li>`).join("") || `<li>No match</li>`;
  plist.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
}
async function runPalette(k) { const i = pItems[k]; if (!i) return; await closeDialog(pal); requestAnimationFrame(() => i.go()); }
pin.addEventListener("input", filterPalette);
pin.addEventListener("keydown", e => {
  if (e.key === "ArrowDown") { pSel = Math.min(pItems.length - 1, pSel + 1); drawPalette(); e.preventDefault(); }
  else if (e.key === "ArrowUp") { pSel = Math.max(0, pSel - 1); drawPalette(); e.preventDefault(); }
  else if (e.key === "Enter") { e.preventDefault(); runPalette(pSel); }
});
plist.addEventListener("click", e => { const li = e.target.closest("[data-k]"); if (li) runPalette(Number(li.dataset.k)); });
$("#openPalette").addEventListener("click", openPalette);
document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); return; }
  if (e.target.closest("input, textarea, dialog[open]") || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "/") { e.preventDefault(); openPalette(); }
  else if (e.key.toLowerCase() === "t") setTheme(THEMES[(THEMES.indexOf(root.dataset.theme) + 1) % THEMES.length]);
  else if (e.key.toLowerCase() === "l") setTheme(null, root.dataset.mode === "dark" ? "light" : "dark");
});

/* ---------------- load ---------------- */
async function load() {
  let live = null;
  if (location.protocol.startsWith("http") && !("static" in root.dataset)) {
    try { const r = await fetch("/api/bridge", { headers: { accept: "application/json" } }); if (r.ok) live = await r.json(); else if (r.status === 401) location.href = "/"; } catch {}
  }
  D = live && !live.demo ? live : { ...demoBridge(), ...(live ? { apps: live.apps, scripts: live.scripts, connectors: live.connectors } : {}) };
  D.scripts ??= [
    { id: "pc-cleanup", title: "PC cleanup", description: "Clears temp, Windows Update and Delivery Optimization caches; DISM component cleanup.", modes: ["report", "apply"] },
    { id: "health-check", title: "Health check", description: "Disk, SMART, Defender, BitLocker, uptime and recent critical events.", modes: ["report"] },
    { id: "windows-updates", title: "Windows updates", description: "Lists pending updates; install mode needs approval.", modes: ["report", "install"] },
    { id: "entra-readiness", title: "Entra/Intune migration readiness", description: "Join state, TPM, OS, BitLocker and blockers for Entra join + Intune.", modes: ["report"] },
  ];
  for (const c of D.customers) c.tickets ??= D.tickets.filter(t => t.customerId === c.id).length;
  if (live?.warnings?.length) toast(`Some data could not load: ${live.warnings.join(" · ")}`);
  render();
}
setTheme(THEMES.includes(root.dataset.theme) ? root.dataset.theme : "xit", root.dataset.mode, false);
await load();
setInterval(() => { if (!document.hidden && !D?.demo && !document.querySelector("dialog[open]")) load(); }, 60_000);

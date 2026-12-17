// Demo data for the Command Bridge. Used when NinjaOne is not connected or the
// page is opened without the console server. Every name here is made up.
const H = 3600_000;
export function demoBridge(now = Date.now()) {
  const customers = [
    ["Orion Dental", "Gold", 24, 22, 3, "crit"], ["Vega Logistics", "Platinum", 61, 59, 1, "warn"], ["Nebula Law", "Gold", 18, 18, 2, "warn"],
    ["Lyra Accounting", "Silver", 12, 12, 0, "ok"], ["Atlas Builders", "Silver", 33, 31, 0, "ok"], ["Cygnus Clinic", "Platinum", 47, 46, 1, "ok"],
    ["Polaris Realty", "Bronze", 9, 9, 0, "ok"], ["Draco Manufacturing", "Gold", 72, 66, 4, "crit"],
  ].map(([name, tier, devices, online, alerts, health], i) => ({
    id: 100 + i, name, tier, devices, online, alerts, health,
    contact: { name: ["Dr. K. Reyes", "M. Okafor", "S. Patel", "J. Lindqvist", "R. Alvarez", "Dr. A. Chen", "T. Brooks", "L. Novak"][i], phone: `+1 555 01${String(10 + i)}`, email: `it@${name.toLowerCase().split(" ")[0]}.example` },
    links: [{ label: "NinjaOne organization", url: "https://app.ninjarmm.com/" }, { label: "Customer portal", url: "https://example.com/" }],
    docs: [{ label: "Network diagram", url: "https://example.com/docs/network" }, { label: "Onboarding runbook", url: "https://example.com/docs/onboarding" }, { label: "Vendor contacts", url: "https://example.com/docs/vendors" }],
  }));
  const T = (id, subject, cust, dev, priority, ageH, rec, status = "Open") => {
    const sla = { P1: 1, P2: 4, P3: 24, P4: 72 }[priority];
    const created = now - ageH * H;
    return {
      id, subject, status, priority, customerId: 100 + cust, deviceName: dev, deviceId: 5000 + id % 997,
      requester: customers[cust].contact.name, assignee: "J. Buck",
      description: `${subject}. Reported by ${customers[cust].contact.name}. (Demo ticket.)`,
      createdAt: new Date(created).toISOString(), slaDueAt: new Date(created + sla * H).toISOString(), overdue: now > created + sla * H,
      links: { ninjaTicket: "https://app.ninjarmm.com/", ninjaDevice: "https://app.ninjarmm.com/", screenconnect: "https://example.screenconnect.com/Host" },
      recommend: rec,
    };
  };
  const R = {
    clean: { scriptId: "pc-cleanup", title: "PC cleanup", mode: "report", modes: ["report", "apply"], reason: "Performance or disk complaint: check reclaimable space first" },
    upd: { scriptId: "windows-updates", title: "Windows updates", mode: "report", modes: ["report", "install"], reason: "Update or patch problem: list pending updates first" },
    entra: { scriptId: "entra-readiness", title: "Entra/Intune migration readiness", mode: "report", modes: ["report"], reason: "Join/enrolment issue: check Entra/Intune readiness" },
    health: { scriptId: "health-check", title: "Health check", mode: "report", modes: ["report"], reason: "No specific match: start with a health check" },
  };
  const tickets = [
    T(4821, "Outlook slow, disk almost full", 0, "ORION-FRONT01", "P1", 0.4, R.clean),
    T(4822, "Server C: drive critical on DC", 7, "DRACO-DC01", "P1", 1.3, R.clean),
    T(4817, "Updates failing on 3 PCs", 2, "NEBULA-PC07", "P2", 1.5, R.upd),
    T(4819, "Autopilot enrolment stuck at ESP", 5, "CYGNUS-LT14", "P2", 2.2, R.entra),
    T(4815, "Shared drive mapping missing", 1, "VEGA-FS02", "P2", 5.1, R.health),
    T(4812, "Laptop freezing after lunch", 4, "ATLAS-LT03", "P3", 3, R.clean),
    T(4810, "New hire laptop setup", 1, "VEGA-LT22", "P3", 9, R.health, "In progress"),
    T(4809, "KB5031234 cumulative update rollback", 7, "DRACO-WS19", "P3", 14, R.upd),
    T(4806, "Printer spooler keeps stopping", 3, "LYRA-PC02", "P3", 20, R.health),
    T(4803, "Teams camera not detected", 0, "ORION-OP02", "P3", 26, R.health, "Waiting on customer"),
    T(4801, "Join remaining PCs to Entra", 6, "POLARIS-PC01", "P4", 30, R.entra),
    T(4799, "Temp files filling profile disk", 7, "DRACO-RDS01", "P4", 40, R.clean),
    T(4796, "Quarterly health review", 5, "CYGNUS-SRV01", "P4", 50, R.health),
    T(4790, "Windows 11 feature update plan", 2, "NEBULA-PC01", "P4", 80, R.upd),
  ].sort((a, b) => a.slaDueAt.localeCompare(b.slaDueAt));
  const alerts = [
    ["crit", "DRACO-DC01 · disk C: 4% free", 7], ["crit", "ORION-FRONT01 · disk C: 6% free", 0], ["warn", "VEGA-FS02 · backup 26h old", 1],
    ["warn", "NEBULA-PC07 · 3 patches failed", 2], ["warn", "DRACO-WS19 · CPU over 95% for 20 min", 7], ["info", "CYGNUS-LT14 · Intune check-in overdue", 5],
    ["crit", "DRACO-RDS01 · service Spooler stopped", 7], ["info", "xitsolutions.com · SSL renews in 9 days", 0], ["warn", "NEBULA-PC01 · Defender definitions 4 days old", 2],
  ].map(([severity, text, c]) => ({ severity, text, customerId: 100 + c }));
  const total = customers.reduce((n, c) => n + c.devices, 0), online = customers.reduce((n, c) => n + c.online, 0);
  return {
    demo: true, generatedAt: new Date(now).toISOString(), customers, tickets, alerts,
    fleet: { total, online, patched: 81, alerts: { crit: 3, warn: 4, info: 2 }, slaMet: Math.round(100 * tickets.filter(t => !t.overdue).length / tickets.length), openTickets: tickets.length, backupsOk: 96, avgResponseMin: 11 },
    feed: [
      { at: new Date(now - 60_000).toISOString(), text: "PC cleanup (report) · ORION-FRONT01 · done" },
      { at: new Date(now - 4 * 60_000).toISOString(), text: "Approval waiting: install patches NEBULA-PC07" },
      { at: new Date(now - 11 * 60_000).toISOString(), text: "ScreenConnect session ended · VEGA-LT22" },
      { at: new Date(now - 26 * 60_000).toISOString(), text: "Nightly health sweep · 0 critical" },
      { at: new Date(now - 48 * 60_000).toISOString(), text: "DNS mail audit · 2 domains need DMARC" },
    ],
  };
}
export const DEFAULT_APPS = [
  ["NinjaOne", "N1", "https://app.ninjarmm.com/"], ["ScreenConnect", "SC", "https://screenconnect.com/"], ["M365 Admin", "365", "https://admin.microsoft.com/"],
  ["Entra", "EN", "https://entra.microsoft.com/"], ["Intune", "IN", "https://intune.microsoft.com/"], ["Exchange", "EX", "https://admin.exchange.microsoft.com/"],
  ["Cloudflare", "CF", "https://dash.cloudflare.com/"], ["IRONSCALES", "IS", "https://members.ironscales.com/"], ["WordPress", "WP", "https://wordpress.com/sites"],
  ["GitHub", "GH", "https://github.com/"], ["Splashtop", "ST", "https://my.splashtop.com/"], ["Partner Center", "PC", "https://partner.microsoft.com/dashboard"],
].map(([label, icon, url]) => ({ label, icon, url }));
export const DEMO_CONNECTORS = [["ninjaone", "NinjaOne", "N1"], ["screenconnect", "ScreenConnect", "SC"], ["microsoft", "M365", "MS"], ["cloudflare", "Cloudflare", "CF"], ["wordpress", "WordPress", "WP"], ["ironscales", "IRONSCALES", "IS"]]
  .map(([id, name, mark]) => ({ id, name, mark, health: "demo" }));

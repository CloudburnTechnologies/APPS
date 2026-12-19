# Outline and status

Decisions (2026-12-09): migration = **on-prem AD → Entra join + Intune**; ticketing = **NinjaOne**; repo = `cloudburntechnologies/apps`; hosting = **local first** ([HOSTING.md](HOSTING.md)); approval needed for anything that affects users directly, plus accounts, services, costs, destructive actions, and server reboots in business hours.

| Phase | Scope | Status |
|---|---|---|
| 1 Foundation | Fastify app, Microsoft sign-in (admin-only), encrypted vault + audit, task engine, code-enforced approval gates, hash-chained .txt logs, PDF reports, Claude agent loop (Opus 5.5, server-side refusal fallback) | **built, unit-tested** (9 tests); not yet run against live APIs |
| 2 Connectors | NinjaOne (devices, alerts, activities, scripts, reboot, patches, ticket internal note), ScreenConnect (RESTful API Manager), Graph read, Splashtop console link | **built**; endpoints marked VERIFY need a check on your tenant |
| 3 Dashboard | 16:9 globe + tabs (Utilities, Tasks & approvals, Connectors, Credentials, Reports, Documentation, Script library) | **built** |
| 4 Ticket notes | Internal note posted at end of every task with a ticket # | **built** (VERIFY multipart fields) |
| 5 Documentation | OneNote → Markdown importer (`npm run onenote:import`) | **built**; needs your sign-in to run |
| 6 Migration research | Runbook v4 + Karpathy loop log | **done (desk review)**; next loop uses pilot measurements |
| 7 Connectors II | IRONSCALES (incidents, details, gated classify), Cloudflare (zones, DNS, SPF/DKIM/DMARC/MX audit, gated DNS changes), GitHub (repos, failed runs, Dependabot), WordPress (sites, plugins, gated plugin on/off) | **built, unit-tested**; IRONSCALES token call + open/classify paths marked VERIFY |
| 8 Intune/Entra actions | sync, reboot, wipe, revoke sessions, block sign-in via Graph (opt-in `OPS_GRAPH_WRITE=1`) | **built**; gated |
| 9 Cost meter | per-task Claude cost, monthly budget + per-task cap enforced as cost approvals, spend chip + sparkline | **built, unit-tested** |
| 10 Scheduler | recurring agent tasks with presets (nightly health sweep, phishing review, DNS audit, patch report…) | **built, unit-tested** |
| 11 Launch | `Start-XITConsole.cmd` + `Start-XITConsole.ps1` one-click launcher (checks Node, waits for the server before opening the browser, logs to data/launcher.log; runs `Register-XITConsoleApp.ps1` to create the Entra app automatically), `Install-Autostart.ps1`, Dockerfile for Azure | **built** |
| Waiting on you | Entra app registration + sign-in (unlocks Microsoft, OneNote import), connector credentials, live verification of VERIFY endpoints, Azure subscription (Key Vault + Container Apps: cost-gated), Google Drive connection for a mirror | blocked on sign-in/connection |

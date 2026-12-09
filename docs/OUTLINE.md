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
| 7 Next | IRONSCALES / Cloudflare / GitHub / WordPress connectors; Claude usage-cost meter; scheduled tasks (nightly health sweep); Graph write actions with gates; Azure Key Vault + Container Apps; Google Drive mirror | planned |

# APPS

## XIT Console App (`xit-console/`)
A local web app where a Claude agent runs MSP operations through **NinjaOne**, **ScreenConnect** and **Microsoft 365 / Intune**. You get approval gates, a `.txt` log for every task, PDF reports on demand, and internal notes on NinjaOne tickets.

- **Dashboard:** a 16:9 connection globe (98% transparent glass shell, Claude at the core, one logo node per service, accounts orbiting their service, activity pulses, 14-day replay), plus Utilities, Tasks & approvals, Connectors, Credentials, Reports, Documentation and Script library tabs.
- **Approval gates** (enforced in code in `src/policy.ts`): new accounts, new services, licenses or anything with a cost, anything users feel (reboots, patch installs, config changes), destructive actions, server reboots in business hours, and any free-form command.
- **No Claude API key needed:** the Utilities buttons run built-in playbooks at no cost. A Claude key (pay per use) is optional and adds free-form asks.
- **Credential manager:** Microsoft sign-in (OAuth + PKCE) restricted to the admin account. Connector secrets are AES-256-GCM encrypted on disk, never sent to the browser or the model, and every access is audited.

Start with [docs/SETUP.md](docs/SETUP.md). Hosting decision: [docs/HOSTING.md](docs/HOSTING.md). Plan and status: [docs/OUTLINE.md](docs/OUTLINE.md).

## TruckBroker.io (`truckbroker/`)
Launchpad web app: Google/Apple sign-in, one-tap tiles for Direct Freight and Trulos, How-to-link guides that forward load alerts to a per-user inbox, and Add Any Platform. See [truckbroker/README.md](truckbroker/README.md) and the [20-phase workflow](truckbroker/docs/WORKFLOW.md).

## Documentation (`documentation/`)
OneNote import target, plus the [AD → Entra/Intune migration runbook](documentation/research/migration/RUNBOOK.md) and its [Karpathy-loop log](documentation/research/migration/loop-log.md).

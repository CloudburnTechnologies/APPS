# XIT Command Bridge: plan

A full-screen "spaceship bridge" view inside the XIT Console App (`xit-console/web/bridge.html`). It reuses the console's connectors, approval gates, task logs and script library, so nothing launched from the bridge skips a gate.

## Layout (16:9, scales to 4K)
- **Top bar:** title, stardate clock, a status light per connector (NinjaOne, ScreenConnect, M365, Cloudflare, WordPress, IRONSCALES), search / command palette (`Ctrl+K`).
- **Left: Fleet vitals.** Ring gauges with hover breakdowns: devices online, patch compliance, alerts by severity, SLA met. Short stats under them (tickets today, average first response, backups OK).
- **Center: Customer star map.** Each customer is a planet. Size = device count, color = health. Click a planet to open that customer's HUD. Under the map: **open tickets**, sorted by SLA, each with a recommended-script chip.
- **Right: Quick launch** (apps, portals, docs, links), then the live feed of tasks and approvals.
- **Bottom: alert ticker.**

## Ticket HUD (popup)
Ticket, customer, contact, device. Buttons: **ScreenConnect join**, **NinjaOne device**, **NinjaOne ticket**, the customer's docs and links. **Recommended script** with the reason it was picked, then Launch (report) / Launch (apply). Launching creates a normal console task linked to the ticket, so approval gates, the `.txt` log and the internal ticket note all still apply.

## Data
| What | Source | Note |
|---|---|---|
| Tickets | NinjaOne ticketing board run | endpoint VERIFY on your tenant |
| Customers, devices, alerts | NinjaOne organizations / devices-detailed / alerts | |
| Remote links | ScreenConnect session lookup by machine name; NinjaOne device URL | URL formats VERIFY |
| Apps, links, docs per customer | `data/bridge.json` (you edit it) | example file in repo |
| Script recommendation | keyword rules in `bridge.json` → script library id | |
| No connectors set up | clearly labelled DEMO data | |

## Loops
- **Ralph loop** (every build step): typecheck → tests → headless browser check (no console errors, every panel renders, popup opens, ring hover works) → 4K screenshot reviewed. Repeat until all pass.
- **Karpathy loop** (before starting and at each milestone): one change per iteration, scored against a fixed metric. Keep the change only if the score improves; stop after 3 iterations with no gain. Log: `docs/bridge-loop-log.md`.

Metric (lower is better): clicks from ticket to remote session ×3 · console errors ×5 · demo data not labelled ×3 · actions that skip a gate ×5 · visual checklist misses (0–10) ×1 · frame time over 16 ms at 4K ×2.

## Status (2026-12-17)
Built: `xit-console/web/bridge.html` (+ `bridge.css`, `bridge.js`, `bridge-demo.js`), `src/bridge.ts`, routes `GET /api/bridge` and `POST /api/bridge/launch`, `bridge.example.json`, 7 new tests. Themes: Starship, Obsidian, Neon, Mission, Nebula, Flat B&W, each with light and dark mode (top-right toggles; `T` cycles themes, `L` flips light/dark; the choice is saved in the browser). Loop results: `docs/bridge-loop-log.md`.

Still to verify on your tenant (marked VERIFY in code): NinjaOne ticket-board endpoint and field names, NinjaOne and ScreenConnect deep-link formats. Patch compliance ring shows "—" until the NinjaOne patch report is wired.

## Milestones
1. Style picked (style board: `docs/bridge-style-options.html`), then Karpathy loop on the layout
2. Backend `/api/bridge` + `bridge.json` + tests
3. Bridge page: rings, star map, tickets, quick launch, ticker, then a loop
4. Ticket and customer HUDs with remote links and script launch, then a loop
5. Polish: starfield/warp background, command palette, reduced motion, 4K pass, then a final loop

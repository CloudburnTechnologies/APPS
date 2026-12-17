# TruckBroker.io Brokerage Operating System

Everything needed to run the brokerage side of TruckBroker.io with a Claude-powered team.

| Folder | What's in it |
|---|---|
| `team/` | System prompts for the AI leadership team: shared rules, Stanley Cooper (COO), Cal Worthington (Sales), and Operations, Carrier Compliance, Pricing, Support, Marketing, Finance and HR leads |
| `kpi/` | `KPI-ENGINE.md` (every metric with floor / target / stretch and the action when red), `build_kpi_workbook.py`, and the generated `TruckBroker-KPI-Engine.xlsx` |
| `scans/` | Market and risk scan cadence, ready to become scheduled tasks |
| `launch/` | Step-by-step licensing and signup checklist (FMCSA authority via Motus, BOC-3, $75K bond, insurance, load boards) |
| `loop-log.md` | PDCA scorecard rounds for this work |

The GHL app, funnels and training courses are built in the "Build TruckBroker SaaS in GHL" work
stream; this folder supplies the content those courses and automations use.

Rebuild the workbook: `python3 kpi/build_kpi_workbook.py kpi/TruckBroker-KPI-Engine.xlsx`

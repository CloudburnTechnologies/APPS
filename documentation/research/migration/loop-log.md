# Karpathy loop log: migration runbook

Method (Karpathy's "autoresearch" pattern): keep one artifact (the runbook), make **one change per iteration**, re-score it against a fixed metric, **keep** the change only if the score improves, otherwise **discard**. Stop after 3 iterations without improvement.

**Metric** (lower is better, scored by hand against the runbook text; this is a desk review, not a measurement on a live tenant):

| Term | Weight | Meaning |
|---|---|---|
| D | ×3 | expected user downtime per device (hours) |
| M | ×1 | manual technician steps per device |
| U | ×2 | claims that rest on unverified/secondary sources and are not flagged |
| R | ×2 | irreversible steps without an explicit rollback point |
| A | ×1 | steps XIT Console App can't automate or gate |

**Sources used:** Microsoft Q&A and Tech Community threads on hybrid→Entra join (no in-place conversion; reset + Autopilot; keep sync during coexistence); Microsoft message center MC1237727 and Learn "harden update" / version-history pages on Entra Connect Sync retirement; Directions on Microsoft (Cloud Sync direction); NinjaOne API community modules (script run / ticket comment endpoints).

| # | Change tried | D | M | U | R | A | Score | Decision |
|---|---|---|---|---|---|---|---|---|
| v0 | Baseline: "upgrade sync, enroll devices into Intune, convert hybrid devices to Entra join, retire DCs" | 1.5 | 14 | 3 | 3 | 9 | 4.5+14+6+6+9 = **39.5** | baseline |
| v1 | Replace "convert hybrid → Entra join" with **reset + Autopilot** per Microsoft guidance; add OneDrive KFM before wipe | 1.0 | 11 | 2 | 2 | 8 | 3+11+4+4+8 = **30** | **keep** |
| v2 | Add **Phase 0 automated readiness** via Ninja script + PDF roll-up | 1.0 | 8 | 2 | 2 | 5 | 3+8+4+4+5 = **24** | **keep** |
| v3 | Mark Entra Connect version/deadline as **VERIFY** (sources conflict) and name Cloud Sync as Microsoft's direction | 1.0 | 8 | 0 | 2 | 5 | 3+8+0+4+5 = **20** | **keep** |
| v4 | Add **explicit rollback points** (disable-not-delete AD object 30 days; nothing changes before wipe) + gate wipe/reboot/GPO changes in the console | 1.0 | 8 | 0 | 0 | 3 | 3+8+0+0+3 = **14** | **keep** |
| v5 | Try **third-party in-place profile migration** to cut downtime | 0.5 | 7 | 2 | 1 | 4 | 1.5+7+4+2+4 = **18.5** | discard (not Microsoft-supported, adds risk) |
| v6 | Try **co-existence without WHfB cloud Kerberos trust** (simpler) | 3.0 | 7 | 0 | 0 | 3 | 9+7+0+0+3 = **19** | discard (users lose on-prem share/app SSO until data moves) |
| v7 | Try **both Ninja and Intune patching** "for redundancy" | 1.0 | 8 | 0 | 1 | 3 | 3+8+0+2+3 = **16** | discard (reboot conflicts); single patch owner kept |

Stopped after v5–v7: three consecutive iterations with no improvement. **Final: v4 (score 14, from 39.5).**

Next loop (once a pilot client exists): replace the desk scores with measured values from the console's task logs (actual downtime per device, number of approval prompts, failures), then iterate again.

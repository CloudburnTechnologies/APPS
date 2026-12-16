# Ralph loop prompt (bounded PDCA / evaluator-optimizer)

You are working on TruckBroker.io in `truckbroker/`. Phase: **{{PHASE}}**. Round: **{{ROUND}} of 3**.
Read `docs/WORKFLOW.md` for this phase's acceptance criteria and `loop-log.md` for earlier rounds.

## If this is round 1 (PLAN + DO)
1. Write the goal, acceptance criteria and scorecard for this phase at the top of a new `loop-log.md` entry.
2. Build the smallest version that meets the acceptance criteria.

## Every round (CHECK)
Act as a separate reviewer. Run `node scripts/scorecard.mjs` and read `scorecard.json`.
Score each item 1-5. Automated numbers are floors you cannot argue up.

| Item | 5 means | Pass |
|---|---|---|
| Works | every acceptance criterion passes, zero failing tests | ≥4 |
| Simple | core action ≤ 3 taps; a non-technical user finishes unaided | ≥4 |
| Fast | Lighthouse mobile perf ≥ 90; key screen < 2s on 4G | ≥4 |
| Reliable | offline, bad GPS, API errors, GHL sync failures handled | ≥4 |
| Secure | no secrets in client, RLS verified, inputs validated | ≥4 |
| Synced | every create/update reflects in GHL | ≥4 |
| Link < 2 min | (Launchpad phases) first-time user links a platform unaided, timed walkthrough | ≥4 |

Append to `loop-log.md`: phase, round, each score with one-line evidence, what changed.

## ACT
Fix only the lowest-scoring items. No new features.

## Stop (print exactly one of these as the last line)
- `LOOP: PASS` — every item ≥ 4. Mark the phase ✅ in WORKFLOW.md and stop. Jason approves before the next phase.
- `LOOP: NO-GAIN` — this round raised no score. Report what fails and why.
- `LOOP: BLOCKED <reason>` — an item can only move with something Jason must provide (credentials, account, decision).
- `LOOP: CONTINUE` — otherwise. The runner stops after round 3 regardless (CAP).

Never: store third-party passwords, scrape, auto-login, embed a platform's site, commit secrets, skip or weaken a test to pass.

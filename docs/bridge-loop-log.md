# Karpathy loop log: Command Bridge

Same method as the migration runbook log: one change per iteration, re-score against a fixed metric, keep only if the score improves, stop after 3 iterations with no gain.

**Metric** (lower is better):

| Term | Weight | Meaning | How measured |
|---|---|---|---|
| C | ×3 | clicks from the ticket list to a ScreenConnect session | counted |
| E | ×5 | console/page errors across all 12 theme × mode combinations | Ralph check (Playwright) |
| F | ×3 | demo data not labelled as demo | inspection |
| G | ×5 | launch paths that skip the console's approval gates | code review + tests |
| V | ×1 | misses on a 10-point visual checklist (risk-first order, no dead space, orbits visible, ring hover, readable light modes, B&W severity distinguishable, live SLA, ticker readable, 4K crisp, HUD fits) | screenshots |
| P | ×2 | themes over 16.7 ms median frame time at 1920×1080 | headless Chromium, software rendering (no GPU), so the number is pessimistic |

## Loop 0: plan (before building)
| # | Change tried | Decision |
|---|---|---|
| p0 | Separate static page with hard-coded links | baseline |
| p1 | Build inside the Ops Console so launches reuse approval gates, task logs and ticket notes (G 1 → 0) | **keep** |
| p2 | One `/api/bridge` call that degrades to labelled demo data when NinjaOne isn't connected (F stays 0, E down: no half-empty panels) | **keep** |
| p3 | Launch runs scripts directly from the browser | discard (would skip gates; G +1) |

## Loop 1: milestone "deck + HUD built"
Baseline v0: C 2, E 0, F 0, G 0, V 3 (P4 ticket listed first, dead space in side columns, orbits barely visible), P 6 (all themes slow: backdrop blur over animated layers). Score = 6 + 0 + 0 + 0 + 3 + 12 = **21**.

| # | Change tried | C | V | P | Score | Decision |
|---|---|---|---|---|---|---|
| v1 | Sort tickets by risk: overdue first, then priority, then time left | 2 | 2 | 6 | 20 | **keep** |
| v2 | Fill side columns: "Load by customer" bars (left), "Script bay" (right) | 2 | 1 | 6 | 19 | **keep** |
| v3 | Orbits tinted with the accent so they read in every theme | 2 | 0 | 6 | 18 | **keep** |
| v4 | ⚡ ScreenConnect button on every ticket row (one click instead of two) | 1 | 0 | 6 | 15 | **keep** |
| v5 | Backdrop blur only on Nebula cards; Starship/Neon panels made more opaque instead; star loop only runs on Starship | 1 | 0 | 1 | 5 | **keep** (5 of 6 themes at 16.7 ms) |
| v6 | Nebula: promote animated layers (`will-change`) | 1 | 0 | 1 | 5 | discard (no gain) |
| v7 | Nebula: solid top/ticker bars, glass only on cards | 1 | 0 | 1 | 5 | kept for the small frame gain (83 → 67 ms) but not a score change |
| v8 | Nebula: stop the ticker animation | — | — | — | — | discard (ticker is a feature) |

Stopped after v6–v8: three iterations with no score gain. **Final: 5 (from 21).** Remaining point: Nebula's glass costs frame time under software rendering; on a real GPU it should be fine. Check it on your 4K screen.

## Ralph check (every build step)
`ralph.cjs` (Playwright): 4 rings, 8 planets, 14 tickets, apps rendered, demo badge shown, ring and planet tooltips, all 12 theme × mode toggles with state and persistence, ticket HUD with ScreenConnect link, apply needs a second click, demo launch toast, script swap, customer HUD, Esc closes, Ctrl+K palette search and Enter, P1 filter, no horizontal overflow at 1920 and 1366. Final run: 0 errors, 0 failures.

## Loop 2: XIT brand overhaul (2026-12-21)

Metric (lower is better): C×3 clicks to the 6 common jobs over the 2-click budget, E×5 console/page errors,
L×4 logo missing or off-brand in any theme/mode, H×2 header rows over one at 1920, P×2 frames over 17 ms at 1920.
Start: C=2 (NinjaOne device was 2 clicks, back from customer to ticket closed the HUD), L=12, H=1 → score 56.

| v | change | kept? | score |
|---|---|---|---|
| v1 | Inline XIT logo sprite (mark + wordmark) colored by theme tokens; XIT theme (navy/steel/red) as default | kept | 8 |
| v2 | XIT mark is the sun of the star map; faint mark watermark in XIT theme | kept | 8 |
| v3 | N1 (NinjaOne device) one-click button on every ticket row | kept | 5 |
| v4 | HUD back stack: customer ⟶ ticket without closing | kept | 2 |
| v5 | Demo badge rides on the title, connector lights never wrap | kept | 0 |
| v6 | Ticker `will-change` / `contain` to cut 4K frame time | discarded: no gain (headless software compositor cost, not paint) | 0 |

Click map (from the bridge, ≤2 clicks; 3 only to confirm a change):
ticket HUD 1 · ScreenConnect join 1 · NinjaOne device 1 · customer HUD 1 · app 1 · theme 1 · ticket links 2 ·
customer links/docs 2 · launch report script 2 · launch apply/install script 3 (arm, then confirm).

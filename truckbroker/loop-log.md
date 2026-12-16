# Loop log

Bounded PDCA per phase. Scorecard: Works, Simple, Fast, Reliable, Secure, Synced (+ Link < 2 min on Launchpad phases). Pass = every item ≥ 4. Max 3 CHECK/ACT rounds.

## Phases 8–11 (spec 4B A2–A5: sign-in screen, Launchpad tiles, How-to-link guides, Add Any Platform) · 2026-12-16

**Plan.** Goal: a signed-in user sees Direct Freight and Trulos tiles (Tier 3 launcher + Tier 2 inbox), opens either in one tap, and links one in ≤ 3 taps via a How-to-link sheet; can add any platform by name + URL. Login is TruckBroker.io-only and says so. No third-party passwords, scraping, auto-login or embedding.

### Round 1 (DO + CHECK)
| Item | Score | Evidence |
|---|---|---|
| Works | 4 | 14/14 tests, typecheck + lint clean, mobile walkthrough passes. Google/Apple/magic link not yet run against a real Supabase project. |
| Simple | 5 | Open a platform = 1 tap. Link = How to link → Copy → I set up forwarding (3 taps). |
| Fast | 5 | Lighthouse mobile (simulated 4G): performance 100, accessibility 100, LCP 1.1 s. Supabase SDK lazy-loaded only when configured. |
| Reliable | 3 | Offline banner, storage fallback, GHL retry with backoff. Gaps: empty toast pill visible, Send-link button overflowed on 390px. GPS n/a this phase. |
| Secure | 3 | No secrets in bundle (scorecard grep), inputs validated, no innerHTML (lint rule). RLS written but not verified against a live DB. |
| Synced | 3 | GHL upsert + tag + profile link unit-tested with a fake GHL; not run against a real location. |
| Link < 2 min | 4 | Scripted walkthrough finishes in < 1 s with 3 taps; human timed run pending. |

### Round 1 (ACT)
Fixed the lowest UI items only: hid the empty toast, stopped the Send-link overflow, laid Trulos secondary launchers in two columns, removed a guide claim the app didn't do ("we remember app vs website"), made storage failures fall back to memory.

### Round 2 (CHECK)
| Item | Score | Evidence |
|---|---|---|
| Works | 4 | unchanged |
| Simple | 5 | unchanged |
| Fast | 5 | unchanged |
| Reliable | 4 | Overflow false, 0 targets < 44px, 0 console errors, offline banner shown, reload keeps links. |
| Secure | 3 | Blocked: RLS check needs a Supabase project. |
| Synced | 3 | Blocked: needs GHL token + location id on the Pages project. |
| Link < 2 min | 4 | unchanged |

**Result: `LOOP: BLOCKED` — Secure and Synced can only move with a Supabase project and GHL credentials.** Not looping further. Everything that doesn't need credentials passes.

## Visual redesign (Jason: "make this look much better") · 2026-12-16
Interstate guide-sign look: sign-green tiles with EXIT tabs, route-shield step numbers, work-zone orange Add tile, Overpass type (self-hosted, no font CDN).
| Item | Score | Evidence |
|---|---|---|
| Works | 4 | 14/14 tests, typecheck + lint clean, mobile walkthrough passes |
| Simple | 5 | unchanged: open = 1 tap, link = 3 taps |
| Fast | 5 | Lighthouse mobile performance 100, accessibility 100, LCP 1.4 s (fonts added ~40 KB) |
| Reliable | 4 | no overflow, 0 targets < 44px, 0 console errors, reduced motion stops all animation |
Secure / Synced unchanged (blocked on credentials). One round; no further looping.

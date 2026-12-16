# TruckBroker.io build workflow

Every phase runs **Plan → Do → Check → Act** against the scorecard in [`loop/PROMPT.md`](../loop/PROMPT.md).
Phases marked **Loop: yes** get the short Ralph loop (`loop/ralph.sh`, max 3 CHECK/ACT rounds).
Phases marked **Loop: gate only** are one-shot setup work: build once, run the checks once, fix, done. Looping them adds cost without gains.
Every phase ends with a preview link and waits for Jason's approval before the next one starts.

Status key: ✅ done · 🟡 built, waiting on credentials or live check · ⬜ not started

## Foundation
| # | Phase | Acceptance criteria | Loop | Status |
|---|---|---|---|---|
| 1 | Repo, CI, lint, test | `npm run check` (typecheck + eslint + node tests) passes in CI on every push touching `truckbroker/` | gate only | ✅ |
| 2 | Cloud hosting + live preview | Cloudflare Pages project `truckbroker`; every branch gets a preview URL; secrets only in Pages/GitHub settings | gate only | 🟡 needs Cloudflare API token (see HOSTING below) |
| 3 | Supabase schema + RLS | `profiles`, `user_platforms` with RLS; user A cannot read/write user B's rows (tested with two real sessions) | gate only | 🟡 migration written, needs a Supabase project |
| 4 | GHL sync service + retries | GHL Marketplace app OAuth: `/api/ghl/install` → `/api/ghl/callback` stores encrypted per-location tokens, refresh rotates the single-use refresh token; `/api/ghl-contact` upserts + tags `app-user`; 5xx/429/network → retry with backoff | gate only | 🟡 unit-tested (21 tests), needs the App Builder client id/secret |

## Accounts
| # | Phase | Acceptance criteria | Loop | Status |
|---|---|---|---|---|
| 5 | Google + Apple sign-in, magic link | All three work on iPhone Safari + Android Chrome; onboarding says the login is TruckBroker.io-only | yes | 🟡 UI done, providers need setup |
| 6 | Onboarding + GHL contact on first sign-in | First sign-in creates exactly one GHL contact tagged `app-user`; failure never blocks the user | yes | 🟡 code done, live check pending |
| 7 | Profile + settings (carrier/broker, MC/DOT) | MC/DOT validated (digits, length); saved with RLS; synced to GHL custom fields | yes | ⬜ |

## Launchpad
| # | Phase | Acceptance criteria | Loop | Status |
|---|---|---|---|---|
| 8 | Tile grid, health dots, tier badges | Grid works 360px→desktop, no overflow, 44px targets, dot grey/amber/green with text label | yes | ✅ |
| 9 | Direct Freight tile | Launcher opens directfreight.com in a new tab (app if installed); 5-step guide; no passwords stored | yes | ✅ |
| 10 | Trulos tiles | Load Board, Dispatch, Parking map launchers; parking opens their page only (no copying/embedding) | yes | ✅ (parking URL unverified) |
| 11 | Add Any Platform + admin promotion | Name + URL → launcher + inbox tile; unsafe URLs rejected; duplicates blocked; admin can promote | yes | ✅ user side; admin UI waits on phase 7 roles |

## Load feed
| # | Phase | Acceptance criteria | Loop | Status |
|---|---|---|---|---|
| 12 | Unique inbox + email intake | `<token>@inbox.truckbroker.io` receives mail (Cloudflare Email Routing → Worker); Gmail forwarding code shown on the tile; first load turns dot green | gate only | ⬜ |
| 13 | AI parsing (alerts, rate cons, invoices) | ≥95% field accuracy on a 50-email labelled set; low-confidence items flagged, never guessed | yes | ⬜ |
| 14 | Unified Load Feed (filters, search) | Filter by lane, equipment, rate, source; first paint < 2s on 4G | yes | ⬜ |
| 15 | Load detail + actions | Call (tel:), save, sync to GHL as opportunity; every action reflected in GHL | yes | ⬜ |

## Field-ready
| # | Phase | Acceptance criteria | Loop | Status |
|---|---|---|---|---|
| 16 | Offline + bad GPS | Cached feed offline; queued actions replay; GPS denied/inaccurate falls back to typed city | yes | ⬜ (Launchpad offline banner done) |
| 17 | PWA polish + Lighthouse 90+ | Installable, manifest, service worker; Lighthouse mobile ≥ 90 on every key screen | yes | ⬜ |
| 18 | Security pass | No secrets in client bundle (grep in CI), RLS audit with two users, all inputs validated server-side | yes | ⬜ |

## Launch
| # | Phase | Acceptance criteria | Loop | Status |
|---|---|---|---|---|
| 19 | Partner + logo permission emails, Tier 1 adapters | Emails sent and logged in `docs/partnerships.md`; adapters only where API access is granted | gate only | ⬜ |
| 20 | End-to-end loop, freeze, HANDOFF.md | One full-app loop (3-round cap), then freeze and write `HANDOFF.md` | yes (once) | ⬜ |

## Hosting (phase 2) setup, once
1. Cloudflare dashboard → My Profile → API Tokens → create a token with **Account › Cloudflare Pages › Edit**.
2. GitHub repo → Settings → Secrets and variables → Actions: add `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and (when phase 3 starts) `SUPABASE_URL`, `SUPABASE_ANON_KEY`.
3. Push to any branch touching `truckbroker/` → `.github/workflows/truckbroker.yml` checks, builds and deploys. The job summary shows the preview URL.
4. Server secrets go in Cloudflare → Pages → truckbroker → Settings → Variables (encrypted). Never in the repo (it is public):
   `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GHL_CLIENT_ID`, `GHL_CLIENT_SECRET`, `GHL_REDIRECT_URI`, `GHL_SCOPES` (optional), `TOKEN_ENC_KEY` (`openssl rand -base64 32`), `GHL_LOCATION_ID` (the TruckBroker.io sub-account). `GHL_TOKEN` is an optional Private Integration fallback.

## GHL Marketplace app (App Builder) settings
- **Redirect URL:** `https://<your-domain>/api/ghl/callback` (exactly the value of `GHL_REDIRECT_URI`).
- **Distribution:** sub-account (Location) installs. Agency-level bulk installs are not handled yet; the callback asks to install on a sub-account.
- **Scopes (default `GHL_SCOPES`):** `contacts.readonly contacts.write locations/tags.readonly locations/tags.write opportunities.readonly opportunities.write`. Pick the same ones in App Builder.
- **Install:** open `https://<your-domain>/api/ghl/install`, choose the TruckBroker.io sub-account, approve. You land back on the app with `?ghl=connected`.
- **Tokens:** encrypted (AES-256-GCM) before storage in `ghl_installations`; that table has RLS on and no policies, so only the server can read it.
- **Not built yet:** the app's INSTALL/UNINSTALL webhook (needs GHL's signature public key) and a custom menu link to the app (phase 6/7 with the SaaS build).

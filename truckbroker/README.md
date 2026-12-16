# TruckBroker.io

Launchpad for truckers and brokers: sign in with Google or Apple, open every load board in one tap, and forward their alerts into one feed.

- **Plan and phase status:** [docs/WORKFLOW.md](docs/WORKFLOW.md)
- **Loop prompt + runner:** [loop/PROMPT.md](loop/PROMPT.md), `loop/ralph.sh "<phase>"` (max 3 rounds)
- **Loop results:** [loop-log.md](loop-log.md)
- **Sources checked:** [docs/sources.md](docs/sources.md) · **Partner/logo status:** [docs/partnerships.md](docs/partnerships.md)

## Run it
```bash
npm install
npm run dev            # demo mode at http://localhost:5173 (no keys needed)
npm run check          # typecheck + lint + tests
node scripts/scorecard.mjs   # automated scorecard (adds mobile walkthrough; Lighthouse if installed)
```
With `SUPABASE_URL` and `SUPABASE_ANON_KEY` set at build time, real Google/Apple/magic-link sign-in turns on.

## Layout
- `src/platforms.ts` platform registry (Direct Freight, Trulos), Add Any Platform, admin promotion
- `src/guides.ts` How-to-link guides (3–5 steps, Gmail filter + verification, troubleshooting)
- `src/inbox.ts` per-user random forwarding address
- `src/auth.ts` Supabase Auth (Google, Apple, magic link) with a no-keys demo mode
- `src/server/ghl.ts` + `functions/api/ghl-contact.ts` first-sign-in GHL contact (server-side secrets only)
- `supabase/migrations/` profiles + user_platforms with RLS

## Rules
Never store third-party passwords, scrape, auto-login, or embed a platform's site. Logos only from official brand kits, stored in `public/logos/`, after written permission.

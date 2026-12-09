# Hosting decision: local first, then Cloudflare Tunnel, Azure later

**Decision:** run the Ops Console **locally** on one always-on Windows machine (or a small VM) at CloudBurn until it's proven. That's what you suggested, and it's also the lowest-risk option.

## Why not Cloudflare Workers (free) for the app itself
| Workers Free limit | Our need | Result |
|---|---|---|
| 10 ms CPU per invocation | PDF generation, log hashing, agent loop orchestration | too tight |
| 100,000 requests/day | fine for one admin | OK |
| 50 subrequests per request | one agent task makes dozens of API calls (Claude, Ninja, Graph) | exceeds |
| Stateless, no local disk | .txt logs, encrypted vault, PDFs on disk | needs R2/D1/KV redesign |

Workers Paid ($5/mo base + usage) lifts most limits, but the app would need re-architecting (Durable Objects/Queues for long tasks, R2 for logs). Not worth it before the product is proven.

## Recommended path
1. **Now: local.** `OPS_HOST=127.0.0.1`, open it on the same machine. Zero hosting cost; secrets never leave the box.
2. **Remote access when needed: Cloudflare Tunnel + Cloudflare Access.** `cloudflared` makes an outbound-only tunnel, so there are no open firewall ports, and Access puts your Microsoft sign-in in front of it. Both have free tiers for a small team (**VERIFY** the current Zero Trust free seat count on cloudflare.com before relying on it). Free usage is very unlikely to be exceeded by one admin console.
3. **Production later: Azure.** Container Apps (or App Service) + **Azure Key Vault** in place of the local vault + Entra sign-in. Fits the Microsoft stack; low monthly cost at this scale. The vault module (`src/vault.ts`) is written so Key Vault can replace it behind the same interface. A `Dockerfile` is ready in `ops-console/`; the deploy itself waits for your go-ahead because it adds Azure cost.

## Costs that are NOT hosting (these go through your approval)
- **Claude API usage** is billed per token by Anthropic. Each agent task is a few cents to tens of cents depending on how much it reads. The console shows the cost of each task, and the Automation & cost tab enforces a monthly budget and a per-task cap as approval prompts.
- Any Microsoft licenses (Entra ID P1 / Intune / Business Premium) needed for the migration are approval-gated (`cost`).

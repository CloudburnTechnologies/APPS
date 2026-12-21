# XIT Command Bridge on Cloudflare (demo data, staff only)

This publishes the **demo** Command Bridge as a static Cloudflare Worker. It calls no API and holds no
customer data: tickets, customers and alerts are the made-up demo set. Real data stays in the console on
your PC.

## Deploy

```bash
cd xit-console/deploy/cloudflare
node build.mjs
CLOUDFLARE_ACCOUNT_ID=<your account id> npx wrangler deploy
```

The token wrangler uses needs **Account › Workers Scripts › Edit** and **Account › Account Settings › Read**.
It must be an *API token* (sent as `Authorization: Bearer`), not the Global API Key.

## Lock it to XIT staff (Cloudflare Access)

1. Zero Trust › Access › Applications › Add › Self-hosted.
2. Domain: `xit-command-bridge.<your-subdomain>.workers.dev` (or a custom domain on the Worker).
3. Policy: Allow, Include › Emails ending in `@xitsolutions.com` (sign in with Microsoft Entra or one-time PIN).

Or, in the Worker's Settings › Domains & Routes, turn on **Cloudflare Access** for the workers.dev route.

`_headers` adds CSP, no-framing, no-referrer and `noindex` to every response.

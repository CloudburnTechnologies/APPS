# Setup: CloudBurn Ops Console (local)

Time: about 30–45 minutes. Run on the always-on Windows machine that will host the console.

## 1. Install and configure
**Quickest:** install Node.js 22 LTS, then double-click `ops-console\Start-OpsConsole.cmd`. The first run creates `.env` with a new vault key and opens it in Notepad for the Entra IDs (step 2). Run it again to start the app; it opens http://localhost:8787. To start it automatically at logon, run `Install-Autostart.ps1` once.

Manual alternative, run from the repo's `ops-console` folder:

```bash
npm install
```

```bash
copy .env.example .env
```

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Paste the output into `.env` as `OPS_VAULT_KEY=...`, and save a copy in your password manager.

## 2. Microsoft sign-in (Entra app registration)
In the Entra admin center go to App registrations › New registration:
- Name: `CloudBurn Ops Console`. Accounts in this organizational directory only.
- Platform: **Mobile and desktop applications**, redirect URI `http://localhost:8787/auth/callback`.
- Authentication: **Allow public client flows = Yes** (PKCE, no client secret is stored anywhere).
- API permissions (Microsoft Graph, **delegated**): `User.Read`, `offline_access`, `User.Read.All`, `Directory.Read.All`, `Organization.Read.All`, `DeviceManagementManagedDevices.Read.All`, `DeviceManagementConfiguration.Read.All`, `Notes.Read.All`, then **Grant admin consent**.
- Enterprise applications › this app › Properties: **Assignment required = Yes**, and assign only `jbuck@xitsolutions.com`.
- Copy the Tenant ID and Client ID into `.env`.

Only the account in `OPS_ADMIN_UPN` can sign in, and MFA and Conditional Access apply as normal.

**Optional Intune/Entra actions** (sync, reboot, wipe, revoke sessions, block sign-in; all approval-gated except sync): add the delegated permissions `DeviceManagementManagedDevices.PrivilegedOperations.All`, `User.RevokeSessions.All` and `User.EnableDisableAccount.All`, grant consent, set `OPS_GRAPH_WRITE=1` in `.env`, and click **Re-consent** on the Microsoft connector card.

## 3. Start it

```bash
npm start
```

Open http://localhost:8787 and sign in with Microsoft.

## 4. Connect services (Credentials tab, or `npm run vault:set -- <name>`)
| Service | Where to get it | Vault names |
|---|---|---|
| Claude | console.anthropic.com › API keys (or run `ant auth login` on this machine) | `anthropic.apiKey` |
| NinjaOne | Administration › Apps › API › Add client app: API Services (machine-to-machine), scopes Monitoring + Management + Control, grant Client Credentials | `ninjaone.baseUrl` (e.g. `https://app.ninjarmm.com`), `ninjaone.clientId`, `ninjaone.clientSecret` |
| ScreenConnect | Admin › Extensions › install **RESTful API Manager**, set `RESTfulAuthenticationSecret` | `screenconnect.baseUrl`, `screenconnect.extensionUrl` (`https://<host>/App_Extensions/<extension-guid>`), `screenconnect.secret` |
| IRONSCALES | Settings › Account Settings › General & Security: APP API token + Company ID | `ironscales.apiKey`, `ironscales.companyId` (optional `ironscales.scope`, default `company.all`; `ironscales.classifierEmail`) |
| Cloudflare | My Profile › API Tokens › Create Token. Start read-only: Zone:Read, DNS:Read, Zone Analytics:Read. Add DNS:Edit only if you want the agent to propose DNS changes (always gated). | `cloudflare.apiToken` (optional `cloudflare.accountId` for account-owned tokens) |
| GitHub | Fine-grained PAT, read-only: Metadata, Actions, Dependabot alerts, for the org | `github.token`, `github.org` |
| WordPress | On each site: Users › Profile › Application Passwords (use a dedicated low-privilege admin user) | `wordpress.sites` as JSON: `[{"url":"https://site","user":"opsbot","appPassword":"xxxx xxxx"}]` |
| Splashtop | none for now (no command API verified yet; the console opens the web console for a manual session) | optional `splashtop.consoleUrl` |

Then press **Test** on each connector card. The globe turns green per service.

## 5. Script library → NinjaOne
For each file in `ops-console/scripts/powershell/`:
1. NinjaOne › Administration › Library › Automation › Add › New script. Language PowerShell, run as System, OS Windows, and paste the file contents. Add a script variable/parameter so the console can pass `-Mode report|apply`.
2. Copy the script id from the URL and paste it into **Script library › Ninja script id**.
3. Upload `OpsConsole-Runner.ps1` as well and map it as `runner`. Free-form PowerShell goes through this one script, and every command is approval-gated.

## 6. Import OneNote into Documentation
After you've signed in once (this grants `Notes.Read.All`), run:

```bash
npm run onenote:import
```

Pages land in `documentation/onenote/<Notebook>/<Section>/<Page>.md` with images in `_assets/`. Re-running only fetches changed pages.

## 7. Verify NinjaOne endpoints on your tenant
Endpoints flagged `VERIFY` in `src/connectors/ninjaone.ts` (os-patches filter, patch apply, ticket comment multipart fields, activity field names) came from community module source. Check them against `https://<your-region>.ninjarmm.com/apidocs-beta/` with a test device and a test ticket before running against clients. If adding a ticket note returns 401/403/405, create a second Ninja API client using the Authorization Code grant and store its refresh token as `ninjaone.refreshToken`.

## Cost controls
**Automation & cost** tab: set a monthly Claude budget (default $50) and a per-task cap (default $2). Each task shows its cost. Going over either limit holds the task for your approval before Claude spends more.

## Day-to-day
- Type a request in the top bar (with a Ninja ticket # if there is one), or use a Utilities button.
- Gated actions show up under **Tasks & approvals** with the exact command, the gates it tripped and why. Approve or deny with an optional note.
- Every task produces a `.txt` log (hash-chained; the download carries an integrity header), a PDF report, and an internal note on the ticket.

## Command Bridge (`/bridge.html`)
1. Copy `ops-console/bridge.example.json` to `ops-console/data/bridge.json` and edit: quick-launch apps, per-customer contacts, links and docs (keyed by the NinjaOne organization name), SLA hours per priority, the ticket board id, and keyword rules that pick a library script for each ticket.
2. Save `ninjaone.*` credentials (and `screenconnect.*` for join links). Until NinjaOne is connected the bridge shows made-up data labelled **DEMO DATA**.
3. Open it from the console's **🛰 Bridge** button. `Ctrl+K` searches tickets, customers and apps; `T` cycles themes; `L` switches light/dark.

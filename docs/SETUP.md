# Setup: XIT Console App (local)

Time: about 20–30 minutes. Run on the always-on Windows machine that will host the console.

## 1. Install and start

**Easiest (one line, no ZIP):** install Node.js 22 LTS first, then open the Start menu, type `PowerShell`, press Enter, paste this line and press Enter:

```bash
irm https://raw.githubusercontent.com/CloudburnTechnologies/APPS/claude/quirky-gauss-omksw2/install.ps1 | iex
```

It downloads the latest version to `%USERPROFILE%\XIT`, puts an **XIT Console App** shortcut on your desktop and starts the app. Run the same line again any time to update (your settings are kept). After that, just use the desktop shortcut.

**Or with the ZIP:**
1. Install **Node.js 22 LTS** from https://nodejs.org/en/download (Windows Installer `.msi`, accept the defaults). Then **sign out of Windows and back in**, so the launcher can find it.
2. Download the code: https://github.com/CloudburnTechnologies/APPS/archive/refs/heads/claude/quirky-gauss-omksw2.zip
3. **Right-click the zip › Extract All › Extract.** (Double-clicking inside the zip without extracting does not work.)
4. Open the extracted `APPS-claude-quirky-gauss-omksw2\xit-console` folder and double-click **`Start-XITConsole.cmd`**.
   - If a blue *Windows protected your PC* box appears: **More info › Run anyway** (it's unsigned because it's our own script).
   - A black window stays open and shows each step. If anything goes wrong it says **PROBLEM:** and what to do, and keeps the window open. Everything is also written to `xit-console\data\launcher.log`.

On the first run the launcher:
- creates `.env` with a new vault key (save the `OPS_VAULT_KEY` line in your password manager),
- sets up the Microsoft sign-in for you (section 2A), so you only sign in once and type **Y**,
- installs packages, starts the app and opens http://localhost:8787.

After that, the same double-click just starts the app. To start it automatically at logon, right-click `Install-Autostart.ps1` › **Run with PowerShell** once.

## 2. Microsoft sign-in (Entra app registration)

### 2A. Automatic (recommended): nothing to click in Entra
`Start-XITConsole.cmd` runs `Register-XITConsoleApp.ps1` whenever `.env` has no `ENTRA_CLIENT_ID`. What you see:
1. A black window says *Installing Microsoft.Graph.Authentication* (first time only, about a minute).
2. A Microsoft sign-in window opens. Sign in with a **Global Administrator** account (granting tenant-wide consent needs Global Administrator or Privileged Role Administrator).
   - If it asks *Permissions requested … Microsoft Graph Command Line Tools*, tick **Consent on behalf of your organization** and click **Accept**. That lets the script create the app; it does not give XIT Console App anything.
3. The window lists exactly what it will create: name *XIT Console App*, this organization only, redirect `http://localhost:8787/auth/callback`, the Graph permissions below, admin consent, and only `OPS_ADMIN_UPN` allowed to sign in. Cost: none. Type **Y** and press Enter.
4. Green **OK** lines, then *Done*. `ENTRA_TENANT_ID` and `ENTRA_CLIENT_ID` are now in `.env`, and the app starts.

To run it by hand (for example to fix the app later or add the action permissions), open the `xit-console` folder, click the address bar, type `powershell` and press Enter, then run:

```bash
powershell -NoProfile -ExecutionPolicy Bypass -File .\Register-XITConsoleApp.ps1
```

It's safe to re-run: it finds the existing *XIT Console App* and only fixes what's missing. Add `-IncludeWriteActions` for the optional Intune/Entra action permissions, and `-TenantId yourdomain.com` if your account reaches more than one tenant.

**If it fails:**
| Message | Fix |
|---|---|
| `Install-Module` blocked, or *untrusted repository* | Your PC blocks the PowerShell Gallery. Use 2B. |
| `Insufficient privileges` / `Authorization_RequestDenied` | The account isn't a Global Administrator. Sign in with one, or use 2B with an admin. |
| *AADSTS65001* or *admin approval required* at sign-in | Your tenant blocks user consent. A Global Admin must sign in (step 2 above). |
| *There are 2 apps named 'XIT Console App'* | Delete the extra in Entra › App registrations › All applications, then run again. |

### 2B. Manual fallback (exact clicks, about 10 minutes)
Use this only if 2A can't run. Sign in to **https://entra.microsoft.com** as a Global Administrator.

1. **Create the app.** Left menu: **Identity › Applications › App registrations** › **+ New registration** (top).
   - Name: `XIT Console App`
   - Supported account types: **Accounts in this organizational directory only (Single tenant)**
   - Redirect URI: in the dropdown choose **Public client/native (mobile & desktop)**, and in the box type `http://localhost:8787/auth/callback`
   - Click **Register**.
2. **Copy the two IDs.** On the *Overview* page that opens, copy **Application (client) ID** and **Directory (tenant) ID**. Open `xit-console\.env` in Notepad and paste them after `ENTRA_CLIENT_ID=` and `ENTRA_TENANT_ID=` (no spaces, no quotes). Save.
3. **Allow PKCE sign-in.** Left menu of the app: **Manage › Authentication** › scroll to **Advanced settings** › **Allow public client flows** = **Yes** › **Save** (top).
4. **Add permissions.** Left menu: **Manage › API permissions** › **+ Add a permission** › **Microsoft Graph** › **Delegated permissions**. Type each name in the search box and tick it, then **Add permissions**:
   `User.Read` (already there), `offline_access`, `User.Read.All`, `Directory.Read.All`, `Organization.Read.All`, `DeviceManagementManagedDevices.Read.All`, `DeviceManagementConfiguration.Read.All`, `Notes.Read.All`
5. **Grant consent.** Same page: **Grant admin consent for <your org>** › **Yes**. Every row's *Status* turns to a green tick.
6. **Lock it to you.** Left menu: **Identity › Applications › Enterprise applications** › search `XIT Console App` › open it.
   - **Manage › Properties** › **Assignment required?** = **Yes** › **Save**.
   - **Manage › Users and groups** › **+ Add user/group** › **Users: None Selected** › pick `jbuck@xitsolutions.com` › **Select** › **Assign**.
7. Double-click `Start-XITConsole.cmd` again.

Only the account in `OPS_ADMIN_UPN` can sign in, and MFA and Conditional Access apply as normal.

**Optional Intune/Entra actions** (sync, reboot, wipe, revoke sessions, block sign-in; all approval-gated except sync): set `OPS_GRAPH_WRITE=1` in `.env` and re-run the script from 2A (it adds `DeviceManagementManagedDevices.PrivilegedOperations.All`, `User.RevokeSessions.All`, `User.EnableDisableAccount.All` and consents). Manually: add those three in step 4, consent again in step 5. Then click **Re-consent** on the Microsoft connector card.

### Manual install without the launcher
From the `xit-console` folder: `npm install`, `copy .env.example .env`, generate a vault key with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` and paste it as `OPS_VAULT_KEY=`, then do 2A or 2B.

## 3. Start it

```bash
npm start
```

Open http://localhost:8787 and sign in with Microsoft.

## 4. Connect services (Credentials tab, or `npm run vault:set -- <name>`)
| Service | Where to get it | Vault names |
|---|---|---|
| Claude (**optional**, pay per use) | Skip it if you don't want to pay: the Utilities buttons run built-in playbooks for free. A key only adds free-form asks and AI judgment. console.anthropic.com › API keys | `anthropic.apiKey` |
| NinjaOne (browser sign-in, recommended) | One time: Administration › Apps › API › Client App IDs › Add. Platform **Web**, grants **Authorization Code + Refresh Token**, scopes Monitoring + Management + Control, redirect URI `http://localhost:8787/connect/ninjaone/callback` (the card shows it with a Copy button). Then on the Connectors card paste Client ID + Secret, Save, and click **Sign in with NinjaOne**: NinjaOne's own login page opens, so Microsoft SSO and browser autofill work. | `ninjaone.clientId`, optional `ninjaone.clientSecret`, optional `ninjaone.baseUrl` (default `https://app.ninjarmm.com`); the sign-in stores `ninjaone.refreshToken` |
| NinjaOne (no sign-in) | Client app with platform **API Services**, grant Client Credentials | `ninjaone.clientId`, `ninjaone.clientSecret` |
| ScreenConnect | Nothing for launch: just your web address; **Open ScreenConnect** uses your own browser login. Optional automation: Admin › Extensions › install **RESTful API Manager**, set `RESTfulAuthenticationSecret` | `screenconnect.baseUrl`; optional `screenconnect.extensionUrl` (`https://<host>/App_Extensions/<extension-guid>`), `screenconnect.secret` |
| IRONSCALES | Settings › Account Settings › General & Security: APP API token + Company ID | `ironscales.apiKey`, `ironscales.companyId` (optional `ironscales.scope`, default `company.all`; `ironscales.classifierEmail`) |
| Cloudflare | My Profile › API Tokens › Create Token. Start read-only: Zone:Read, DNS:Read, Zone Analytics:Read. Add DNS:Edit only if you want the agent to propose DNS changes (always gated). | `cloudflare.apiToken` (optional `cloudflare.accountId` for account-owned tokens) |
| GitHub | Fine-grained PAT, read-only: Metadata, Actions, Dependabot alerts, for the org | `github.token`, `github.org` |
| WordPress | On each site: Users › Profile › Application Passwords (use a dedicated low-privilege admin user) | `wordpress.sites` as JSON: `[{"url":"https://site","user":"opsbot","appPassword":"xxxx xxxx"}]` |
| Splashtop | none for now (no command API verified yet; the console opens the web console for a manual session) | optional `splashtop.consoleUrl` |

Then press **Test** on each connector card. The globe turns green per service.

## 5. Script library → NinjaOne
For each file in `xit-console/scripts/powershell/`:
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
Endpoints flagged `VERIFY` in `src/connectors/ninjaone.ts` (os-patches filter, patch apply, ticket comment multipart fields, activity field names) came from community module source. Check them against `https://<your-region>.ninjarmm.com/apidocs-beta/` with a test device and a test ticket before running against clients. If adding a ticket note returns 401/403/405 while connected with client credentials, switch to the browser sign-in above (Authorization Code).

## Without a Claude API key (free)
Everything except the ask bar works. Each Utilities button runs a built-in playbook: the same NinjaOne/IRONSCALES/Cloudflare/GitHub/WordPress calls, approval gates, `.txt` log, PDF report and NinjaOne internal note, with the rules in code instead of Claude's judgment. Schedules can run them too: set the schedule's prompt to `playbook:<utility>:<device>`, e.g. `playbook:health:FRONTDESK-01` or `playbook:dnsaudit`.

## Cost controls
**Automation & cost** tab: set a monthly Claude budget (default $50) and a per-task cap (default $2). Each task shows its cost. Going over either limit holds the task for your approval before Claude spends more.

## Day-to-day
- Type a request in the top bar (with a Ninja ticket # if there is one), or use a Utilities button.
- Gated actions show up under **Tasks & approvals** with the exact command, the gates it tripped and why. Approve or deny with an optional note.
- Every task produces a `.txt` log (hash-chained; the download carries an integrity header), a PDF report, and an internal note on the ticket.

## Launchpad (`/launchpad.html`)
One page to connect everything the Command Bridge needs. Open it from **🚀 Launchpad** in the console (or the **DEMO DATA** badge on the bridge).
- A readiness ring and 6 steps: Microsoft sign-in, NinjaOne, ScreenConnect, bridge settings, Claude key (optional), extras.
- One card per service: type keys straight into the card (saved to the encrypted vault, never shown again), **Sign in with NinjaOne** (browser OAuth), **Test**, a link to where each key is created, and **Open** for the vendor console.
- **Setup file:** drop a JSON file to set non-secret values in one go (`ninjaone.baseUrl`, `screenconnect.baseUrl`, `cloudflare.accountId`, `github.org`, `splashtop.consoleUrl`) plus the bridge's apps, customers, SLA hours and script rules. Secrets in a setup file are refused.

## Command Bridge (`/bridge.html`)
1. Copy `xit-console/bridge.example.json` to `xit-console/data/bridge.json` and edit: quick-launch apps, per-customer contacts, links and docs (keyed by the NinjaOne organization name), SLA hours per priority, the ticket board id, and keyword rules that pick a library script for each ticket.
2. Save `ninjaone.*` credentials (and `screenconnect.*` for join links). Until NinjaOne is connected the bridge shows made-up data labelled **DEMO DATA**.
3. Open it from the console's **🛰 Bridge** button. `Ctrl+K` searches tickets, customers and apps; `T` cycles themes; `L` switches light/dark.

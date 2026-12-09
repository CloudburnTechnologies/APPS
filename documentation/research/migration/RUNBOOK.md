# On-prem AD → Microsoft Entra ID + Intune: MSP runbook (v4)

Status: **v4, produced by the Karpathy loop in [`loop-log.md`](loop-log.md)**. Researched 2026-12-09.
Items marked **VERIFY** had conflicting or secondary sources; confirm them on learn.microsoft.com before a client cutover.

## What this migration is (and isn't)

- **Goal:** devices end up **Microsoft Entra joined** (not hybrid) and **Intune managed**, users sign in with Entra ID, and on-prem AD/GPO dependencies are retired.
- **There's no supported in-place switch** from AD-joined or hybrid-joined to Entra-joined. Microsoft's guidance is **reset/reimage + Windows Autopilot**, rolled out user by user, with AD left in place during coexistence. Third-party tools that claim in-place profile conversion exist; they are vendor claims, not a Microsoft-supported path.
- **Identity stays synced during the project.** Entra Connect Sync (or Cloud Sync) keeps users/passwords consistent while devices move in waves.

## Phase 0: Discovery (automated through XIT Console App)
| Step | How | Output |
|---|---|---|
| 0.1 Device readiness | Utilities › *Entra/Intune readiness* (`entra-readiness` script via NinjaOne) on every Windows device | join state, TPM 2.0 / Secure Boot, OS build, MDM state, mapped drives, printers, GPO count |
| 0.2 Fleet roll-up | Ask the agent: "Summarize readiness for org X" → PDF report | blockers list per device |
| 0.3 AD inventory | On a DC: users/groups/OUs, GPOs (`Get-GPOReport -All -ReportType Xml`), DNS/DHCP, file shares, print servers, service accounts, apps using LDAP/Kerberos/NTLM | dependency register |
| 0.4 GPO → Intune mapping | Intune › Devices › Group Policy analytics: import the GPO XML | % of settings supported in Settings catalog |
| 0.5 Licensing check | `graph_list_licenses`: needs Entra ID P1 + Intune (e.g., M365 Business Premium) | **cost gate**: any purchase needs admin approval |

**Exit criteria:** dependency register complete; every device either "ready" or has a named blocker.

## Phase 1: Identity foundation
1. **Sync engine health.** Entra Connect Sync must be on a supported 2.x build. Microsoft retires 2.x builds 12 months after a newer one ships, and older builds stop syncing. **VERIFY** the current minimum version and deadline on the "harden update" page; sources disagree (2.5.79.0 / Sept 30 2026 vs 2.6.x / early-to-mid 2027). Microsoft's stated direction is **Entra Cloud Sync**: evaluate it for new clients and simple single-forest tenants.
2. Password Hash Sync on (also the fallback if federation/PTA is down).
3. **MFA + Conditional Access** baseline: block legacy auth, require MFA, require compliant device for admin portals (after Phase 2 compliance exists).
4. **Windows Hello for Business, cloud Kerberos trust**, so Entra-joined devices still reach on-prem file shares and apps (Kerberos SSO) during coexistence.
5. UPN suffixes match routable domains; fix any `.local` UPNs before devices move.

## Phase 2: Intune foundation (before touching any device)
1. MDM user scope / automatic enrollment for a pilot group.
2. Compliance policies (BitLocker, Secure Boot, Defender, min OS) **in report-only mode first**.
3. Configuration: **Settings catalog** profiles built from the Phase 0.4 GPO mapping; security baselines; Edge/OneDrive policies; **OneDrive Known Folder Move** (silent).
4. **Windows LAPS** backed up to Entra; **BitLocker** keys escrowed to Entra.
5. **Patch ownership decision (MSP-specific).** Pick ONE patch owner per client: NinjaOne patch policies **or** Windows Update for Business rings / Autopatch. Running both causes conflicting reboots and noisy alerts. Recommendation: keep NinjaOne as patch owner (single pane for the MSP) and set Intune update rings to "defer + notify only", or the reverse; just never both.
6. Apps: Microsoft 365 Apps, Store apps, LOB as Win32 `.intunewin`. Keep the NinjaOne agent deployed by Intune (Win32) so devices come back into Ninja right after Autopilot.
7. Autopilot: register hardware hashes (from Ninja via script, or OEM/CSP). Use **Autopilot device preparation** or classic user-driven Autopilot; ESP blocks only on the Ninja agent + security baseline.

## Phase 3: Data and print
- File shares → SharePoint/Teams (SharePoint Migration Tool / Migration Manager); home drives → OneDrive.
- Printers → Universal Print or direct-IP printers deployed by Intune.
- Line-of-business apps that need AD: keep reachable via cloud Kerberos trust + VPN/ZTNA, or schedule replacement.

## Phase 4: Device waves
Per device (**user_impact gate**: XIT Console App asks for approval for each wave):
1. Pre-flight (read-only): readiness script, OneDrive KFM synced, BitLocker key escrowed, Ninja ticket opened with the user's slot.
2. Backup check (OneDrive "up to date"; any local-only data copied).
3. **Reset** (Intune "Wipe" or Autopilot Reset for already-enrolled; reimage for AD-only) → **destructive gate**: needs approval.
4. User signs in → Autopilot → ESP → Ninja agent back online → health check task runs automatically.
5. Post-flight: compliance = compliant, apps present, printers, mapped SharePoint libraries; internal note on the ticket.

Wave plan: IT/pilot (2–5) → early adopters (10%) → departments. **Rollback point:** until a device is wiped, nothing on it has changed; keep the old AD computer object disabled (not deleted) for 30 days.

## Phase 5: Decommission
1. GPOs unlinked after their settings exist in Intune and every device is moved.
2. Remove the remaining AD dependencies from the register (DNS, DHCP, print, file, apps).
3. Decide on identity end-state: keep sync (most SMBs with a remaining server) or move users to cloud-only. **VERIFY** current Microsoft guidance on converting synced objects' source of authority before doing this.
4. Demote DCs only when the dependency register is empty; archive a system-state backup.

## XIT Console App automation coverage
| Step | Console capability |
|---|---|
| Readiness inventory | `entra-readiness` library script (read-only, runs unattended) |
| Health before/after | `health-check` (read-only) |
| Patch ownership | `windows-updates` report mode + Ninja patch view |
| Wipe/reset, reboots, GPO/registry changes | approval-gated (`destructive` / `user_impact`) |
| License purchases/assignments | approval-gated (`cost`) |
| Ticket notes + PDFs | automatic per task |

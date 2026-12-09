<#
.SYNOPSIS
  Creates (or repairs) the "XIT Console App" Microsoft sign-in in your tenant: the Entra app registration,
  its permissions, admin consent and the admin-only assignment. Then it writes ENTRA_TENANT_ID and
  ENTRA_CLIENT_ID into .env. Replaces every manual step in docs/SETUP.md step 2.

.DESCRIPTION
  Start-XITConsole.cmd runs this automatically on first launch. To run it by hand:
      powershell -NoProfile -ExecutionPolicy Bypass -File .\Register-XITConsoleApp.ps1
  A Microsoft sign-in window opens. Sign in as a Global Administrator (or Privileged Role Administrator):
  granting tenant-wide consent for Directory.Read.All needs one of those roles.

  It shows exactly what it will create and waits for Y before changing anything.
  It is safe to run again: it finds the existing app and only fixes what is missing.
  It never creates a client secret, licence or anything billable.

  Only one PowerShell module is needed: Microsoft.Graph.Authentication (installed for the current user if missing).

.PARAMETER IncludeWriteActions
  Also add the Intune/Entra action permissions (reboot, wipe, revoke sessions, block sign-in).
  Default: on when .env has OPS_GRAPH_WRITE=1.
.PARAMETER TenantId
  Optional tenant ID or domain, if your account can sign in to more than one tenant.
.PARAMETER Yes
  Skip the Y/N confirmation.
#>
[CmdletBinding()]
param(
  [string]$AdminUpn,
  [string]$TenantId,
  [switch]$IncludeWriteActions,
  [switch]$Yes,
  [string]$EnvFile = (Join-Path $PSScriptRoot '.env')
)
$ErrorActionPreference = 'Stop'

$AppName     = 'XIT Console App'
$RedirectUri = 'http://localhost:8787/auth/callback'
$GraphAppId  = '00000003-0000-0000-c000-000000000000'
$ReadScopes  = @('User.Read', 'offline_access', 'User.Read.All', 'Directory.Read.All', 'Organization.Read.All',
                 'DeviceManagementManagedDevices.Read.All', 'DeviceManagementConfiguration.Read.All', 'Notes.Read.All')
$WriteScopes = @('DeviceManagementManagedDevices.PrivilegedOperations.All', 'User.RevokeSessions.All', 'User.EnableDisableAccount.All')

function Step($msg) { Write-Host "  > $msg" -ForegroundColor Cyan }
function Ok($msg)   { Write-Host "    OK  $msg" -ForegroundColor Green }

# ---------- .env helpers ----------
function Get-EnvValue([string]$Name) {
  if (-not (Test-Path $EnvFile)) { return '' }
  foreach ($line in Get-Content $EnvFile) { if ($line -match "^$Name=(.*)$") { return $Matches[1].Trim() } }
  return ''
}
function Set-EnvValue([string]$Name, [string]$Value) {
  $lines = @()
  if (Test-Path $EnvFile) { $lines = @(Get-Content $EnvFile) }
  $found = $false
  $out = foreach ($line in $lines) { if ($line -match "^$Name=") { $found = $true; "$Name=$Value" } else { $line } }
  $out = @($out)
  if (-not $found) { $out += "$Name=$Value" }
  Set-Content -Path $EnvFile -Value $out -Encoding ascii
}
function Q([string]$s) { [uri]::EscapeDataString($s) }
function Graph([string]$Method, [string]$Path, $Body) {
  $uri = "https://graph.microsoft.com/v1.0$Path"
  if ($null -ne $Body) {
    return Invoke-MgGraphRequest -Method $Method -Uri $uri -Body ($Body | ConvertTo-Json -Depth 8) -ContentType 'application/json'
  }
  return Invoke-MgGraphRequest -Method $Method -Uri $uri
}

Write-Host ""
Write-Host "XIT Console App: Microsoft sign-in setup" -ForegroundColor White
Write-Host "-----------------------------------------"

if (-not $AdminUpn) { $AdminUpn = Get-EnvValue 'OPS_ADMIN_UPN' }
if (-not $AdminUpn) { $AdminUpn = Read-Host 'Admin account that may sign in to the app (e.g. you@yourdomain.com)' }
if (-not $IncludeWriteActions -and (Get-EnvValue 'OPS_GRAPH_WRITE') -eq '1') { $IncludeWriteActions = $true }
$Scopes = $ReadScopes
if ($IncludeWriteActions) { $Scopes = $ReadScopes + $WriteScopes }

# ---------- 1. module ----------
Step 'Checking the Microsoft Graph PowerShell module'
if (-not (Get-Module -ListAvailable -Name Microsoft.Graph.Authentication)) {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  if (-not (Get-PackageProvider -ListAvailable -Name NuGet -ErrorAction SilentlyContinue)) {
    Install-PackageProvider -Name NuGet -MinimumVersion 2.8.5.201 -Scope CurrentUser -Force | Out-Null
  }
  Write-Host '    Installing Microsoft.Graph.Authentication for your user (one time, about a minute)...'
  Install-Module Microsoft.Graph.Authentication -Scope CurrentUser -Repository PSGallery -Force -AllowClobber
}
Import-Module Microsoft.Graph.Authentication
Ok 'Module ready'

# ---------- 2. sign in ----------
Step 'Opening the Microsoft sign-in window (use a Global Administrator account)'
$connect = @{
  Scopes = @('Application.ReadWrite.All', 'DelegatedPermissionGrant.ReadWrite.All', 'AppRoleAssignment.ReadWrite.All', 'User.Read.All')
  NoWelcome = $true
  ContextScope = 'Process'
}
if ($TenantId) { $connect.TenantId = $TenantId }
Connect-MgGraph @connect
$ctx = Get-MgContext
if (-not $ctx -or -not $ctx.TenantId) { throw 'Sign-in did not complete.' }
Ok "Signed in as $($ctx.Account), tenant $($ctx.TenantId)"

try {
  # ---------- 3. look things up (read-only) ----------
  $graphSp = Graph GET "/servicePrincipals(appId='$GraphAppId')?`$select=id,oauth2PermissionScopes"
  $access = @()
  foreach ($s in $Scopes) {
    $match = @($graphSp.oauth2PermissionScopes | Where-Object { $_.value -eq $s })
    if ($match.Count -eq 0) { throw "Microsoft Graph has no delegated permission named $s" }
    $access += @{ id = $match[0].id; type = 'Scope' }
  }

  $admin = Graph GET "/users/$(Q $AdminUpn)?`$select=id,userPrincipalName"

  $existing = $null
  $savedClientId = Get-EnvValue 'ENTRA_CLIENT_ID'
  if ($savedClientId) {
    try { $existing = Graph GET "/applications(appId='$savedClientId')" } catch { $existing = $null }
  }
  if (-not $existing) {
    $found = Graph GET "/applications?`$filter=$(Q "displayName eq '$AppName'")"
    if (@($found.value).Count -gt 1) { throw "There are $(@($found.value).Count) apps named '$AppName'. Delete the extras in Entra > App registrations, or put the right one's Application (client) ID in .env as ENTRA_CLIENT_ID, then run this again." }
    if (@($found.value).Count -eq 1) { $existing = $found.value[0] }
  }

  # ---------- 4. confirm ----------
  Write-Host ""
  Write-Host "This will $(if ($existing) { 'UPDATE the existing' } else { 'CREATE a new' }) app registration in tenant $($ctx.TenantId):" -ForegroundColor Yellow
  Write-Host "  Name:            $AppName (this organization only)"
  Write-Host "  Sign-in type:    Mobile and desktop app, redirect $RedirectUri, public client (PKCE, no secret)"
  Write-Host "  Graph delegated: $($Scopes -join ', ')"
  Write-Host "  Admin consent:   granted for the organization"
  Write-Host "  Who can sign in: only $($admin.userPrincipalName) (assignment required = yes)"
  Write-Host "  Cost:            none (no licence, subscription or secret is created)"
  Write-Host "  Then:            writes ENTRA_TENANT_ID and ENTRA_CLIENT_ID to $EnvFile"
  if (-not $Yes) {
    $answer = Read-Host 'Type Y to continue'
    if ($answer -notmatch '^(y|yes)$') { Write-Host 'Cancelled. Nothing was changed.'; exit 2 }
  }

  # ---------- 5. app registration ----------
  Step 'App registration'
  $appBody = @{
    signInAudience         = 'AzureADMyOrg'
    isFallbackPublicClient = $true
    requiredResourceAccess = @(@{ resourceAppId = $GraphAppId; resourceAccess = $access })
  }
  if ($existing) {
    $uris = @($existing.publicClient.redirectUris) | Where-Object { $_ }
    if ($uris -notcontains $RedirectUri) { $uris = @($uris) + $RedirectUri }
    $appBody.publicClient = @{ redirectUris = @($uris) }
    # keep any other permissions someone added on purpose
    $other = @($existing.requiredResourceAccess | Where-Object { $_.resourceAppId -ne $GraphAppId })
    if ($other.Count -gt 0) { $appBody.requiredResourceAccess = @($appBody.requiredResourceAccess) + $other }
    Graph PATCH "/applications/$($existing.id)" $appBody | Out-Null
    $app = Graph GET "/applications/$($existing.id)?`$select=id,appId"
    Ok "Updated (client ID $($app.appId))"
  } else {
    $appBody.displayName = $AppName
    $appBody.publicClient = @{ redirectUris = @($RedirectUri) }
    $app = Graph POST '/applications' $appBody
    Ok "Created (client ID $($app.appId))"
  }

  # ---------- 6. enterprise app (service principal) ----------
  Step 'Enterprise application'
  $sp = $null
  for ($i = 0; $i -lt 10 -and -not $sp; $i++) {
    $r = Graph GET "/servicePrincipals?`$filter=$(Q "appId eq '$($app.appId)'")"
    if (@($r.value).Count -gt 0) { $sp = $r.value[0]; break }
    try { $sp = Graph POST '/servicePrincipals' @{ appId = $app.appId } }
    catch { Start-Sleep -Seconds 3 }   # a brand-new app can take a few seconds to replicate
  }
  if (-not $sp) { throw 'Could not create the enterprise application. Wait a minute and run this again.' }
  Graph PATCH "/servicePrincipals/$($sp.id)" @{ appRoleAssignmentRequired = $true } | Out-Null
  Ok 'Assignment required = yes'

  # ---------- 7. only the admin can sign in ----------
  Step "Assigning $($admin.userPrincipalName)"
  $assigned = Graph GET "/servicePrincipals/$($sp.id)/appRoleAssignedTo"
  if (-not (@($assigned.value) | Where-Object { $_.principalId -eq $admin.id })) {
    Graph POST "/servicePrincipals/$($sp.id)/appRoleAssignedTo" @{
      principalId = $admin.id; resourceId = $sp.id; appRoleId = '00000000-0000-0000-0000-000000000000'
    } | Out-Null
  }
  Ok 'Assigned'

  # ---------- 8. admin consent ----------
  Step 'Granting admin consent'
  $scopeString = $Scopes -join ' '
  $grants = Graph GET "/oauth2PermissionGrants?`$filter=$(Q "clientId eq '$($sp.id)' and consentType eq 'AllPrincipals' and resourceId eq '$($graphSp.id)'")"
  if (@($grants.value).Count -gt 0) {
    $have = @($grants.value[0].scope -split ' ' | Where-Object { $_ })
    $merged = @($have + $Scopes | Select-Object -Unique) -join ' '
    Graph PATCH "/oauth2PermissionGrants/$($grants.value[0].id)" @{ scope = $merged } | Out-Null
  } else {
    Graph POST '/oauth2PermissionGrants' @{ clientId = $sp.id; consentType = 'AllPrincipals'; resourceId = $graphSp.id; scope = $scopeString } | Out-Null
  }
  Ok 'Consent granted'

  # ---------- 9. .env ----------
  Step 'Saving IDs to .env'
  Set-EnvValue 'ENTRA_TENANT_ID' $ctx.TenantId
  Set-EnvValue 'ENTRA_CLIENT_ID' $app.appId
  if ((Get-EnvValue 'OPS_ADMIN_UPN') -ne $AdminUpn) { Set-EnvValue 'OPS_ADMIN_UPN' $AdminUpn }
  Ok "ENTRA_TENANT_ID=$($ctx.TenantId)"
  Ok "ENTRA_CLIENT_ID=$($app.appId)"

  Write-Host ""
  Write-Host 'Done. XIT Console App can now sign you in with Microsoft.' -ForegroundColor Green
  Write-Host "Check it any time: Entra admin center > Enterprise applications > $AppName"
}
finally {
  Disconnect-MgGraph -ErrorAction SilentlyContinue | Out-Null
}

<#
  XIT Console App launcher. Start-XITConsole.cmd runs this; you can also run it directly:
      powershell -NoProfile -ExecutionPolicy Bypass -File .\Start-XITConsole.ps1
  Every step prints what it is doing, and everything is also written to data\launcher.log.
  Exit codes: 0 = ran and was stopped normally, 1 = a problem (the message says what to do).
#>
[CmdletBinding()]
param([int]$Port = 8787, [int]$WaitSeconds = 120, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$onWindows = ($env:OS -eq 'Windows_NT')
New-Item -ItemType Directory -Force -Path (Join-Path $PSScriptRoot 'data') | Out-Null
$log = Join-Path $PSScriptRoot 'data\launcher.log'
if (-not $onWindows) { $log = Join-Path $PSScriptRoot 'data/launcher.log' }

function Say([string]$msg, [string]$color = 'Gray') {
  Write-Host $msg -ForegroundColor $color
  Add-Content -Path $log -Value ("{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $msg)
}
function Fail([string]$msg) { Say ''; Say "PROBLEM: $msg" 'Red'; Say "Details are in $log" 'Red'; exit 1 }
function Open-Url([string]$url) {
  if ($NoBrowser) { return }
  if ($onWindows) { Start-Process $url } else { Say "Open $url in your browser." }
}
function Test-Up { try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri "http://localhost:$Port/auth/me").StatusCode -eq 200 } catch { $false } }
function Get-EnvValue([string]$Name) {
  foreach ($line in Get-Content '.env') { if ($line -match "^$Name=(.*)$") { return $Matches[1].Trim() } }
  return ''
}

Say ''
Say 'XIT Console App' 'White'
Say "Folder: $PSScriptRoot"

# 1. Not run from inside a zip
if ($PSScriptRoot -match '\\(Temp|INetCache)\\' -and $PSScriptRoot -match '\.zip') {
  Fail 'You opened this from inside the .zip file. Right-click the zip > Extract All, open the extracted xit-console folder, and double-click Start-XITConsole.cmd there.'
}
foreach ($need in 'package.json', 'src\server.ts', '.env.example') {
  if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot $need))) { Fail "$need is missing from this folder. Download and extract the full code again." }
}

# 2. Files downloaded from the internet are blocked by Windows; unblock this folder once.
if ($onWindows) { Get-ChildItem -LiteralPath $PSScriptRoot -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue }

# 3. Already running?
if (Test-Up) { Say "Already running. Opening http://localhost:$Port" 'Green'; Open-Url "http://localhost:$Port"; exit 0 }

# 4. Node.js 20.12 or newer (22 LTS recommended)
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Open-Url 'https://nodejs.org/en/download'
  Fail 'Node.js is not installed (or Windows has not picked it up yet). Install Node.js 22 LTS from the page that just opened, accept the defaults, then SIGN OUT and back in (or restart) and double-click Start-XITConsole.cmd again.'
}
$ver = (& node -v).Trim().TrimStart('v')
$parts = $ver.Split('.')
if ([int]$parts[0] -lt 20 -or ([int]$parts[0] -eq 20 -and [int]$parts[1] -lt 12)) {
  Open-Url 'https://nodejs.org/en/download'
  Fail "Node.js $ver is too old. Install Node.js 22 LTS from the page that just opened, then run this again."
}
Say "Node.js $ver  OK" 'Green'
$npm = if ($onWindows) { 'npm.cmd' } else { 'npm' }

# 5. .env with a new vault key
if (-not (Test-Path '.env')) {
  Copy-Item '.env.example' '.env'
  $bytes = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $key = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  (Get-Content '.env') -replace '^OPS_VAULT_KEY=$', "OPS_VAULT_KEY=$key" | Set-Content '.env' -Encoding ascii
  Say 'Created .env with a new vault key. Save the OPS_VAULT_KEY line from .env in your password manager.' 'Yellow'
}
if (-not (Get-EnvValue 'OPS_VAULT_KEY')) { Fail '.env has no OPS_VAULT_KEY. Delete .env and run this again to generate one.' }

# 6. Microsoft sign-in (Entra app), automatic
if (-not (Get-EnvValue 'ENTRA_CLIENT_ID') -or -not (Get-EnvValue 'ENTRA_TENANT_ID')) {
  Say ''
  Say 'Setting up the Microsoft sign-in (one time). A Microsoft window opens: sign in as a Global Administrator, then type Y.' 'Yellow'
  $global:LASTEXITCODE = 0
  try { & (Join-Path $PSScriptRoot 'Register-XITConsoleApp.ps1') } catch { Say "Sign-in setup error: $($_.Exception.Message)" 'Red'; $global:LASTEXITCODE = 1 }
  if ($LASTEXITCODE -ne 0 -or -not (Get-EnvValue 'ENTRA_CLIENT_ID')) {
    Fail 'Microsoft sign-in setup did not finish (see the message above). Run this again, or follow docs\SETUP.md section 2B to do it by hand.'
  }
}

# 7. Packages
if (-not (Test-Path 'node_modules\tsx') -and -not (Test-Path 'node_modules/tsx')) {
  Say 'Installing packages (first run, 1-3 minutes)...'
  & $npm install --no-fund --no-audit
  if ($LASTEXITCODE -ne 0) { Fail 'npm install failed. Check the internet connection (or proxy/firewall to registry.npmjs.org) and run this again.' }
}

# 8. Start the server and open the browser only once it answers
Say "Starting the app on http://localhost:$Port ..."
$server = Start-Process -FilePath $npm -ArgumentList 'start' -NoNewWindow -PassThru
$deadline = (Get-Date).AddSeconds($WaitSeconds)
while (-not (Test-Up)) {
  if ($server.HasExited) { Fail "The app stopped while starting (exit code $($server.ExitCode)). Read the red/error lines above. A common cause: port $Port is used by another program." }
  if ((Get-Date) -gt $deadline) { Fail "The app did not answer on port $Port within $WaitSeconds seconds." }
  Start-Sleep -Milliseconds 500
}
Say "XIT Console App is running: http://localhost:$Port   (keep this window open; close it to stop the app)" 'Green'
Open-Url "http://localhost:$Port"
$server.WaitForExit()
Say "The app stopped (exit code $($server.ExitCode))."
if ($server.ExitCode -ne 0) { exit 1 }
exit 0

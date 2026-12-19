# XIT Console App: one-line install / update. Paste this into PowerShell (Start menu > type PowerShell > Enter):
#   irm https://raw.githubusercontent.com/CloudburnTechnologies/APPS/claude/quirky-gauss-omksw2/install.ps1 | iex
# It downloads the latest code, puts it in %USERPROFILE%\XIT (keeps your .env and data on updates),
# adds a desktop shortcut, then starts the app. No admin rights needed.
& {
  $ErrorActionPreference = 'Stop'
  $branch = if ($env:XIT_BRANCH) { $env:XIT_BRANCH } else { 'claude/quirky-gauss-omksw2' }
  $zipUrl = "https://github.com/CloudburnTechnologies/APPS/archive/refs/heads/$branch.zip"
  $home_ = if ($env:USERPROFILE) { $env:USERPROFILE } else { $HOME }
  $target = if ($env:XIT_INSTALL_DIR) { $env:XIT_INSTALL_DIR } else { Join-Path $home_ 'XIT' }
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("xit-" + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $tmp | Out-Null
  try {
    Write-Host "Downloading XIT Console App..." -ForegroundColor Cyan
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $zip = Join-Path $tmp 'xit.zip'
    $ProgressPreference = 'SilentlyContinue'
    try { Invoke-WebRequest -UseBasicParsing -Uri $zipUrl -OutFile $zip }
    catch { throw "Download failed ($($_.Exception.Message)). If the GitHub repo was made private, download the ZIP from GitHub while signed in instead." }
    Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force
    $src = Get-ChildItem -LiteralPath $tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'xit-console') } | Select-Object -First 1
    if (-not $src) { throw 'The download did not contain the xit-console folder.' }
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    # Copy over the old copy; .env, data\ and node_modules\ are not in the zip, so they are kept.
    Copy-Item -Path (Join-Path $src.FullName '*') -Destination $target -Recurse -Force
    $app = Join-Path $target 'xit-console'
    if ($env:OS -eq 'Windows_NT') {
      Get-ChildItem -LiteralPath $target -Recurse -File | Unblock-File -ErrorAction SilentlyContinue
      try {
        $lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'XIT Console App.lnk'
        $sh = New-Object -ComObject WScript.Shell
        $s = $sh.CreateShortcut($lnk); $s.TargetPath = Join-Path $app 'Start-XITConsole.cmd'; $s.WorkingDirectory = $app; $s.Save()
        Write-Host "Desktop shortcut: XIT Console App" -ForegroundColor Green
      } catch { Write-Host "Could not create the desktop shortcut: $($_.Exception.Message)" -ForegroundColor Yellow }
    }
    Write-Host "Installed to $app" -ForegroundColor Green
  } finally { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
  if ($env:XIT_NO_START -ne '1') { & (Join-Path (Join-Path $target 'xit-console') 'Start-XITConsole.ps1') }
}

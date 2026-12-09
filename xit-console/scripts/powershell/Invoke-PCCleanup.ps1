<#
OPS-META: {"id":"pc-cleanup","title":"PC cleanup","description":"Clears temp folders, Windows Update download cache, Delivery Optimization cache, old CBS/DISM logs and runs DISM component cleanup. Does NOT touch Recycle Bin, Downloads, browser profiles or cookies.","modes":{"report":{"readOnly":true,"gates":[]},"apply":{"readOnly":false,"gates":[]}}}
Usage: -Mode report (default, changes nothing) | -Mode apply
#>
param([ValidateSet('report','apply')][string]$Mode = 'report', [int]$MinAgeDays = 2)
$ErrorActionPreference = 'Continue'
$cut = (Get-Date).AddDays(-$MinAgeDays)
$targets = @(
  "$env:windir\Temp",
  "$env:windir\SoftwareDistribution\Download",
  "$env:windir\Logs\CBS",
  "$env:ProgramData\Microsoft\Windows\DeliveryOptimization\Cache"
) + (Get-ChildItem 'C:\Users' -Directory -ErrorAction SilentlyContinue | ForEach-Object { Join-Path $_.FullName 'AppData\Local\Temp' })

$before = (Get-PSDrive C).Free
$rows = foreach ($t in $targets) {
  if (-not (Test-Path $t)) { continue }
  $files = Get-ChildItem $t -Recurse -Force -File -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -lt $cut }
  $bytes = ($files | Measure-Object Length -Sum).Sum
  $removed = 0
  if ($Mode -eq 'apply') {
    foreach ($f in $files) { try { Remove-Item -LiteralPath $f.FullName -Force -ErrorAction Stop; $removed++ } catch {} }
  }
  [pscustomobject]@{ path = $t; files = @($files).Count; mb = [math]::Round($bytes/1MB,1); removed = $removed }
}
if ($Mode -eq 'apply') { Dism.exe /Online /Cleanup-Image /StartComponentCleanup /Quiet | Out-Null }
$after = (Get-PSDrive C).Free
$result = [ordered]@{
  mode = $Mode; computer = $env:COMPUTERNAME
  reclaimable_mb = [math]::Round((($rows | Measure-Object mb -Sum).Sum),1)
  freed_mb = [math]::Round(($after - $before)/1MB,1)
  free_gb_now = [math]::Round($after/1GB,1)
  details = $rows
}
$result | Format-List | Out-String | Write-Output
"===OPS-RESULT==="; $result | ConvertTo-Json -Depth 4 -Compress

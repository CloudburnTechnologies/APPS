<#
OPS-META: {"id":"windows-updates","title":"Windows updates","description":"Lists (report) or installs (install) Windows updates with the built-in Windows Update Agent COM API. Never reboots unless -AllowReboot. Prefer Ninja patch management when the device has a Ninja patch policy.","modes":{"report":{"readOnly":true,"gates":[]},"install":{"readOnly":false,"gates":["user_impact"]}}}
#>
param([ValidateSet('report','install')][string]$Mode = 'report', [switch]$AllowReboot)
$session = New-Object -ComObject Microsoft.Update.Session
$searcher = $session.CreateUpdateSearcher()
$found = $searcher.Search("IsInstalled=0 and IsHidden=0 and Type='Software'").Updates
$list = foreach ($u in $found) { [pscustomobject]@{ title=$u.Title; kb=($u.KBArticleIDs -join ','); severity=$u.MsrcSeverity; reboot=$u.InstallationBehavior.RebootBehavior -ne 0 } }
$installed = @(); $rebootNeeded = $false
if ($Mode -eq 'install' -and $found.Count -gt 0) {
  $coll = New-Object -ComObject Microsoft.Update.UpdateColl
  foreach ($u in $found) { if (-not $u.EulaAccepted) { $u.AcceptEula() }; [void]$coll.Add($u) }
  $dl = $session.CreateUpdateDownloader(); $dl.Updates = $coll; [void]$dl.Download()
  $inst = $session.CreateUpdateInstaller(); $inst.Updates = $coll; $r = $inst.Install()
  $rebootNeeded = $r.RebootRequired
  for ($i=0; $i -lt $coll.Count; $i++) { $installed += [pscustomobject]@{ title=$coll.Item($i).Title; result=$r.GetUpdateResult($i).ResultCode } }
  if ($rebootNeeded -and $AllowReboot) { Restart-Computer -Force }
}
$result = [ordered]@{ computer=$env:COMPUTERNAME; mode=$Mode; available=@($list); installed=$installed; reboot_required=$rebootNeeded }
$result | ConvertTo-Json -Depth 4 | Write-Output
"===OPS-RESULT==="; $result | ConvertTo-Json -Depth 4 -Compress

<#
OPS-META: {"id":"health-check","title":"Health check","description":"Read-only: OS/build, uptime, disk space, SMART status, Defender, BitLocker, pending reboot, Entra/domain join state, last 24h critical/error events, stopped automatic services.","modes":{"report":{"readOnly":true,"gates":[]}}}
#>
param()
$ErrorActionPreference = 'SilentlyContinue'
$os = Get-CimInstance Win32_OperatingSystem
$disks = Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object { [pscustomobject]@{ drive=$_.DeviceID; free_gb=[math]::Round($_.FreeSpace/1GB,1); size_gb=[math]::Round($_.Size/1GB,1); pct_free=[math]::Round(100*$_.FreeSpace/$_.Size,0) } }
$smart = Get-PhysicalDisk | Select-Object FriendlyName, HealthStatus, MediaType
$def = Get-MpComputerStatus
$bl = Get-BitLockerVolume -MountPoint C:
$pending = (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending') -or (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired')
$ds = (dsregcmd /status) -join "`n"
$join = [ordered]@{
  AzureAdJoined = ($ds -match 'AzureAdJoined\s*:\s*YES'); DomainJoined = ($ds -match 'DomainJoined\s*:\s*YES')
  WorkplaceJoined = ($ds -match 'WorkplaceJoined\s*:\s*YES')
}
$events = Get-WinEvent -FilterHashtable @{LogName='System','Application'; Level=1,2; StartTime=(Get-Date).AddDays(-1)} -MaxEvents 200 |
  Group-Object ProviderName | Sort-Object Count -Descending | Select-Object -First 10 @{n='source';e={$_.Name}}, Count
$svc = Get-CimInstance Win32_Service -Filter "StartMode='Auto' AND State<>'Running'" | Where-Object { $_.Name -notmatch 'gupdate|edgeupdate|sppsvc|RemoteRegistry|MapsBroker|tiledatamodelsvc' } | Select-Object -ExpandProperty Name
$result = [ordered]@{
  computer=$env:COMPUTERNAME; os="$($os.Caption) $($os.Version)"; uptime_days=[math]::Round(((Get-Date)-$os.LastBootUpTime).TotalDays,1)
  disks=$disks; physical_disks=$smart
  defender=[ordered]@{ realtime=$def.RealTimeProtectionEnabled; sig_age_days=$def.AntivirusSignatureAge; last_quick_scan=$def.QuickScanEndTime }
  bitlocker_c=$bl.ProtectionStatus.ToString(); pending_reboot=$pending; join=$join
  top_error_sources_24h=$events; stopped_auto_services=@($svc)
}
$result | ConvertTo-Json -Depth 4 | Write-Output
"===OPS-RESULT==="; $result | ConvertTo-Json -Depth 4 -Compress

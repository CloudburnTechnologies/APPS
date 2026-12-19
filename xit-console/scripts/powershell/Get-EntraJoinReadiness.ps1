<#
OPS-META: {"id":"entra-readiness","title":"Entra/Intune migration readiness","description":"Read-only inventory for the on-prem AD -> Entra join + Intune migration: join state, TPM/Secure Boot (Autopilot/Win11), Windows edition/build, MDM enrollment, local profiles, mapped drives, printers, GPO count.","modes":{"report":{"readOnly":true,"gates":[]}}}
#>
param()
$ErrorActionPreference = 'SilentlyContinue'
$ds = (dsregcmd /status) -join "`n"
function J($k){ if ($ds -match "$k\s*:\s*(\S+)") { $Matches[1] } }
$tpm = Get-Tpm
$os = Get-CimInstance Win32_OperatingSystem
$mdm = Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Enrollments' | ForEach-Object { Get-ItemProperty $_.PSPath } | Where-Object { $_.ProviderID -eq 'MS DM Server' } | Select-Object -First 1 UPN, EnrollmentState
$profiles = Get-CimInstance Win32_UserProfile | Where-Object { -not $_.Special } | Select-Object LocalPath, LastUseTime
$drives = Get-ChildItem 'Registry::HKEY_USERS\*\Network' | ForEach-Object { (Get-ItemProperty $_.PSPath).RemotePath } | Sort-Object -Unique
$printers = Get-Printer | Where-Object { $_.Type -eq 'Connection' -or $_.PortName -match '^\\\\|IP_|^\d' } | Select-Object -ExpandProperty Name
$gp = (gpresult /scope computer /r) -join "`n"
$result = [ordered]@{
  computer=$env:COMPUTERNAME; os="$($os.Caption) $($os.BuildNumber)"
  join=[ordered]@{ AzureAdJoined=(J 'AzureAdJoined'); DomainJoined=(J 'DomainJoined'); DomainName=(J 'DomainName'); TenantName=(J 'TenantName') }
  tpm=[ordered]@{ present=$tpm.TpmPresent; ready=$tpm.TpmReady }; secure_boot=(Confirm-SecureBootUEFI)
  mdm_enrollment=$mdm; profiles=@($profiles); mapped_drives=@($drives); printers=@($printers)
  applied_gpo_lines=([regex]::Matches($gp,'(?m)^\s{8}\S').Count)
}
$result | ConvertTo-Json -Depth 4 | Write-Output
"===OPS-RESULT==="; $result | ConvertTo-Json -Depth 4 -Compress

<#
Upload this ONE script to the NinjaOne script library as "OpsConsole Runner"
(Language: PowerShell, Run as: System, one script variable/parameter).
XIT Console App passes a base64 (UTF-16LE) command as the parameter.
Every command it carries was already logged and, if gated, approved in the console.
#>
param([Parameter(Mandatory)][string]$EncodedCommand)
$cmd = [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String($EncodedCommand))
Write-Output "OpsConsole Runner executing $($cmd.Length) chars as $(whoami)"
try { Invoke-Expression $cmd 2>&1 | Out-String -Width 200 | Write-Output; exit 0 }
catch { Write-Output "ERROR: $($_.Exception.Message)"; exit 1 }

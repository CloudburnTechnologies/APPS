<# Starts XIT Console App at logon for the current user (local hosting). Run once in PowerShell:
     powershell -ExecutionPolicy Bypass -File .\Install-Autostart.ps1
   Remove later with: Unregister-ScheduledTask -TaskName "XIT Console App" #>
$dir = $PSScriptRoot
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c cd /d `"$dir`" && npm start >> data\server.log 2>&1" -WorkingDirectory $dir
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName "XIT Console App" -Action $action -Trigger $trigger -Settings $settings -Description "XIT Console App (localhost:8787)" -Force | Out-Null
Write-Host "Registered. It starts at your next logon; start it now with: Start-ScheduledTask -TaskName 'XIT Console App'"

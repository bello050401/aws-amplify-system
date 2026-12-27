$ErrorActionPreference = 'Stop'
$node = (Get-Command node.exe).Source
$scriptPath = Join-Path $PSScriptRoot 'office-device.mjs'
$account = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
& $node $scriptPath check
if ($LASTEXITCODE -ne 0) { throw 'Check Codex login first' }
if (!(Test-Path (Join-Path $env:LOCALAPPDATA 'BELLO\office-device\device.dpapi.paired'))) {
    $code = Read-Host 'Office pairing code'
    $code | & $node $scriptPath pair
    if ($LASTEXITCODE -ne 0) { throw 'Pairing not confirmed' }
}
$name = "BELLO-Office-Device-$([System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value)"
$action = New-ScheduledTaskAction -Execute $node -Argument ('"{0}" run' -f $scriptPath) -WorkingDirectory $PSScriptRoot
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $account
$principal = New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -Hidden -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $name -Trigger $trigger -Action $action -Settings $settings -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName $name

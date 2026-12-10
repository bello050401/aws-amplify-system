param([Parameter(Mandatory=$true)][string]$PackageDirectory,[Parameter(Mandatory=$true)][string]$ConfigPath,[switch]$Start)
$ErrorActionPreference='Stop'
$package=(Resolve-Path -LiteralPath $PackageDirectory).Path
$config=(Resolve-Path -LiteralPath $ConfigPath).Path
$manifest=Get-Content -LiteralPath (Join-Path $package 'manifest.json') -Raw | ConvertFrom-Json
if($manifest.schemaVersion -ne 1){throw 'DESKTOP_PACKAGE_INVALID'}
foreach($file in $manifest.files.PSObject.Properties){
 if($file.Name -notin @('listener.mjs','start.cjs')){throw 'DESKTOP_PACKAGE_INVALID'}
 if((Get-FileHash -LiteralPath (Join-Path $package $file.Name) -Algorithm SHA256).Hash.ToLowerInvariant() -ne $file.Value){throw 'DESKTOP_PACKAGE_CHANGED'}
}
# Logon and failure recovery only. There is no periodic business-data/model poll.
$powershell=Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
$launcher=Join-Path $package 'start.cjs'
if($launcher.Contains('"') -or $config.Contains('"') -or $manifest.nodePath.Contains('"')){throw 'DESKTOP_PATH_INVALID'}
# Invoke the existing Node program normally; do not alter script execution policy.
$command="& '"+$manifest.nodePath.Replace("'","''")+"' '"+$launcher.Replace("'","''")+"' '"+$config.Replace("'","''")+"'; exit `$LASTEXITCODE"
$action=New-ScheduledTaskAction -Execute $powershell -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -Command "'+$command+'"') -WorkingDirectory $package
$trigger=New-ScheduledTaskTrigger -AtLogOn -User ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name)
$settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable
$principal=New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskPath '\BELLO\' -TaskName 'MercariDesktopEvents' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
if($Start){Start-ScheduledTask -TaskPath '\BELLO\' -TaskName 'MercariDesktopEvents'}
Get-ScheduledTask -TaskPath '\BELLO\' -TaskName 'MercariDesktopEvents' | Select-Object TaskName,State

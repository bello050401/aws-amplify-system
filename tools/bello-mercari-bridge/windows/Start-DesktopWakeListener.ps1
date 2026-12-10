param([Parameter(Mandatory=$true)][string]$ConfigPath)
$ErrorActionPreference='Stop'
$package=Split-Path -Parent $PSCommandPath
$manifest=Get-Content -LiteralPath (Join-Path $package 'manifest.json') -Raw | ConvertFrom-Json
if($manifest.schemaVersion -ne 1){throw 'DESKTOP_PACKAGE_INVALID'}
foreach($file in $manifest.files.PSObject.Properties){
 if($file.Name -notin @('listener.mjs','start.ps1')){throw 'DESKTOP_PACKAGE_INVALID'}
 if((Get-FileHash -LiteralPath (Join-Path $package $file.Name) -Algorithm SHA256).Hash.ToLowerInvariant() -ne $file.Value){throw 'DESKTOP_PACKAGE_CHANGED'}
}
foreach($pin in @(@($manifest.nodePath,$manifest.nodeSha256),@($manifest.cliPath,$manifest.cliSha256))){
 if((Get-FileHash -LiteralPath $pin[0] -Algorithm SHA256).Hash.ToLowerInvariant() -ne $pin[1]){throw 'DESKTOP_RUNTIME_CHANGED'}
}
$config=Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
if($config.cliSha256 -ne $manifest.cliSha256){throw 'DESKTOP_CONFIG_RUNTIME_CHANGED'}
$log=Join-Path (Split-Path -Parent $ConfigPath) 'listener.log'
& $manifest.nodePath (Join-Path $package 'listener.mjs') $ConfigPath *>> $log
exit $LASTEXITCODE

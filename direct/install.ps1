#Requires -RunAsAdministrator
param([string]$Python = (Get-Command python.exe -ErrorAction Stop).Source,
      [string]$Seed = '')
$ErrorActionPreference='Stop'
$dest=Join-Path $env:ProgramFiles 'FeishuBridgeDirect'
$name='FeishuBridge.Direct'
$pyw=Join-Path (Split-Path $Python) 'pythonw.exe'
if (!(Test-Path -LiteralPath $pyw)) {throw 'Missing pythonw.exe'}
if (Test-Path -LiteralPath $dest) {throw 'Direct runtime already exists'}
if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {throw 'Task already exists'}
New-Item -ItemType Directory -Path $dest | Out-Null
foreach ($f in 'guard.py','safety.py','common.py','ctl.py'){
 Copy-Item -LiteralPath (Join-Path $PSScriptRoot $f) -Destination $dest
}
[IO.File]::WriteAllText("$dest\python.txt",$Python)
if ($Seed) {
 Copy-Item -LiteralPath "$Seed\whitelist.txt" -Destination $dest
 Copy-Item -LiteralPath "$Seed\hosts.bak" -Destination $dest
}
$action=New-ScheduledTaskAction -Execute $pyw -Argument ('-I -B "'+$dest+'\guard.py"') -WorkingDirectory $dest
$user=[Security.Principal.WindowsIdentity]::GetCurrent().Name
$trigger=New-ScheduledTaskTrigger -AtLogOn -User $user
$principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest
$settings=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null
if (!$Seed) { Start-ScheduledTask -TaskName $name }

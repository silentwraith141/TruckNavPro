# Turns the TruckNav Pro background helper's features on or off.
#   -TruckNav on|off   start/stop TruckNav Pro with the game
#   -Moza on|off       start/close MOZA Pit House with the game
#   -SimHub on|off     start/close SimHub with the game (2.13.8)
# The helper runs as a scheduled task at sign-in with full rights, so it can start and close
# MOZA Pit House without a Windows permission prompt every time. Setting that up needs
# administrator permission once (Windows asks).
param([ValidateSet('on', 'off', '')][string]$TruckNav = '', [ValidateSet('on', 'off', '')][string]$Moza = '', [string]$MozaPath = '', [ValidateSet('on', 'off', '')][string]$SimHub = '', [string]$SimHubPath = '', [switch]$Elevated)
$ErrorActionPreference = 'Stop'

$root    = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$watcher = Join-Path $root 'server\autostart-watcher.ps1'
$home2   = Join-Path $env:LOCALAPPDATA 'TruckNavPro'
$cfgPath = Join-Path $home2 'settings.json'
$task    = 'TruckNav Pro helper'
New-Item -ItemType Directory -Path $home2 -Force | Out-Null

# ---- settings
$cfg = [ordered]@{ trucknav = $false; moza = $false; mozaPath = ''; mozaClose = $true; simhub = $false; simhubPath = ''; simhubClose = $true; watcher = $false }
if (Test-Path $cfgPath) { try { $j = Get-Content $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json; foreach ($p in $j.PSObject.Properties) { $cfg[$p.Name] = $p.Value } } catch {} }
# older versions: a Startup-folder shortcut meant "autostart on"
$oldLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'TruckNav Pro autostart.lnk'
if ((Test-Path $oldLink) -and -not (Test-Path $cfgPath)) { $cfg.trucknav = $true }

. (Join-Path $PSScriptRoot 'find-pithouse.ps1')   # Find-PitHouse: the app, never its installer
. (Join-Path $PSScriptRoot 'find-simhub.ps1')     # Find-SimHub: SimHubWPF.exe

# ---- needs admin (for the scheduled task with full rights): ask Windows once, then continue there
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  # find Pit House here (so any question is asked in this window), then hand over
  if ($Moza -eq 'on' -and -not $MozaPath) {
    $MozaPath = Find-PitHouse
    if (-not $MozaPath) {
      Write-Host "Couldn't find MOZA Pit House automatically."
      Write-Host 'Right-click the MOZA Pit House shortcut > Open file location, click the address bar, copy it,'
      $dir = (Read-Host 'and paste the folder here (or the full path to the .exe)').Trim('"', ' ')
      if (Test-Path -LiteralPath $dir -PathType Container) { $MozaPath = Get-ChildItem -LiteralPath $dir -Filter '*.exe' | Where-Object { Test-PitHouseExe $_.FullName } | Select-Object -First 1 -ExpandProperty FullName }
      elseif (Test-PitHouseExe $dir) { $MozaPath = $dir }
      if (-not $MozaPath) { Write-Host '[!] No MOZA Pit House program found there. Nothing changed.'; exit 1 }
    }
  }
  if ($SimHub -eq 'on' -and -not $SimHubPath) {
    $SimHubPath = Find-SimHub
    if (-not $SimHubPath) {
      Write-Host "Couldn't find SimHub automatically."
      Write-Host 'Right-click the SimHub shortcut > Open file location, click the address bar, copy it,'
      $dir = (Read-Host 'and paste the folder here (or the full path to SimHubWPF.exe)').Trim('"', ' ')
      if (Test-Path -LiteralPath $dir -PathType Container) { $f = Join-Path $dir 'SimHubWPF.exe'; if (Test-SimHubExe $f) { $SimHubPath = $f } }
      elseif (Test-SimHubExe $dir) { $SimHubPath = $dir }
      if (-not $SimHubPath) { Write-Host '[!] No SimHub program (SimHubWPF.exe) found there. Nothing changed.'; exit 1 }
    }
  }
  Write-Host 'Windows will ask for permission (this is needed once, to set up the background helper)...'
  $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Elevated')
  if ($TruckNav) { $a += @('-TruckNav', $TruckNav) }
  if ($Moza) { $a += @('-Moza', $Moza) }
  if ($MozaPath) { $a += @('-MozaPath', "`"$MozaPath`"") }
  if ($SimHub) { $a += @('-SimHub', $SimHub) }
  if ($SimHubPath) { $a += @('-SimHubPath', "`"$SimHubPath`"") }
  try { $p = Start-Process powershell -Verb RunAs -ArgumentList $a -Wait -PassThru } catch { Write-Host '[!] Permission was not given. Nothing changed.'; exit 1 }
  if (Test-Path $cfgPath) { $r = Get-Content $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json } else { $r = $null }
  Write-Host ''
  if ($r) {
    Write-Host ("Start TruckNav Pro with the game:   " + $(if ($r.trucknav) { 'ON' } else { 'off' }))
    Write-Host ("Start MOZA Pit House with the game: " + $(if ($r.moza) { "ON  ($($r.mozaPath))" } else { 'off' }))
    Write-Host ("Start SimHub with the game:         " + $(if ($r.simhub) { "ON  ($($r.simhubPath))" } else { 'off' }))
  }
  exit $p.ExitCode
}

# ---- (running with admin rights from here)
if ($TruckNav) { $cfg.trucknav = ($TruckNav -eq 'on') }
if ($Moza -eq 'on') {
  if (-not $MozaPath) { $MozaPath = Find-PitHouse }
  if (-not $MozaPath) { Write-Host '[!] MOZA Pit House not found.'; if ($Elevated) { Start-Sleep 4 }; exit 1 }
  $cfg.moza = $true; $cfg.mozaPath = $MozaPath
}
elseif ($Moza -eq 'off') { $cfg.moza = $false }
if ($SimHub -eq 'on') {
  if (-not $SimHubPath) { $SimHubPath = Find-SimHub }
  if (-not $SimHubPath) { Write-Host '[!] SimHub not found.'; if ($Elevated) { Start-Sleep 4 }; exit 1 }
  $cfg.simhub = $true; $cfg.simhubPath = $SimHubPath
}
elseif ($SimHub -eq 'off') { $cfg.simhub = $false }

# stop the running helper (old Startup-folder version or task) before changing it
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*autostart-watcher.ps1*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Remove-Item $oldLink -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue

$cfg.watcher = [bool]($cfg.trucknav -or $cfg.moza -or $cfg.simhub)
if ($cfg.watcher) {
  $action  = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$watcher`"" -WorkingDirectory $root
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
  $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Highest
  Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Starts TruckNav Pro, MOZA Pit House and/or SimHub while ATS or ETS2 is running' | Out-Null
  Start-ScheduledTask -TaskName $task
}
($cfg | ConvertTo-Json) | Set-Content -Path $cfgPath -Encoding UTF8

Write-Host ("Start TruckNav Pro with the game:   " + $(if ($cfg.trucknav) { 'ON' } else { 'off' }))
Write-Host ("Start MOZA Pit House with the game: " + $(if ($cfg.moza) { "ON  ($($cfg.mozaPath))" } else { 'off' }))
Write-Host ("Start SimHub with the game:         " + $(if ($cfg.simhub) { "ON  ($($cfg.simhubPath))" } else { 'off' }))
if ($cfg.watcher) { Write-Host 'The helper is running now and starts with Windows. It stops what it started about a minute after you quit the game.' }
else { Write-Host 'Background helper removed.' }
if ($Elevated) { Start-Sleep -Seconds 3 }

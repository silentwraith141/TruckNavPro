# Installs the two game plugins TruckNav Pro uses into bin\win_x64\plugins of every
# ATS / ETS2 install found in your Steam libraries:
#   scs-telemetry.dll  truck position, speed, job...   (RenCloud scs-sdk-plugin, MIT; downloaded from
#                      its GitHub releases if you don't have it yet; an existing copy is kept)
#   rignav_gps.dll     the route you set on the in-game map (included in this folder)
# -Remove takes rignav_gps.dll out again (scs-telemetry.dll stays: other apps use it too).
param([switch]$Remove, [string]$GameDir)
$ErrorActionPreference = 'Stop'
$gps = Join-Path $PSScriptRoot '..\plugin\rignav_gps.dll'
$telemetryReleases = 'https://api.github.com/repos/RenCloud/scs-sdk-plugin/releases/latest'
$telemetryPage = 'https://github.com/RenCloud/scs-sdk-plugin/releases'

function Find-Games {
  if ($GameDir) { return @($GameDir -split '\|' | Where-Object { $_ }) }   # one folder, or several separated by |
  $found = @(); $steam = $null
  foreach ($k in 'HKCU:\Software\Valve\Steam', 'HKLM:\SOFTWARE\WOW6432Node\Valve\Steam', 'HKLM:\SOFTWARE\Valve\Steam') {
    try { $p = Get-ItemProperty -Path $k -ErrorAction Stop; if ($p.SteamPath) { $steam = $p.SteamPath; break }; if ($p.InstallPath) { $steam = $p.InstallPath; break } } catch {}
  }
  $libs = @()
  if ($steam) {
    $libs += $steam
    $vdf = Join-Path $steam 'steamapps\libraryfolders.vdf'
    if (Test-Path -LiteralPath $vdf) { foreach ($m in [regex]::Matches((Get-Content -LiteralPath $vdf -Raw -Encoding UTF8), '"path"\s+"([^"]+)"')) { $libs += $m.Groups[1].Value -replace '\\\\', '\' } }
  }
  $libs += 'C:\Program Files (x86)\Steam'
  foreach ($lib in ($libs | Select-Object -Unique)) {
    foreach ($g in 'American Truck Simulator', 'Euro Truck Simulator 2') {
      $d = "$($lib.TrimEnd('\'))\steamapps\common\$g"   # plain join: Join-Path fails for drive letters this PC doesn't have
      try { if (Test-Path -LiteralPath "$d\bin\win_x64") { $found += (Resolve-Path -LiteralPath $d).Path } } catch {}
    }
  }
  return $found | Select-Object -Unique
}

function Test-Writable($dir) {
  try { New-Item -ItemType Directory -Path $dir -Force | Out-Null; $f = Join-Path $dir ('.tnp-' + [guid]::NewGuid()); [IO.File]::WriteAllText($f, 'x'); Remove-Item $f -Force; return $true } catch { return $false }
}

# Download the newest scs-telemetry.dll (64-bit) once; returns its path or $null.
$script:telemetryDll = $null
function Get-TelemetryDll {
  if ($script:telemetryDll) { return $script:telemetryDll }
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Write-Host 'Downloading the telemetry plugin (scs-telemetry.dll) from GitHub...'
    $rel = Invoke-RestMethod -Uri $telemetryReleases -UseBasicParsing -Headers @{ 'User-Agent' = 'TruckNavPro' }
    $asset = $rel.assets | Where-Object { $_.name -match '\.(zip|dll)$' } | Select-Object -First 1
    if (-not $asset) { throw 'no download in the latest release' }
    $tmp = Join-Path $env:TEMP ('tnp-telemetry-' + [guid]::NewGuid())
    New-Item -ItemType Directory -Path $tmp | Out-Null
    $file = Join-Path $tmp $asset.name
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $file -UseBasicParsing -Headers @{ 'User-Agent' = 'TruckNavPro' }
    if ($file -like '*.zip') { $ProgressPreference = 'SilentlyContinue'; Expand-Archive -LiteralPath $file -DestinationPath (Join-Path $tmp 'x') -Force }
    $dlls = @(Get-ChildItem -LiteralPath $tmp -Recurse -Filter 'scs-telemetry.dll')
    $pick = $dlls | Where-Object { $_.FullName -match 'win_?x64|x64|64' } | Select-Object -First 1
    if (-not $pick) { $pick = $dlls | Select-Object -First 1 }
    if (-not $pick) { throw 'scs-telemetry.dll not found in the download' }
    Write-Host "  got $($rel.tag_name)"
    $script:telemetryDll = $pick.FullName
    return $script:telemetryDll
  } catch {
    Write-Host "[!] Could not download it automatically ($($_.Exception.Message))."
    Write-Host "    Get it by hand: $telemetryPage  (download the release, copy the 64-bit scs-telemetry.dll"
    Write-Host '    into <game folder>\bin\win_x64\plugins\)'
    return $null
  }
}

$games = @(Find-Games)
if (-not $games.Count) {
  Write-Host 'Could not find ATS or ETS2 in your Steam libraries.'
  Write-Host 'Copy plugin\rignav_gps.dll (and scs-telemetry.dll) by hand into:  <game folder>\bin\win_x64\plugins\'
  exit 1
}
if (-not $Remove -and -not (Test-Path $gps)) { Write-Host "Missing $gps"; exit 1 }
if (Get-Process -Name 'amtrucks', 'eurotrucks2' -ErrorAction SilentlyContinue) { Write-Host '[!] Close ATS / ETS2 first, then run this again.'; exit 1 }

# Steam games usually live in Program Files: ask Windows for permission once if needed
$isAdmin = $false; try { $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) } catch {}
if (-not $isAdmin -and ($games | Where-Object { -not (Test-Writable (Join-Path $_ 'bin\win_x64\plugins')) })) {
  Write-Host 'The game folder needs administrator rights - Windows will ask for permission...'
  $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
  if ($Remove) { $a += '-Remove' }
  if ($GameDir) { $a += @('-GameDir', "`"$GameDir`"") }
  try { Start-Process powershell -Verb RunAs -ArgumentList ($a + @('-NoExit')) -Wait } catch { Write-Host '[!] Permission was not given. Nothing changed.'; exit 1 }
  exit 0
}

foreach ($g in $games) {
  $plugins = Join-Path $g 'bin\win_x64\plugins'
  $name = Split-Path $g -Leaf
  New-Item -ItemType Directory -Path $plugins -Force | Out-Null
  $target = Join-Path $plugins 'rignav_gps.dll'
  if ($Remove) {
    if (Test-Path $target) { Remove-Item $target -Force; Write-Host "$name : GPS plugin removed" } else { Write-Host "$name : GPS plugin was not installed" }
    continue
  }
  # 1. telemetry plugin
  $tel = Join-Path $plugins 'scs-telemetry.dll'
  if (Test-Path $tel) { Write-Host "$name : telemetry plugin already installed (kept)" }
  else {
    $src = Get-TelemetryDll
    if ($src) { Copy-Item $src $tel -Force; Unblock-File $tel -ErrorAction SilentlyContinue; Write-Host "$name : telemetry plugin installed" }
  }
  # 2. GPS plugin
  Copy-Item $gps $target -Force
  Unblock-File $target -ErrorAction SilentlyContinue
  Write-Host "$name : GPS plugin installed"
}
if (-not $Remove) {
  Write-Host ''
  Write-Host 'Done. Start the game; when it says it found SDK plugins ("Advanced SDK features"), click OK.'
  Write-Host 'That message shows every time you start the game while plugins are installed - that is normal.'
}

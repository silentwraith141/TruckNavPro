# Opens the TruckNav Pro Setup window: starts the setup engine with admin rights (Windows asks once)
# and shows setup\ui.html in its own Microsoft Edge window (or your default browser).
$ErrorActionPreference = 'SilentlyContinue'
$url = 'http://127.0.0.1:8099/'
function Test-Up { try { (New-Object Net.WebClient).DownloadString($url + 'api/ping') | Out-Null; return $true } catch { return $false } }

# a Setup window from another (older or newer) copy may still be open: if it isn't busy, swap it for this one
try {
  $ping = (New-Object Net.WebClient).DownloadString($url + 'api/ping') | ConvertFrom-Json
  $here = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
  if ($ping -and $ping.pkg -ne $here -and -not $ping.busy) {
    Write-Host 'Closing the Setup window that was already open (from another copy of TruckNav Pro)...'
    try { (New-Object Net.WebClient).UploadString($url + 'api/quit', 'POST', '{}') | Out-Null } catch {}
    for ($i = 0; $i -lt 40 -and (Test-Up); $i++) { Start-Sleep -Milliseconds 250 }
  }
} catch {}

if (-not (Test-Up)) {
  Write-Host 'Starting TruckNav Pro Setup... (click Yes when Windows asks for permission)'
  try {
    Start-Process powershell -Verb RunAs -WindowStyle Hidden -ErrorAction Stop -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSScriptRoot\setup.ps1`"")
  } catch {
    Write-Host ''
    Write-Host 'Setup needs administrator permission to install the tools and game plugins.'
    Write-Host 'Run "TruckNav Pro Setup" again and click Yes.'
    Read-Host 'Press Enter to close'
    exit 1
  }
  for ($i = 0; $i -lt 80 -and -not (Test-Up); $i++) { Start-Sleep -Milliseconds 250 }
  if (-not (Test-Up)) {
    Write-Host "Setup didn't start. Details: $env:LOCALAPPDATA\TruckNavPro\setup.log"
    Read-Host 'Press Enter to close'
    exit 1
  }
}
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if ($edge) { Start-Process $edge -ArgumentList "--app=$url", '--window-size=1000,880' } else { Start-Process $url }

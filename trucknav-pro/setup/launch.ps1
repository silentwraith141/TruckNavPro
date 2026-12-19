# Opens the TruckNav Pro Setup window: starts the setup engine with admin rights (Windows asks once)
# and shows setup\ui.html in its own Microsoft Edge window (or your default browser).
$ErrorActionPreference = 'SilentlyContinue'
$url = 'http://127.0.0.1:8099/'
# short time limits: a Setup engine that is stuck must not make this window wait (the default is 100 s per try)
function Get-Url($path, $method = 'GET', $sec = 3) {
  $rq = [Net.HttpWebRequest]::Create($url + $path); $rq.Timeout = $sec * 1000; $rq.ReadWriteTimeout = $sec * 1000; $rq.Proxy = $null; $rq.Method = $method
  if ($method -eq 'POST') { $b = [Text.Encoding]::UTF8.GetBytes('{}'); $rq.ContentLength = $b.Length; $st = $rq.GetRequestStream(); $st.Write($b, 0, $b.Length); $st.Close() }
  $rs = $rq.GetResponse(); try { return (New-Object IO.StreamReader($rs.GetResponseStream())).ReadToEnd() } finally { $rs.Close() }
}
function Test-Up { try { Get-Url 'api/ping' | Out-Null; return $true } catch { return $false } }

# a Setup window from another (older or newer) copy may still be open: if it isn't busy, swap it for this one
try {
  $ping = (Get-Url 'api/ping') | ConvertFrom-Json
  $here = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
  if ($ping -and $ping.pkg -ne $here -and -not $ping.busy) {
    Write-Host 'Closing the Setup window that was already open (from another copy of TruckNav Pro)...'
    try { Get-Url 'api/quit' 'POST' | Out-Null } catch {}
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
  # the first start on a PC can be slow (antivirus scanning the new files): wait up to about a minute
  for ($i = 0; $i -lt 120 -and -not (Test-Up); $i++) { Start-Sleep -Milliseconds 500 }
  if (-not (Test-Up)) {
    Write-Host "Setup didn't start. Details: $env:LOCALAPPDATA\TruckNavPro\setup.log"
    Read-Host 'Press Enter to close'
    exit 1
  }
}
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if ($edge) { Start-Process $edge -ArgumentList "--app=$url", '--window-size=1000,880' } else { Start-Process $url }

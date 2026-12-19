# TruckNav Pro step 0: checks for (and offers to install) the free tools the map setup needs:
#   Git, Node.js LTS (20 or newer), Python 3, and Visual Studio Build Tools with the C++ workload.
# Installs use winget, which is built into Windows 10/11 (the "App Installer" from the Microsoft Store).
$ErrorActionPreference = 'Continue'

function Has-Cmd($n) { return [bool](Get-Command $n -ErrorAction SilentlyContinue) }
function Test-Node {
  if (-not (Has-Cmd 'node')) { return 'missing' }
  $v = (& node -v) -replace '^v', ''
  if ([int]($v.Split('.')[0]) -lt 20) { return "too old ($v)" }
  return "ok ($v)"
}
function Test-Python {
  foreach ($c in @(@('py', '-3', '--version'), @('python', '--version'), @('python3', '--version'))) {
    if (-not (Has-Cmd $c[0])) { continue }
    try { $out = & $c[0] $c[1..($c.Count - 1)] 2>&1 | Out-String; if ($LASTEXITCODE -eq 0 -and $out -match 'Python 3') { return "ok ($($out.Trim()))" } } catch {}
  }
  return 'missing'
}
function Test-VS {
  $pf86 = if (${env:ProgramFiles(x86)}) { ${env:ProgramFiles(x86)} } else { 'C:\Program Files (x86)' }
  $vswhere = "$pf86\Microsoft Visual Studio\Installer\vswhere.exe"
  if (-not (Test-Path $vswhere)) { return 'missing' }
  $p = & $vswhere -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null | Select-Object -First 1
  if ($p) { return "ok ($p)" }
  return 'missing (Visual Studio is installed, but without the C++ tools)'
}

$checks = [ordered]@{
  'Git'                       = { if (Has-Cmd 'git') { 'ok' } else { 'missing' } }
  'Node.js 20+'               = { Test-Node }
  'Python 3'                  = { Test-Python }
  'Visual Studio C++ tools'   = { Test-VS }
}
$winget = @{
  'Git'                     = @('install', '--id', 'Git.Git', '-e', '--source', 'winget')
  'Node.js 20+'             = @('install', '--id', 'OpenJS.NodeJS.LTS', '-e', '--source', 'winget')
  'Python 3'                = @('install', '--id', 'Python.Python.3.12', '-e', '--source', 'winget')
  'Visual Studio C++ tools' = @('install', '--id', 'Microsoft.VisualStudio.2022.BuildTools', '-e', '--source', 'winget', '--override', '--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended')
}
$links = @{
  'Git'                     = 'https://git-scm.com/download/win  (default options are fine)'
  'Node.js 20+'             = 'https://nodejs.org  (the LTS version)'
  'Python 3'                = 'https://www.python.org/downloads/  (tick "Add python.exe to PATH")'
  'Visual Studio C++ tools' = 'https://visualstudio.microsoft.com/visual-cpp-build-tools/  (tick "Desktop development with C++")'
}

function Show-Status {
  $missing = @()
  Write-Host ''
  foreach ($k in $checks.Keys) {
    $s = & $checks[$k]
    $ok = $s -like 'ok*'
    Write-Host ('  {0,-26} {1}' -f $k, $s) -ForegroundColor $(if ($ok) { 'Green' } else { 'Yellow' })
    if (-not $ok) { $missing += $k }
  }
  Write-Host ''
  return , $missing
}

Write-Host 'TruckNav Pro - checking the tools the map setup needs...'
$missing = Show-Status
if (-not $missing.Count) { Write-Host 'Everything is installed. Next: run 1-setup-unpacker.bat' -ForegroundColor Green; exit 0 }

if (-not (Has-Cmd 'winget')) {
  Write-Host 'winget (the Windows "App Installer") is not available, so please install these yourself:'
  foreach ($k in $missing) { Write-Host "  - $k : $($links[$k])" }
  Write-Host ''
  Write-Host 'Then run this file again to check.'
  exit 1
}

Write-Host "Missing: $($missing -join ', ')"
Write-Host 'They are free. This can install them now with winget (Windows may ask for permission for each one).'
Write-Host 'The Visual Studio C++ tools are a large download (about 2-6 GB) and can take 10-20 minutes.'
$ans = Read-Host 'Install them now? (Y/N)'
if ($ans -notmatch '^[Yy]') {
  Write-Host 'OK. You can install them yourself:'
  foreach ($k in $missing) { Write-Host "  - $k : $($links[$k])" }
  exit 1
}

foreach ($k in $missing) {
  Write-Host ''
  Write-Host "=== Installing $k ===" -ForegroundColor Cyan
  $a = $winget[$k] + @('--accept-package-agreements', '--accept-source-agreements')
  & winget @a
  if ($LASTEXITCODE -ne 0) { Write-Host "[!] winget reported a problem installing $k (code $LASTEXITCODE). If it says it is already installed, that's fine." -ForegroundColor Yellow }
}

Write-Host ''
Write-Host '============================================================'
Write-Host ' Done installing. IMPORTANT: close this window now, then'
Write-Host ' run 0-install-prerequisites.bat once more to check that'
Write-Host ' everything shows "ok" (Windows only sees newly installed'
Write-Host ' programs in a new window). If anything still says missing,'
Write-Host ' restart the PC and check again.'
Write-Host '============================================================'

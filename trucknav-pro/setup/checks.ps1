# TruckNav Pro Setup: checks of this PC (tools, games, MOZA Pit House).
# Dot-sourced by setup.ps1, and also run in a background runspace so the setup window never waits on them.
# Nothing here may hang: programs run with a time limit, and only local drives that are ready are searched
# (a disconnected network drive or an empty DVD drive can otherwise stall Windows for 20-30 s per path).
# Uses these variables from the caller: $Test, $IsWin, $TempDir, $HomeDir, $SetupLog.

function Note($m) { try { Add-Content -Path $SetupLog -Value ("{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $m) } catch {} }
function Has-Cmd($n) { return [bool](Get-Command $n -ErrorAction SilentlyContinue) }

function Refresh-Path {
  if (-not $IsWin) { return }
  $m = [Environment]::GetEnvironmentVariable('Path', 'Machine'); $u = [Environment]::GetEnvironmentVariable('Path', 'User')
  if (-not $script:BasePath) { $script:BasePath = $env:Path }
  # machine + user PATH (picks up tools installed a moment ago) + what we started with, without duplicates
  $seen = @{}; $parts = @()
  foreach ($p in (($m, $u, $script:BasePath) -join ';').Split(';')) { $k = $p.Trim().TrimEnd('\').ToLower(); if ($k -and -not $seen.ContainsKey($k)) { $seen[$k] = 1; $parts += $p.Trim() } }
  $env:Path = $parts -join ';'
}

# The output of a finished program. A program can exit while something it started still holds its output open
# (the Microsoft Store "python" shortcut, launchers): reading to the end would then wait forever, so wait at most 2 s.
function Get-QuickOut($o, $e) {
  $txt = ''
  foreach ($t in $o, $e) { try { if ($t -and $t.Wait(2000)) { $txt += $t.Result } } catch {} }
  return $txt.Trim()
}
# Run a program and collect its output, but never wait longer than $sec seconds.
function Run-Quick($exe, $argStr, $sec = 8) {
  try {
    $psi = New-Object Diagnostics.ProcessStartInfo
    $psi.FileName = $exe; $psi.Arguments = $argStr; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
    $p = [Diagnostics.Process]::Start($psi)
    $o = $p.StandardOutput.ReadToEndAsync(); $e = $p.StandardError.ReadToEndAsync()
    if (-not $p.WaitForExit($sec * 1000)) { try { $p.Kill() } catch {}; Note "check: $exe $argStr took longer than $sec s - skipped"; return @{ ok = $false; out = ''; timeout = $true } }
    return @{ ok = ($p.ExitCode -eq 0); out = (Get-QuickOut $o $e); code = $p.ExitCode }
  } catch { return @{ ok = $false; out = $_.Exception.Message } }
}
# Same, but start now and collect later, so several programs can be asked at the same time.
function Start-Quick($exe, $argStr) {
  try {
    $psi = New-Object Diagnostics.ProcessStartInfo
    $psi.FileName = $exe; $psi.Arguments = $argStr; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
    $p = [Diagnostics.Process]::Start($psi)
    return @{ p = $p; o = $p.StandardOutput.ReadToEndAsync(); e = $p.StandardError.ReadToEndAsync(); exe = $exe; arg = $argStr }
  } catch { return @{ p = $null; err = $_.Exception.Message } }
}
function Finish-Quick($h, $until) {
  if (-not $h -or -not $h.p) { return @{ ok = $false; out = $(if ($h) { $h.err } else { '' }) } }
  $ms = [math]::Max(0, [int]($until - (Get-Date)).TotalMilliseconds)
  if (-not $h.p.WaitForExit($ms)) { try { $h.p.Kill() } catch {}; Note "check: $($h.exe) $($h.arg) took too long - skipped"; return @{ ok = $false; out = ''; timeout = $true } }
  try { return @{ ok = ($h.p.ExitCode -eq 0); out = (Get-QuickOut $h.o $h.e); code = $h.p.ExitCode } } catch { return @{ ok = $false; out = $_.Exception.Message } }
}
# Full path of a program on PATH. Programs are always run with a time limit (Run-Quick), so the Microsoft Store
# "python" shortcut can't stall Setup; -NoStore skips WindowsApps where only real installs count.
function Find-Exe($name, [switch]$NoStore) {
  foreach ($c in @(Get-Command $name -All -CommandType Application -ErrorAction SilentlyContinue)) {
    if ($c.Source -and (-not $NoStore -or $c.Source -notmatch '\\WindowsApps\\')) { return $c.Source }
  }
  return $null
}

function Get-Tools {
  Refresh-Path
  $t = @()
  if ($Test) {
    if ($env:TNP_TEST_SLOW) { Start-Sleep -Seconds ([int]$env:TNP_TEST_SLOW) }   # test: pretend this PC is slow to check
    $f = Join-Path $TempDir 'tnp-test-tools.txt'; $have = if (Test-Path $f) { (Get-Content $f -Raw) } else { 'git node python vs' }
    foreach ($n in 'git', 'node', 'python', 'vs') { $t += [ordered]@{ id = $n; ok = ($have -match $n); detail = $(if ($have -match $n) { 'ok' } else { 'missing' }) } }
    return , $t
  }
  # ask node, python and Visual Studio's locator at the same time (each can be slow on a cold PC)
  $git = [bool](Find-Exe 'git' -NoStore)
  $node = Find-Exe 'node' -NoStore; $hn = $(if ($node) { Start-Quick $node '-v' } else { $null })
  $hp = @(); foreach ($c in @(@('py', '-3 --version'), @('python', '--version'), @('python3', '--version'))) { $exe = Find-Exe $c[0]; if ($exe) { $hp += , (Start-Quick $exe $c[1]) } }
  $pf86 = if (${env:ProgramFiles(x86)}) { ${env:ProgramFiles(x86)} } else { 'C:\Program Files (x86)' }
  $vw = "$pf86\Microsoft Visual Studio\Installer\vswhere.exe"
  $hv = $(if (Test-Path -LiteralPath $vw) { Start-Quick $vw '-products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath' } else { $null })
  $until = (Get-Date).AddSeconds(15)
  $t += [ordered]@{ id = 'git'; ok = $git; detail = $(if ($git) { 'ok' } else { 'missing' }) }
  $nodeOk = $false; $nd = 'missing'
  if ($hn) { $r = Finish-Quick $hn $until; if ($r.out -match 'v?(\d+)\.(\d+)') { $nodeOk = ([int]$Matches[1] -ge 20); $nd = $(if ($nodeOk) { $r.out } else { "$($r.out) (too old)" }) } else { $nd = "found, but didn't answer" } }
  $t += [ordered]@{ id = 'node'; ok = $nodeOk; detail = $nd }
  $py = $false; $pd = 'missing'
  foreach ($h in $hp) { $r = Finish-Quick $h $until; if (-not $py -and $r.ok -and $r.out -match 'Python 3') { $py = $true; $pd = $r.out } }
  $t += [ordered]@{ id = 'python'; ok = $py; detail = $pd }
  $vs = $false; $vd = 'missing'
  if ($hv) { $r = Finish-Quick $hv $until; if ($r.ok -and $r.out) { $vs = $true; $vd = 'ok' } elseif ($r.timeout) { $vd = "couldn't check (took too long)" } else { $vd = 'installed without the C++ tools' } }
  $t += [ordered]@{ id = 'vs'; ok = $vs; detail = $vd }
  return , $t
}

# Local drives that are ready (no network, DVD or disconnected drives: those can stall for a long time).
function Get-LocalDrives {
  $d = @()
  try { foreach ($x in [IO.DriveInfo]::GetDrives()) { if (($x.DriveType -eq 'Fixed' -or $x.DriveType -eq 'Removable') -and $x.IsReady) { $d += $x.Name.TrimEnd('\') } } } catch {}
  return , $d
}
function Test-LocalPath($p) {
  # only touch paths on local, ready drives
  if ($p -match '^([A-Za-z]:)') { if ($script:LocalDrives -notcontains $Matches[1].ToUpper()) { return $false } }
  elseif ($p -like '\\*') { return $false }   # network share
  try { return (Test-Path -LiteralPath $p) } catch { return $false }
}

function Find-Games {
  $out = @()
  if ($Test) {
    foreach ($g in @(@('ats', 'American Truck Simulator'), @('ets2', 'Euro Truck Simulator 2'))) {
      $d = Join-Path $TempDir "tnp-test-games/$($g[1])"
      $out += [ordered]@{ id = $g[0]; name = $g[1]; dir = $(if (Test-Path $d) { $d } else { $null }) }
    }
    return , $out
  }
  $script:LocalDrives = @((Get-LocalDrives) | ForEach-Object { $_.ToUpper() })
  $libs = @()
  foreach ($k in 'HKCU:\Software\Valve\Steam', 'HKLM:\SOFTWARE\WOW6432Node\Valve\Steam', 'HKLM:\SOFTWARE\Valve\Steam') {
    try { $p = Get-ItemProperty -Path $k -ErrorAction Stop; foreach ($v in $p.SteamPath, $p.InstallPath) { if ($v) { $libs += ($v -replace '/', '\') } } } catch {}
  }
  foreach ($s in @($libs)) {
    $vdf = "$($s.TrimEnd('\'))\steamapps\libraryfolders.vdf"
    if (Test-LocalPath $vdf) { try { foreach ($m in [regex]::Matches((Get-Content -LiteralPath $vdf -Raw -Encoding UTF8), '"path"\s+"([^"]+)"')) { $libs += $m.Groups[1].Value -replace '\\\\', '\' } } catch {} }
  }
  # common places, but only on this PC's local drives
  foreach ($dr in $script:LocalDrives) { $libs += "$dr\Program Files (x86)\Steam", "$dr\Program Files\Steam", "$dr\SteamLibrary", "$dr\Steam", "$dr\Games\Steam", "$dr\Games\SteamLibrary" }
  $libs = @($libs | Where-Object { $_ } | Select-Object -Unique)
  foreach ($g in @(@('ats', 'American Truck Simulator'), @('ets2', 'Euro Truck Simulator 2'))) {
    $dir = $null
    foreach ($lib in $libs) {
      $d = "$($lib.TrimEnd('\'))\steamapps\common\$($g[1])"
      if (Test-LocalPath "$d\base.scs") { try { $dir = (Resolve-Path -LiteralPath $d).Path } catch { $dir = $d }; break }
    }
    $out += [ordered]@{ id = $g[0]; name = $g[1]; dir = $dir }
  }
  return , $out
}

function Test-GameFolder($path) {
  if (-not $path) { return $null }
  $path = ([string]$path).Trim('"', ' ').TrimEnd('\', '/')
  try { if (Test-Path -LiteralPath (Join-Path $path 'base.scs')) { return (Resolve-Path -LiteralPath $path).Path } } catch {}
  # also accept the bin\win_x64 folder or the exe's folder
  foreach ($up in @((Split-Path $path -Parent), (Split-Path (Split-Path $path -Parent) -Parent))) { try { if ($up -and (Test-Path -LiteralPath (Join-Path $up 'base.scs'))) { return (Resolve-Path -LiteralPath $up).Path } } catch {} }
  return $null
}

# games found automatically ($found, or search now), plus folders typed in Setup (remembered in install.json)
function Get-AllGames($extra, $found) {
  $games = @()
  $src = if ($found) { $found } else { Find-Games }
  foreach ($g in $src) { $games += [ordered]@{ id = $g.id; name = $g.name; dir = $g.dir } }   # copies: don't change the remembered list
  $saved = $null; try { $saved = (Get-Content -LiteralPath (Join-Path $HomeDir 'install.json') -Raw -Encoding UTF8) -replace '^\uFEFF', '' | ConvertFrom-Json } catch {}
  foreach ($g in $games) {
    if ($g.dir) { continue }
    $cand = $null
    if ($extra -and $extra.($g.id)) { $cand = $extra.($g.id) } elseif ($saved -and $saved.gameDirs -and $saved.gameDirs.($g.id)) { $cand = $saved.gameDirs.($g.id) }
    $ok = Test-GameFolder $cand
    if ($ok) { $g.dir = $ok; $g.manual = $true }
  }
  return , $games
}

function Find-PitHouse {
  if ($Test) { $f = Join-Path $TempDir 'tnp-test-pithouse.exe'; if (Test-Path $f) { return $f }; return $null }
  $shared = Join-Path $PSScriptRoot '..\server\find-pithouse.ps1'
  if (-not (Get-Command Find-PitHouseApp -ErrorAction SilentlyContinue) -and (Test-Path -LiteralPath $shared)) {
    $code = (Get-Content -LiteralPath $shared -Raw) -replace 'function Find-PitHouse \{', 'function Find-PitHouseApp {'
    . ([scriptblock]::Create($code))
  }
  if (Get-Command Find-PitHouseApp -ErrorAction SilentlyContinue) { return Find-PitHouseApp }
  return $null
}

function Find-SimHub {
  if ($Test) { $f = Join-Path $TempDir 'tnp-test-simhub.exe'; if (Test-Path $f) { return $f }; return $null }
  $shared = Join-Path $PSScriptRoot '..\server\find-simhub.ps1'
  if (-not (Get-Command Find-SimHubApp -ErrorAction SilentlyContinue) -and (Test-Path -LiteralPath $shared)) {
    $code = (Get-Content -LiteralPath $shared -Raw) -replace 'function Find-SimHub \{', 'function Find-SimHubApp {'
    . ([scriptblock]::Create($code))
  }
  if (Get-Command Find-SimHubApp -ErrorAction SilentlyContinue) { return Find-SimHubApp }
  return $null
}

# Everything slow in one go; fills $sync as it goes so the window can show progress.
function Invoke-SlowChecks($sync) {
  $t0 = Get-Date
  $sync.current = 'looking for the tools'; $a = Get-Date
  try { $sync.tools = Get-Tools } catch { $sync.tools = @(); $sync.errors += "tools: $($_.Exception.Message)" }
  Note ("check: tools {0:N1} s" -f ((Get-Date) - $a).TotalSeconds)
  $sync.current = 'looking for your games'; $a = Get-Date
  try { $sync.games = Find-Games } catch { $sync.games = $null; $sync.errors += "games: $($_.Exception.Message)" }
  Note ("check: games {0:N1} s" -f ((Get-Date) - $a).TotalSeconds)
  $sync.current = 'looking for MOZA Pit House'; $a = Get-Date
  try { $sync.pit = Find-PitHouse } catch { $sync.pit = $null; $sync.errors += "MOZA Pit House: $($_.Exception.Message)" }
  Note ("check: MOZA Pit House {0:N1} s" -f ((Get-Date) - $a).TotalSeconds)
  $sync.current = 'looking for SimHub'; $a = Get-Date
  try { $sync.simhub = Find-SimHub } catch { $sync.simhub = $null; $sync.errors += "SimHub: $($_.Exception.Message)" }
  Note ("check: SimHub {0:N1} s" -f ((Get-Date) - $a).TotalSeconds)
  $sync.winget = $(if ($Test) { $true } else { Has-Cmd 'winget' })   # winget is a Windows app alias: just see if it exists
  $sync.current = ''; $sync.at = Get-Date; $sync.done = $true
  Note ("check: all done in {0:N1} s" -f ((Get-Date) - $t0).TotalSeconds)
}

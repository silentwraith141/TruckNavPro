# TruckNav Pro Setup engine.
# Serves the setup window (setup\ui.html) on http://127.0.0.1:8099 and does the work:
# install (tools, unpacker, maps, plugins, helper, shortcuts), update (swap files and restart the
# server without closing the game) and uninstall. Started by "TruckNav Pro Setup.bat" with admin rights.
# Works in Windows PowerShell 5.1. TNP_SETUP_TEST=1 runs it with harmless stand-ins (for testing).
param([int]$Port = 8099)
$ErrorActionPreference = 'Stop'
$Test = [bool]$env:TNP_SETUP_TEST
$IsWin = ($env:OS -eq 'Windows_NT')
$SetupDir = $PSScriptRoot
$PkgDir = Split-Path -Parent $SetupDir
$AppPort = 8091
$HomeDir = if ($env:TRUCKNAV_HOME) { $env:TRUCKNAV_HOME } elseif ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'TruckNavPro' } else { Join-Path $HOME '.local/share/TruckNavPro' }
$TempDir = if ($env:TEMP) { $env:TEMP } else { [IO.Path]::GetTempPath() }
New-Item -ItemType Directory -Path $HomeDir -Force | Out-Null
$SetupLog = Join-Path $HomeDir 'setup.log'
# PC checks (tools, games, MOZA Pit House) live in checks.ps1 so they can also run in the background
. (Join-Path $SetupDir 'checks.ps1')

# ============================================================ helpers
# files are UTF-8: Windows PowerShell 5.1 would otherwise read them with the old Windows code page
function Read-Json($p) { if (Test-Path -LiteralPath $p) { try { return (Get-Content -LiteralPath $p -Raw -Encoding UTF8) -replace '^\uFEFF', '' | ConvertFrom-Json } catch {} }; return $null }
function Write-Json($p, $o) { ($o | ConvertTo-Json -Depth 6) | Set-Content -LiteralPath $p -Encoding UTF8 }
function Get-Version($dir) { $v = Read-Json (Join-Path $dir 'version.json'); if ($v) { return [string]$v.version }; if (Test-Path (Join-Path $dir 'start-trucknav.bat')) { return 'older' }; return $null }
function Compare-Version($a, $b) { # 1 if a newer than b
  if (-not $b -or $b -eq 'older') { return 1 }; if (-not $a -or $a -eq 'older') { return -1 }
  $x = [version]($a -replace '[^\d.].*$', ''); $y = [version]($b -replace '[^\d.].*$', ''); return $x.CompareTo($y)
}
function Get-InstallDir {
  $i = Read-Json (Join-Path $HomeDir 'install.json')
  if ($i -and $i.dir -and (Test-Path (Join-Path $i.dir 'server\server.mjs'))) { return [string]$i.dir }
  foreach ($d in @($(if ($IsWin) { 'C:\TruckNavPro' }), $PkgDir)) { if ($d -and (Test-Path (Join-Path $d 'server\server.mjs')) -and (Test-Path (Join-Path $d 'start-trucknav.bat')) -and ($d -ne $PkgDir -or (Read-Json (Join-Path $HomeDir 'install.json')))) { return $d } }
  return $null
}
# ---- tools
$ToolNames = @{ git = 'Git'; node = 'Node.js'; python = 'Python 3'; vs = 'Visual Studio C++ build tools' }
$Winget = @{
  git    = @('install', '--id', 'Git.Git', '-e', '--source', 'winget')
  node   = @('install', '--id', 'OpenJS.NodeJS.LTS', '-e', '--source', 'winget')
  python = @('install', '--id', 'Python.Python.3.12', '-e', '--source', 'winget')
  vs     = @('install', '--id', 'Microsoft.VisualStudio.2022.BuildTools', '-e', '--source', 'winget', '--override', '--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended')
}

# ---- games
# games found automatically, plus folders typed in Setup (remembered in install.json)
function Test-GameRunning {
  if ($Test) { return (Test-Path (Join-Path $TempDir 'tnp-test-game-running')) }
  return [bool](Get-Process -Name 'amtrucks', 'eurotrucks2' -ErrorAction SilentlyContinue)
}
# Your own copy (2.13.8): personal\edition.json labels it "Personal" and personal\SleepAnywhere holds the SleepAnywhere
# plugin you bought (Tommy On-Time Creations). The personal folder is never published (.gitignore), so the public
# package has neither and Setup doesn't offer SleepAnywhere there. Off = renamed to .dll.off, so the game skips it.
function Get-Edition($dir) { $v = Read-Json (Join-Path $dir 'personal/edition.json'); if ($v -and $v.edition) { return [string]$v.edition }; return '' }
function Get-SaName($id) { if ($id -eq 'ets2') { return 'SleepAnywhere_ETS2.dll' }; return 'SleepAnywhere_ATS.dll' }
function Get-SaSource($pkg, $id) { $f = Join-Path $pkg ('personal/SleepAnywhere/' + (Get-SaName $id)); if (Test-Path -LiteralPath $f) { return $f }; return $null }
function Get-SaState($gameDir, $id) {
  $pd = Get-PluginDir $gameDir; $n = Get-SaName $id
  if (Test-Path -LiteralPath (Join-Path $pd $n)) { return 'on' }; if (Test-Path -LiteralPath (Join-Path $pd "$n.off")) { return 'off' }; return 'none'
}
function Get-PluginDir($gameDir) { if ($Test) { return (Join-Path $gameDir 'bin/win_x64/plugins') }; return (Join-Path $gameDir 'bin\win_x64\plugins') }
function Get-FileHashText($p) { if (Test-Path -LiteralPath $p) { return (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash }; return $null }

# ---- MOZA Pit House
# ---- helper + server
function Get-HelperCfg {
  $c = [ordered]@{ trucknav = $false; moza = $false; mozaPath = ''; mozaClose = $true; simhub = $false; simhubPath = ''; simhubClose = $true; watcher = $false; openBrowser = $false }
  $j = Read-Json (Join-Path $HomeDir 'settings.json'); if ($j) { foreach ($p in $j.PSObject.Properties) { $c[$p.Name] = $p.Value } }
  return $c
}
function Test-ServerRunning {
  try { $c = New-Object Net.Sockets.TcpClient; $ar = $c.BeginConnect('127.0.0.1', $AppPort, $null, $null); $ok = $ar.AsyncWaitHandle.WaitOne(300) -and $c.Connected; $c.Close(); return $ok } catch { return $false }
}
function Stop-Helper {
  if ($Test) { return }
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like '*autostart-watcher.ps1*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}
function Start-Helper {
  if ($Test) { return $false }
  $t = Get-ScheduledTask -TaskName 'TruckNav Pro helper' -ErrorAction SilentlyContinue
  if ($t) { Start-ScheduledTask -TaskName 'TruckNav Pro helper'; return $true }
  # older versions started the helper from the Startup folder instead of a scheduled task
  $old = Join-Path ([Environment]::GetFolderPath('Startup')) 'TruckNav Pro autostart.lnk'
  $inst = Get-InstallDir
  if ((Test-Path $old) -and $inst) {
    Start-Process powershell -WindowStyle Hidden -ArgumentList @('-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', "`"$inst\server\autostart-watcher.ps1`"")
    return $true
  }
  return $false
}
# node processes running a TruckNav Pro server (found by their command line, also when the port check misses them)
function Get-ServerProcs {
  if ($Test -or -not $IsWin) { return @() }
  @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match 'server[\\/]server\.mjs' })
}
# the version of the TruckNav Pro that is running now, or $null
function Get-RunningVersion {
  try { $r = Invoke-RestMethod -Uri "http://127.0.0.1:$AppPort/api/ping" -TimeoutSec 2; if ($r.app -eq 'TruckNav Pro') { return [string]$r.version } } catch {}
  return $null
}
# The TruckNav Pro window on this PC (an Edge or Chrome app window, titled like the page): Update closes it while it
# replaces the app, and opens it again afterwards. Only a window titled exactly "TruckNav Pro" (a normal browser tab is
# named "TruckNav Pro - ..." and is left alone, with the rest of that browser window).
function Close-AppWindow {
  if ($Test -or -not $IsWin) { return 0 }
  try {
    if (-not ('TnpWin' -as [type])) {
      Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class TnpWin {
  delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static int Close(string title, int[] pids) {
    var set = new HashSet<uint>(); foreach (var p in pids) set.Add((uint)p);
    int n = 0;
    EnumWindows(delegate (IntPtr h, IntPtr p) {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(256); GetWindowText(h, sb, 256);
      if (sb.ToString() != title) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (!set.Contains(pid)) return true;
      PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero); n++; return true;
    }, IntPtr.Zero);
    return n;
  }
}
'@
    }
    $pids = @(Get-Process -Name 'msedge', 'chrome' -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
    if (-not $pids.Count) { return 0 }
    return [TnpWin]::Close('TruckNav Pro', [int[]]$pids)
  } catch { return 0 }
}
function Open-AppWindow {
  if ($Test -or -not $IsWin) { return }
  $l = Join-Path $HomeDir 'TruckNav Pro window.lnk'
  if (Test-Path $l) { Start-Process explorer.exe "`"$l`"" } else { Start-Process explorer.exe "http://localhost:$AppPort/" }
}
function Stop-Server {
  if ($Test) { $f = Join-Path $TempDir 'tnp-test-server.pid'; if (Test-Path $f) { try { Stop-Process -Id ([int](Get-Content $f)) -Force } catch {}; Remove-Item $f -Force }; return }
  $conn = Get-NetTCPConnection -LocalPort $AppPort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($conn) {
    $pid0 = $conn.OwningProcess
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$pid0" -ErrorAction SilentlyContinue
    $target = $pid0
    if ($proc -and $proc.ParentProcessId) { $par = Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.ParentProcessId)" -ErrorAction SilentlyContinue; if ($par -and $par.Name -eq 'cmd.exe') { $target = $par.ProcessId } }
    & taskkill.exe /PID $target /T /F | Out-Null
  }
  # any other TruckNav Pro server still alive (started another way): end it too, with its window
  foreach ($p in (Get-ServerProcs)) {
    $t = $p.ProcessId; $par = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)" -ErrorAction SilentlyContinue
    if ($par -and $par.Name -eq 'cmd.exe') { $t = $par.ProcessId }
    & taskkill.exe /PID $t /T /F 2>$null | Out-Null
  }
  for ($i = 0; $i -lt 20 -and (Test-ServerRunning); $i++) { Start-Sleep -Milliseconds 250 }
}
function Start-Server($dir, [switch]$NoBrowser) {
  if ($NoBrowser) { Set-Content -Path (Join-Path $HomeDir 'skip-browser-once') -Value '1' }
  if ($Test) { $p = Start-Process -FilePath 'node' -ArgumentList @((Join-Path $dir 'server/server.mjs'), '--sim', '--data', (Join-Path $HomeDir 'data')) -PassThru; Set-Content (Join-Path $TempDir 'tnp-test-server.pid') $p.Id; return }
  Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'title TruckNav Pro && node server\server.mjs' -WorkingDirectory $dir -WindowStyle Minimized | Out-Null
}
function Get-LanAddresses {
  $ips = @()
  try {
    foreach ($ni in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
      if ($ni.OperationalStatus -ne 'Up' -or $ni.NetworkInterfaceType -eq 'Loopback') { continue }
      foreach ($a in $ni.GetIPProperties().UnicastAddresses) { if ($a.Address.AddressFamily -eq 'InterNetwork' -and -not $a.Address.ToString().StartsWith('169.254')) { $ips += $a.Address.ToString() } }
    }
  } catch {}
  return , @($ips | Select-Object -Unique)
}

# ---- shortcuts
function New-Shortcut($path, $target, $args0, $dir, $desc, $icon) {
  if ($Test) { Set-Content -LiteralPath $path -Value "$target $args0"; return }
  $sh = New-Object -ComObject WScript.Shell; $s = $sh.CreateShortcut($path)
  $s.TargetPath = $target; $s.Arguments = $args0; $s.WorkingDirectory = $dir; $s.Description = $desc
  if ($icon) { $s.IconLocation = $icon }
  $s.Save()
}
function Get-DesktopDir { if ($Test) { $d = Join-Path $TempDir 'tnp-test-desktop'; New-Item -ItemType Directory -Path $d -Force | Out-Null; return $d }; return [Environment]::GetFolderPath('Desktop') }
function Get-EdgePath {
  foreach ($p in "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") { if ($p -and (Test-Path $p)) { return $p } }
  return $null
}
# the "TruckNav Pro window" launcher: an Edge app window on http://localhost:8091 (or the default browser)
function New-BrowserLauncher($installDir) {
  $edge = Get-EdgePath
  $lnk = Join-Path $HomeDir 'TruckNav Pro window.lnk'
  if ($edge) { New-Shortcut $lnk $edge "--app=http://localhost:$AppPort/ --window-size=1280,900" (Split-Path $edge) 'Opens TruckNav Pro in its own window on this PC' "$installDir\web\icon.ico" }
  else { New-Shortcut $lnk 'explorer.exe' "http://localhost:$AppPort/" $installDir 'Opens TruckNav Pro in your browser' '' }
  return $lnk
}

# ============================================================ status
function Try-Part($what, [scriptblock]$sb, $fallback) {
  $t0 = Get-Date
  try { $r = (& $sb); $ms = ((Get-Date) - $t0).TotalMilliseconds; if ($ms -gt 1500) { Note ("status: {0} took {1:N1} s" -f $what, ($ms / 1000)) }; return $r } catch { Note "status: $what failed: $($_.Exception.Message)"; $script:StatusErrors += "$what : $($_.Exception.Message)"; return $fallback }
}
# ---- background PC check
# Checking for tools, games and MOZA Pit House can be slow on some PCs. It runs in a background runspace, so the
# window always gets an answer and shows what's still being checked. The last finished check is reused until
# Install is opened (fresh check) or a job finishes.
$script:LastCheck = $null; $script:CheckRun = $null
function Start-SlowCheck {
  if ($script:CheckRun) { return }
  $sync = [hashtable]::Synchronized(@{ done = $false; current = 'starting'; errors = @(); started = (Get-Date); tools = $null; games = $null; pit = $null; simhub = $null; winget = $false })
  $ps = [powershell]::Create()
  [void]$ps.AddScript({
    param($vars, $sync, $checks)
    foreach ($k in $vars.Keys) { Set-Variable -Name $k -Value $vars[$k] -Scope Global }
    . $checks
    try { Invoke-SlowChecks $sync } catch { $sync.errors += $_.Exception.Message; $sync.done = $true }
  })
  [void]$ps.AddArgument(@{ Test = $Test; IsWin = $IsWin; TempDir = $TempDir; HomeDir = $HomeDir; SetupLog = $SetupLog }).AddArgument($sync).AddArgument((Join-Path $SetupDir 'checks.ps1'))
  $script:CheckRun = @{ sync = $sync; ps = $ps; handle = $ps.BeginInvoke() }
  Note 'check: started'
}
function Pump-Check {
  $p = $script:CheckRun
  if (-not $p) { return }
  if ($p.sync.done -or $p.handle.IsCompleted) {
    try { [void]$p.ps.EndInvoke($p.handle) } catch { $p.sync.errors += $_.Exception.Message }
    try { $p.ps.Dispose() } catch {}
    $p.sync.done = $true
    $script:LastCheck = $p.sync; $script:CheckRun = $null
    # remember the results, so the next time Setup opens it can show them straight away
    try { Write-Json (Join-Path $HomeDir 'check-cache.json') ([ordered]@{ tools = $p.sync.tools; games = $p.sync.games; pit = $p.sync.pit; simhub = $p.sync.simhub; winget = [bool]$p.sync.winget; at = (Get-Date).ToString('s') }) } catch {}
  }
}
function Load-CheckCache {
  $c = Read-Json (Join-Path $HomeDir 'check-cache.json'); if (-not $c -or -not $c.tools) { return }
  $tools = @($c.tools | ForEach-Object { [ordered]@{ id = [string]$_.id; ok = [bool]$_.ok; detail = [string]$_.detail } })
  $games = $(if ($c.games) { @($c.games | ForEach-Object { $h = [ordered]@{}; foreach ($pp in $_.PSObject.Properties) { $h[$pp.Name] = $pp.Value }; $h }) } else { $null })
  $script:LastCheck = @{ done = $true; cached = $true; tools = $tools; games = $games; pit = $c.pit; simhub = $c.simhub; winget = [bool]$c.winget; errors = @(); at = $c.at }
  Note "check: showing the results from $($c.at) while checking again"
}
function Games-Now($extra) { $found = $(if ($script:LastCheck) { $script:LastCheck.games } else { $null }); return (Get-AllGames $extra $found) }
function Tools-Now { if ($script:LastCheck -and $script:LastCheck.tools) { return $script:LastCheck.tools }; return (Get-Tools) }

function Get-Status([switch]$Fresh) {
  $script:StatusErrors = @()
  Pump-Check
  if ((-not $script:LastCheck -and -not $script:CheckRun) -or ($Fresh -and -not $script:CheckRun)) { Start-SlowCheck }
  $c = $script:LastCheck
  $inst = Try-Part 'install folder' { Get-InstallDir } $null
  $games = $null
  if ($c -and $c.games) { $games = Try-Part 'games' { Get-AllGames $null $c.games } $null }
  $gps = Join-Path $PkgDir 'plugin/rignav_gps.dll'; $gpsHash = Get-FileHashText $gps
  foreach ($g in @($games | Where-Object { $_ })) { try {
    $g.map = [bool](Test-Path (Join-Path $HomeDir "data/$($g.id)/meta.json"))
    $g.telemetry = $false; $g.gps = $false; $g.gpsCurrent = $false
    if ($g.dir) {
      $pd = Get-PluginDir $g.dir
      $g.telemetry = [bool](Test-Path (Join-Path $pd 'scs-telemetry.dll'))
      $gpsInstalled = Join-Path $pd 'rignav_gps.dll'
      $g.gps = [bool](Test-Path $gpsInstalled)
      $g.gpsCurrent = $g.gps -and ((Get-FileHashText $gpsInstalled) -eq $gpsHash)
      $g.sleep = Get-SaState $g.dir $g.id
    }
  } catch { Note "status: plugins for $($g.id): $($_.Exception.Message)" } }
  $cfg = Try-Part 'settings' { Get-HelperCfg } ([ordered]@{ trucknav = $false; moza = $false; mozaPath = ''; openBrowser = $false; watcher = $false })
  $pit = $(if ($c) { $c.pit } else { $null }); $shFound = $(if ($c) { $c.simhub } else { $null })
  $tools = $(if ($c) { $c.tools } else { $null })
  if ($c) { $script:StatusErrors += @($c.errors) }
  $pend = $script:CheckRun
  return [ordered]@{
    package = [ordered]@{ version = (Get-Version $PkgDir); edition = (Get-Edition $PkgDir); dir = $PkgDir; sleepAnywhere = [bool]((Get-SaSource $PkgDir 'ats') -or (Get-SaSource $PkgDir 'ets2')) }
    installed = $(if ($inst) { [ordered]@{ version = (Get-Version $inst); edition = (Get-Edition $inst); dir = $inst; samePackage = ($inst -eq $PkgDir) } } else { $null })
    tools = $tools; winget = $(if ($c) { [bool]$c.winget } else { $true }); errors = $script:StatusErrors
    checking = [ordered]@{ running = [bool]$pend; current = $(if ($pend) { [string]$pend.sync.current } else { '' }); seconds = $(if ($pend) { [math]::Round(((Get-Date) - $pend.sync.started).TotalSeconds) } else { 0 }); ready = [bool]$c }
    maps = @(Try-Part 'maps' { Get-MapInfo } @())
    games = $games; unpacker = [bool](Test-Path (Join-Path $HomeDir 'unpacker/packages/clis/parser/build'))
    helper = [ordered]@{ trucknav = [bool]$cfg.trucknav; moza = [bool]$cfg.moza; mozaPath = $(if ($cfg.mozaPath) { $cfg.mozaPath } else { $pit }); mozaFound = [bool]($cfg.mozaPath -or $pit); simhub = [bool]$cfg.simhub; simhubPath = $(if ($cfg.simhubPath) { $cfg.simhubPath } else { $shFound }); simhubFound = [bool]($cfg.simhubPath -or $shFound); openBrowser = [bool]$cfg.openBrowser; watcher = [bool]$cfg.watcher }
    gameRunning = (Try-Part 'game' { Test-GameRunning } $false); serverRunning = (Try-Part 'server' { Test-ServerRunning } $false)
    defaultDir = $(if ($inst) { $inst } elseif ($IsWin) { 'C:\TruckNavPro' } else { Join-Path $TempDir 'TruckNavPro-test-install' })
    job = $(if ($script:Job) { $script:Job.type } else { $null })
    progress = $(if ($script:Job) { Try-Part 'progress' { Get-Progress } $null } else { $null })
  }
}

# ============================================================ job runner
# A job is a list of steps. Each step has a title, an estimated duration (seconds, for the progress bar)
# and an action. An action either finishes right away, returns 'skip: reason', or starts a process
# (@{ proc; log }) that the runner watches. A failed step stops the job (Retry continues from it).
$script:Job = $null
function New-Step($title, [double]$est, [scriptblock]$action) { return @{ title = $title; est = $est; action = $action; status = 'waiting'; detail = ''; started = $null; ended = $null } }

# a value put inside '...' in generated step code: double any ' so paths like C:\Users\O'Brien work
function Esc($s) { return ([string]$s) -replace "'", "''" }
function Quote-Arg($a) { if ($a -match '[\s"&|<>^()]' -or $a -eq '') { return '"' + ($a -replace '"', '\"') + '"' }; return $a }
function Start-Proc($exe, [string[]]$argv, $cwd) {
  Refresh-Path
  $log = Join-Path $TempDir ("tnp-setup-" + [guid]::NewGuid().ToString('N') + '.log')
  New-Item -ItemType File -Path $log -Force | Out-Null
  $cmd = ((@($exe) + $argv) | ForEach-Object { Quote-Arg $_ }) -join ' '
  if ($IsWin) { $p = Start-Process -FilePath 'cmd.exe' -ArgumentList ('/s /c "' + $cmd + ' > "' + $log + '" 2>&1"') -WorkingDirectory $cwd -WindowStyle Hidden -PassThru }
  else { $inner = "$cmd > '$log' 2>&1 < /dev/null"; $p = Start-Process -FilePath '/bin/sh' -ArgumentList ('-c "' + ($inner -replace '(["\\$`])', '\$1') + '"') -WorkingDirectory $cwd -PassThru } # test machines only
  $null = $p.Handle   # makes ExitCode available later (Windows PowerShell quirk)
  Note "run: $cmd  (in $cwd)"
  return @{ proc = $p; log = $log; pos = 0 }
}
function Read-NewLog($r) {
  try {
    $fs = [IO.File]::Open($r.log, 'Open', 'Read', 'ReadWrite')
    if ($fs.Length -le $r.pos) { $fs.Close(); return '' }
    $null = $fs.Seek($r.pos, 'Begin'); $buf = New-Object byte[] ($fs.Length - $r.pos); $n = $fs.Read($buf, 0, $buf.Length); $fs.Close()
    $r.pos += $n
    $txt = [Text.Encoding]::Default.GetString($buf, 0, $n)
    $esc = [char]27
    return ($txt -replace "$esc\[[0-9;?]*[A-Za-z]", '' -replace "`r(?!`n)", "`n")
  } catch { return '' }
}
function Add-Log($t) { if ($script:Job -and $t) { [void]$script:Job.log.Append($t); if ($script:Job.log.Length -gt 400000) { [void]$script:Job.log.Remove(0, 100000) } } }

# A step list must be flat: a nested list (several steps returned as one item) is unpacked here, so it can never
# again break the progress ("op_Addition" errors) or the step runner.
function Get-FlatSteps($steps) {
  $out = New-Object System.Collections.ArrayList
  foreach ($s in @($steps)) { if ($s -is [hashtable]) { [void]$out.Add($s) } elseif ($s -is [System.Collections.IEnumerable] -and $s -isnot [string]) { foreach ($x in (Get-FlatSteps $s)) { [void]$out.Add($x) } } }
  return , $out.ToArray()
}
function Start-Job2($type, $steps, $title) {
  $steps = Get-FlatSteps $steps
  $script:Job = @{ type = $type; title = $title; steps = $steps; cur = -1; run = $null; log = (New-Object Text.StringBuilder); state = 'running'; result = $null; startedAt = (Get-Date); cancel = $false; after = $null }
  Note "job start: $type ($($steps.Count) steps)"
}
function Pump-Job {
  $j = $script:Job
  if (-not $j -or $j.state -ne 'running') { return }
  if ($j.run) {
    Add-Log (Read-NewLog $j.run)
    if ($j.run.proc.HasExited) {
      Start-Sleep -Milliseconds 100; Add-Log (Read-NewLog $j.run)
      $code = $j.run.proc.ExitCode
      $s = $j.steps[$j.cur]; $s.ended = Get-Date
      try { Remove-Item $j.run.log -Force -ErrorAction SilentlyContinue } catch {}
      $j.run = $null
      if ($j.cancel) { $s.status = 'failed'; $s.detail = 'Cancelled'; $j.state = 'failed'; return }
      $okCodes = @(0); if ($s.okCodes) { $okCodes += $s.okCodes }; if ($j.runCodes) { $okCodes += $j.runCodes }
      if ($okCodes -contains $code) { $s.status = 'done' }
      elseif ($s.optional) { $s.status = 'skipped'; $s.detail = "optional, skipped (code $code)"; Note "optional step skipped: $($s.title) ($code)" }
      else { $s.status = 'failed'; $s.detail = "Stopped with code $code"; if ($s.hint) { $s.detail += " - $($s.hint)" }; $j.state = 'failed'; Note "step failed: $($s.title) ($code)"; return }
    } else { return }
  }
  # Steps run one per pass of the main loop, and each is shown as running before it starts: so the setup window
  # gets an answer between steps and can show which one is busy, even while a step that can't report (copying files) works.
  while ($true) {
    $s = $(if ($j.cur -ge 0 -and $j.cur -lt $j.steps.Count) { $j.steps[$j.cur] } else { $null })
    if ($s -and $s.status -eq 'running' -and -not $j.run) {
      try {
        $r = & $s.action
        if ($r -is [array]) { $r = $r[-1] }
        if ($r -is [hashtable] -and $r.proc) { $j.run = $r; $j.runCodes = $r.okCodes; return }
        if ($r -is [string] -and $r.StartsWith('skip')) { $s.status = 'skipped'; $s.detail = $r.Substring(5).Trim(); $s.ended = Get-Date; Add-Log ("(skipped: $($s.detail))`n") }
        else { if ($r -is [string] -and $r) { Add-Log ($r + "`n") }; $s.status = 'done'; $s.ended = Get-Date }
      } catch {
        $s.status = 'failed'; $s.detail = $_.Exception.Message; $s.ended = Get-Date; $j.state = 'failed'
        Add-Log ("[!] " + $_.Exception.Message + "`n"); Note "step error: $($s.title): $($_.Exception.Message)"; return
      }
      if ($j.cancel) { $j.state = 'failed'; return }
      if ($s.status -eq 'done') { return } # let the window see it before the next one starts
    }
    # next step: mark it running and come back for it on the next pass
    $found = $false
    while ($j.cur + 1 -lt $j.steps.Count) {
      $j.cur++; $s = $j.steps[$j.cur]
      if ($s.status -eq 'done' -or $s.status -eq 'skipped') { continue }
      $s.status = 'running'; $s.started = Get-Date; $s.detail = ''
      Add-Log ("`n=== " + $s.title + " ===`n"); $found = $true; break
    }
    if ($found) { return }
    break
  }
  $j.state = 'done'; Note "job done: $($j.type)"; Start-SlowCheck
  if ($j.after) { try { & $j.after } catch {} }
}
# progress bar + time left: done steps count with their estimate, the running one with elapsed/estimate (max 95%).
# The estimate for the rest is scaled by how fast this PC has been so far.
function Get-Progress {
  $j = $script:Job
  if (-not $j) { return $null }
  $now = Get-Date; $total = 0.0; $done = 0.0; $remain = 0.0; $actual = 0.0; $estDone = 0.0
  $steps = @()
  foreach ($s in $j.steps) {
    $total += $s.est
    $el = $(if ($s.started) { (($(if ($s.ended) { $s.ended } else { $now })) - $s.started).TotalSeconds } else { 0 })
    if ($s.status -in 'done', 'skipped') { $done += $s.est; if ($s.status -eq 'done' -and $s.est -ge 5) { $actual += $el; $estDone += $s.est } }
    elseif ($s.status -eq 'running') { $f = [math]::Min(0.95, $el / [math]::Max(1, $s.est)); $done += $s.est * $f; $remain += [math]::Max($s.est * 0.05, $s.est - $el) }
    elseif ($s.status -eq 'waiting') { $remain += $s.est }
    $steps += [ordered]@{ title = $s.title; status = $s.status; detail = $s.detail; elapsed = [math]::Round($el) }
  }
  $speed = 1.0; if ($estDone -ge 30) { $speed = [math]::Max(0.4, [math]::Min(3.0, $actual / $estDone)) }
  $pct = $(if ($total -gt 0) { [math]::Round(100 * $done / $total, 1) } else { 0 })
  if ($j.state -eq 'done') { $pct = 100; $remain = 0 }
  return [ordered]@{
    type = $j.type; title = $j.title; state = $j.state; percent = $pct; remaining = [math]::Round($remain * $speed); elapsed = [math]::Round(($now - $j.startedAt).TotalSeconds)
    steps = $steps; result = $j.result
  }
}

# ============================================================ jobs
# Windows marks files from a downloaded zip as "from the internet". Setup runs them with Bypass, but other tools
# (SmartScreen, some antivirus, Node's child processes) can still balk: clear the mark on the package's files.
function Unblock-Package($dir) {
  if (-not $IsWin) { return }
  try { Get-ChildItem -LiteralPath $dir -Recurse -File -Force -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue } catch {}
}
# Copy the program with robocopy in its own process (the setup window keeps getting answers while it copies).
# Exit codes 0-7 mean success for robocopy.
function Copy-AppFilesStep($from, $to) {
  $a = (Resolve-Path -LiteralPath $from).Path.TrimEnd('\'); $b = $(if (Test-Path -LiteralPath $to) { (Resolve-Path -LiteralPath $to).Path.TrimEnd('\') } else { '' })
  if ($a -eq $b) { return 'skip: already in place' }
  if (-not $IsWin) { return (Copy-AppFiles $from $to) }
  Unblock-Package $a
  New-Item -ItemType Directory -Path $to -Force | Out-Null
  foreach ($old in 'install-gps-plugin.bat') { Remove-Item -LiteralPath (Join-Path $to $old) -Force -ErrorAction SilentlyContinue }
  $r = Start-Proc 'robocopy' @($a, $to.TrimEnd('\'), '/E', '/XD', (Join-Path $a 'data'), (Join-Path $a 'unpacker'), (Join-Path $a 'work'), (Join-Path $a 'node_modules'), (Join-Path $a '.git'), '/R:3', '/W:2', '/NP', '/NDL', '/NJH') $TempDir
  $r.okCodes = @(1, 2, 3, 4, 5, 6, 7)
  return $r
}
function Copy-AppFiles($from, $to) {
  if ((Resolve-Path $from).Path -eq $(if (Test-Path $to) { (Resolve-Path $to).Path } else { '' })) { return 'skip: already in place' }
  New-Item -ItemType Directory -Path $to -Force | Out-Null
  foreach ($item in Get-ChildItem -LiteralPath $from -Force) {
    if ($item.Name -in 'data', 'unpacker', 'work', 'node_modules', '.git') { continue }
    Copy-Item -LiteralPath $item.FullName -Destination $to -Recurse -Force
  }
  foreach ($old in 'install-gps-plugin.bat') { Remove-Item -LiteralPath (Join-Path $to $old) -Force -ErrorAction SilentlyContinue }
  return "Copied TruckNav Pro to $to"
}

# The unpacker is a set of linked packages (@truckermudgeon/...). If an earlier install stopped halfway those links can be
# missing, and every map step then fails with "Cannot find package '@truckermudgeon/base'". These two steps check for that
# before each map build and repair it: first by re-running the package install, then (if npm still didn't link them) by
# linking each package folder by hand (a directory junction, which Windows allows without admin rights).
function Test-UnpackerPkgs($u) {
  if ($Test -and -not $env:TNP_TEST_UNPACKER_CHECK) { return $true }
  $nm = Join-Path $u 'node_modules'
  if (-not (Test-Path (Join-Path $nm 'tsx'))) { return $false }
  $names = @(Get-UnpackerPkgDirs $u | ForEach-Object { $_.name })
  if (-not $names.Count) { return (Test-Path (Join-Path $nm '@truckermudgeon\base')) }
  foreach ($n in $names) { if (-not (Test-Path (Join-Path $nm ($n -replace '/', [IO.Path]::DirectorySeparatorChar) | Join-Path -ChildPath 'package.json'))) { return $false } }
  return $true
}
function Get-UnpackerPkgDirs($u) {
  $root = Join-Path $u 'packages'; if (-not (Test-Path $root)) { return @() }
  $out = @()
  foreach ($pj in Get-ChildItem -LiteralPath $root -Recurse -Depth 3 -Filter 'package.json' -File -ErrorAction SilentlyContinue) {
    if ($pj.FullName -match '[\\/]node_modules[\\/]') { continue }
    try { $n = (Get-Content -LiteralPath $pj.FullName -Raw | ConvertFrom-Json).name } catch { continue }
    if ($n -like '@truckermudgeon/*') { $out += @{ name = $n; dir = $pj.DirectoryName } }
  }
  return $out
}
function Link-UnpackerPkgs($u) {
  $made = 0
  foreach ($p in Get-UnpackerPkgDirs $u) {
    $dst = Join-Path (Join-Path $u 'node_modules') ($p.name -replace '/', [IO.Path]::DirectorySeparatorChar)
    if (Test-Path (Join-Path $dst 'package.json')) { continue }
    if (Test-Path $dst) { Remove-Item -LiteralPath $dst -Force -Recurse -ErrorAction SilentlyContinue }   # a broken link
    New-Item -ItemType Directory -Path (Split-Path $dst) -Force | Out-Null
    if ($IsWin) { New-Item -ItemType Junction -Path $dst -Target $p.dir | Out-Null } else { New-Item -ItemType SymbolicLink -Path $dst -Target $p.dir | Out-Null }
    $made++
  }
  return $made
}
function Repair-UnpackerSteps($u) {
  $a = New-Step 'Check the map unpacker''s packages' 120 ([scriptblock]::Create(@"
    if (Test-UnpackerPkgs '$(Esc $u)') { return 'OK' }
    Note 'unpacker packages missing: running npm install'
    Start-Proc 'npm' @('install', '--ignore-scripts', '--no-audit', '--no-fund') '$(Esc $u)'
"@))
  $a.hint = 'npm could not install the unpacker''s packages: check the internet connection and try again'
  $b = New-Step 'Link the map unpacker''s packages' 2 ([scriptblock]::Create(@"
    if (Test-UnpackerPkgs '$(Esc $u)') { return 'skip: all linked' }
    `$n = Link-UnpackerPkgs '$(Esc $u)'
    if (Test-UnpackerPkgs '$(Esc $u)') { return "Repaired (`$n packages linked)" }
    throw 'Some of the unpacker''s packages are still missing'
"@))
  $b.hint = 'delete the folder %LOCALAPPDATA%\TruckNavPro\unpacker and run Install again: Setup then downloads a fresh copy'
  return @($a, $b)   # two separate steps (with a leading comma they would arrive as one nested item and break the progress)
}
function Pin { return ((Get-Content (Join-Path $PkgDir 'tools/unpacker-pin.txt') -TotalCount 1).Trim()) }

function Unpacker-Steps($force) {
  $u = Join-Path $HomeDir 'unpacker'
  $have = Test-Path (Join-Path $u 'packages/clis/parser/build')
  $steps = @()
  if ($have -and -not $force) { $steps += New-Step 'Map unpacker' 1 { 'skip: already set up' }; return , $steps }
  if ($Test) {
    $steps += New-Step 'Download the map unpacker' 3 { Start-Proc 'sh' @('-c', "echo Cloning...; sleep 1; mkdir -p '$(Esc $u)/packages/clis/parser/build'; echo done") $HomeDir }
    $steps += New-Step 'Install the unpacker''s packages' 4 { Start-Proc 'sh' @('-c', 'echo added 812 packages; sleep 2') $HomeDir }
    $steps += New-Step 'Build the unpacker''s native part' 3 { Start-Proc 'sh' @('-c', 'echo gyp info ok; sleep 1') $HomeDir }
    return , $steps
  }
  $steps += New-Step 'Download the map unpacker' 60 {
    $u = Join-Path $HomeDir 'unpacker'
    if (Test-Path (Join-Path $u '.git')) { return Start-Proc 'git' @('-C', $u, 'fetch', '-q') $HomeDir }
    if (Test-Path $u) { Remove-Item -LiteralPath $u -Recurse -Force }
    Start-Proc 'git' @('clone', '--recurse-submodules', 'https://github.com/truckermudgeon/maps.git', $u) $HomeDir
  }
  $steps += New-Step 'Switch to the tested unpacker version' 5 { Start-Proc 'git' @('-C', (Join-Path $HomeDir 'unpacker'), 'checkout', '-q', (Pin)) $HomeDir }
  $steps += New-Step 'Download the unpacker''s parts' 20 { Start-Proc 'git' @('-C', (Join-Path $HomeDir 'unpacker'), 'submodule', 'update', '--init', '--recursive') $HomeDir }
  $steps += New-Step 'Install the unpacker''s packages' 240 { Start-Proc 'npm' @('install', '--ignore-scripts', '--no-audit', '--no-fund') (Join-Path $HomeDir 'unpacker') }
  $s = New-Step 'Build the unpacker''s native part' 120 { Start-Proc 'npx' @('--yes', 'node-gyp', 'rebuild') (Join-Path $HomeDir 'unpacker\packages\clis\parser') }
  $s.hint = 'usually the Visual Studio C++ tools or Python are missing: install them (they are part of Install) and try again'
  $steps += $s
  return , $steps
}
function Map-Steps($g, $appDir) {
  $id = $g.id; $name = $g.name; $mul = $(if ($id -eq 'ets2') { 1.5 } else { 1.0 })
  $work = Join-Path $HomeDir "work/$id"; $out = Join-Path $HomeDir "data/$id"; $map = $(if ($id -eq 'ets2') { 'europe' } else { 'usa' })
  $u = Join-Path $HomeDir 'unpacker'; $gd = $g.dir
  $steps = @()
  if ($Test) {
    $steps += New-Step "$name map: unpack your game files" (4 * $mul) ([scriptblock]::Create("Start-Proc 'sh' @('-c', 'echo parsing...; sleep 2; echo 192503 nodes') '$(Esc $HomeDir)'"))
    $steps += New-Step "$name map: build roads and routes" (3 * $mul) ([scriptblock]::Create("Start-Proc 'sh' @('-c', 'sleep 1; echo graph ok') '$(Esc $HomeDir)'"))
    $steps += New-Step "$name map: convert for TruckNav Pro" (2 * $mul) ([scriptblock]::Create("New-Item -ItemType Directory -Path '$(Esc $out)' -Force | Out-Null; Copy-Item -Recurse -Force (Join-Path `$env:TNP_TEST_MAPDATA '*') '$(Esc $out)/'; 'converted'"))
    return , $steps
  }
  $env:NODE_OPTIONS = '--max-old-space-size=12000'
  $mem = 'usually the PC ran out of memory: close other programs (browser, game) and try again'
  $s0 = New-Step 'Prepare the map unpacker' 2 ([scriptblock]::Create("Start-Proc 'node' @('$(Esc $appDir)\tools\patch-unpacker.mjs', '$(Esc $u)') '$(Esc $appDir)'")); $s0.optional = $true
  $s1 = New-Step "$name map: unpack your game files" (420 * $mul) ([scriptblock]::Create("Start-Proc 'npx' @('tsx', 'packages\clis\parser\index.ts', '-i', '$(Esc $gd)', '-o', '$(Esc $work)\parsed') '$(Esc $u)'")); $s1.hint = $mem
  $s2 = New-Step "$name map: build road shapes" (300 * $mul) ([scriptblock]::Create("Start-Proc 'npx' @('tsx', 'packages\clis\generator\index.ts', 'map', '-m', '$map', '-t', 'geojson', '-i', '$(Esc $work)\parsed', '-o', '$(Esc $work)\gen') '$(Esc $u)'")); $s2.hint = $mem
  $s3 = New-Step "$name map: build the road network" (180 * $mul) ([scriptblock]::Create("Start-Proc 'npx' @('tsx', 'packages\clis\generator\index.ts', 'graph', '-m', '$map', '-i', '$(Esc $work)\parsed', '-o', '$(Esc $work)\gen') '$(Esc $u)'")); $s3.hint = $mem
  $s3b = New-Step "$name map: find buildings" (150 * $mul) ([scriptblock]::Create("Start-Proc 'npx' @('tsx', 'packages\clis\generator\index.ts', 'footprints', '-m', '$map', '-t', 'geojson', '-i', '$(Esc $work)\parsed', '-o', '$(Esc $work)\gen') '$(Esc $u)'")); $s3b.optional = $true
  $s4 = New-Step "$name map: convert for TruckNav Pro" (720 * $mul) ([scriptblock]::Create("Start-Proc 'node' @('--max-old-space-size=12000', '$(Esc $appDir)\tools\build-mapdata.mjs', '--game', '$id', '--parsed', '$(Esc $work)\parsed', '--gen', '$(Esc $work)\gen', '--out', '$(Esc $out)') '$(Esc $appDir)'")); $s4.hint = $mem
  return , (@(Repair-UnpackerSteps $u) + @($s0, $s1, $s2, $s3, $s3b, $s4))
}

$MapFormat = 18   # tools/build-mapdata.mjs writes this as meta.json "version" (version.json "mapFormat" wins)
function Get-SurfaceVersion($dir) { $v = $(if ($dir) { Read-Json (Join-Path $dir 'version.json') } else { $null }); if ($v -and $v.surfaces) { return [int]$v.surfaces }; return 1 }
function Get-MapFormat($dir) { $v = $(if ($dir) { Read-Json (Join-Path $dir 'version.json') } else { $null }); if ($v -and $v.mapFormat) { return [int]$v.mapFormat }; return $MapFormat }
$MapNames = @{ 1 = 'before 2.1'; 2 = '2.1 - 2.2'; 3 = '2.3'; 4 = '2.4 or newer' }
function Get-MapInfo {
  $want = Get-MapFormat $(if (Get-InstallDir) { Get-InstallDir } else { $PkgDir })
  $out = @()
  foreach ($g in @(@{ id = 'ats'; name = 'American Truck Simulator'; map = 'usa' }, @{ id = 'ets2'; name = 'Euro Truck Simulator 2'; map = 'europe' })) {
    $meta = Read-Json (Join-Path $HomeDir "data/$($g.id)/meta.json"); if (-not $meta) { continue }
    $work = Join-Path $HomeDir "work/$($g.id)"
    $fmt = [int]$meta.version
    $out += [ordered]@{ id = $g.id; name = $g.name; format = $fmt; builtWith = $(if ($meta.appVersion) { [string]$meta.appVersion } elseif ($MapNames.ContainsKey($fmt)) { $MapNames[$fmt] } else { 'an older version' }); builtAt = [string]$meta.builtAt
      current = ($fmt -ge $want); canRefresh = ((Test-Path (Join-Path $work "parsed/$($g.map)-nodes.json")) -and (Test-Path (Join-Path $work "gen/$($g.id).geojson"))); buildings = (Test-Path (Join-Path $work "gen/$($g.id)-footprints.geojson")) }
  }
  return , $out
}
function Refresh-MapSteps($appDir, [switch]$All) {
  $steps = @(); $MapFormat = Get-MapFormat $appDir; $repaired = $false
  foreach ($g in @(@{ id = 'ats'; name = 'American Truck Simulator'; map = 'usa' }, @{ id = 'ets2'; name = 'Euro Truck Simulator 2'; map = 'europe' })) {
    $meta = Read-Json (Join-Path $HomeDir "data/$($g.id)/meta.json"); if (-not $meta) { continue }
    if (-not $All -and [int]$meta.version -ge $MapFormat) {
      # the map is current, but its road surfaces may be from an older drawing (2.13.9: smooth merges): redrawn from the map itself
      $sv = 0; if ($meta.surfaces) { $sv = [int]$meta.surfaces }
      if ($sv -lt (Get-SurfaceVersion $appDir) -and (Test-Path (Join-Path $appDir 'tools/surfaces.mjs'))) {
        $out = Join-Path $HomeDir "data/$($g.id)"
        $s = New-Step "$($g.name) map: redraw road surfaces (smoother merges)" $(if ($Test) { 2 } else { 600 * $(if ($g.id -eq 'ets2') { 1.5 } else { 1.0 }) }) ([scriptblock]::Create("Start-Proc 'node' @('--max-old-space-size=8000', '$(Esc $appDir)\tools\surfaces.mjs', '$(Esc $out)') '$(Esc $appDir)'"))
        $s.optional = $true; $s.hint = 'the map still works with the old road surfaces; run Update again to retry'
        $steps += $s
      }
      continue
    }
    $work = Join-Path $HomeDir "work/$($g.id)"; $out = Join-Path $HomeDir "data/$($g.id)"; $id = $g.id
    $ready = (Test-Path (Join-Path $work "parsed/$($g.map)-nodes.json")) -and (Test-Path (Join-Path $work "gen/$id.geojson")) -and (Test-Path (Join-Path $work "gen/$($g.map)-graph.json"))
    if (-not $ready) {
      $msg = "skip: the unpacked game files were deleted, so tick 'Also rebuild my maps' and run Update again to get lanes, traffic lights and stop signs"
      $steps += New-Step "$($g.name) map: add lanes, buildings and traffic lights" 1 ([scriptblock]::Create("'$(Esc $msg)'"))
      continue
    }
    $u = Join-Path $HomeDir 'unpacker'
    if (-not $Test -and -not (Test-Path (Join-Path $work "gen/$id-footprints.geojson")) -and (Test-Path (Join-Path $u 'packages'))) {
      $fb = New-Step "$($g.name) map: find buildings" (150 * $(if ($id -eq 'ets2') { 1.5 } else { 1.0 })) ([scriptblock]::Create("Start-Proc 'npx' @('tsx', 'packages\clis\generator\index.ts', 'footprints', '-m', '$($g.map)', '-t', 'geojson', '-i', '$(Esc $work)\parsed', '-o', '$(Esc $work)\gen') '$(Esc $u)'")); $fb.optional = $true
      if (-not $repaired) { $steps += @(Repair-UnpackerSteps $u); $repaired = $true }
      $steps += $fb
    }
    if ($Test) { $s = New-Step "$($g.name) map: add lanes, buildings and traffic lights" 2 ([scriptblock]::Create("Start-Proc 'node' @('$(Esc $appDir)/tools/build-mapdata.mjs', '--game', '$id', '--parsed', '$(Esc $work)/parsed', '--gen', '$(Esc $work)/gen', '--out', '$(Esc $out)') '$(Esc $appDir)'")) }
    else { $s = New-Step "$($g.name) map: add lanes, buildings and traffic lights" (600 * $(if ($id -eq 'ets2') { 1.5 } else { 1.0 })) ([scriptblock]::Create("Start-Proc 'node' @('--max-old-space-size=12000', '$(Esc $appDir)\tools\build-mapdata.mjs', '--game', '$id', '--parsed', '$(Esc $work)\parsed', '--gen', '$(Esc $work)\gen', '--out', '$(Esc $out)') '$(Esc $appDir)'")) }
    $s.hint = 'usually the PC ran out of memory: close the game and other programs, then run Update again'
    $steps += $s
  }
  return , $steps
}

function New-InstallJob($o) {
  $dir = [string]$o.dir; if (-not $dir) { throw 'Choose an install folder' }
  $steps = New-Object System.Collections.ArrayList
  $tools = Tools-Now
  $est = @{ git = 60; node = 90; python = 90; vs = 900 }
  foreach ($t in $tools) {
    if ($t.ok) { continue }
    $id = $t.id
    $s = New-Step "Install $($ToolNames[$id])" $est[$id] ([scriptblock]::Create("if (`$Test) { Start-Proc 'sh' @('-c', 'echo installing $id; sleep 2') `$HomeDir } else { Start-Proc 'winget' (`$Winget['$id'] + @('--accept-package-agreements', '--accept-source-agreements')) `$HomeDir }"))
    $s.okCodes = @(-1978335189, -1978335212)   # winget: already installed / no newer version
    $s.hint = "install $($ToolNames[$id]) by hand and run Setup again"
    [void]$steps.Add($s)
  }
  if (($tools | Where-Object { -not $_.ok }).Count) {
    [void]$steps.Add((New-Step 'Check the tools' 3 { Refresh-Path; $bad = @((Get-Tools) | Where-Object { -not $_.ok } | ForEach-Object { $ToolNames[$_.id] }); if ($bad.Count) { throw ("Still missing: " + ($bad -join ', ') + '. Restart the PC and run Setup again.') }; 'All tools are installed' }))
  }
  [void]$steps.Add((New-Step 'Copy TruckNav Pro' 5 ([scriptblock]::Create("Copy-AppFilesStep '$(Esc $PkgDir)' '$(Esc $dir)'"))))
  $games = Games-Now $o.gameDirs
  $script:InstallGames = $games
  $build = @($games | Where-Object { $o.maps -and ($o.maps -contains $_.id) -and $_.dir })
  $haveGame = [bool](@($games | Where-Object { $_.dir }).Count)
  if ($build.Count -or -not (Test-Path (Join-Path $HomeDir 'unpacker/packages/clis/parser/build'))) {
    if ($build.Count) { foreach ($s in (Unpacker-Steps $false)) { [void]$steps.Add($s) } }
  }
  foreach ($g in $build) { foreach ($s in (Map-Steps $g $dir)) { [void]$steps.Add($s) } }
  if ($o.plugins -and -not $haveGame) { [void]$steps.Add((New-Step 'Install the game plugins' 1 { 'skip: no ATS or ETS2 found on this PC' })) }
  elseif ($o.plugins) {
    $dirs = (@($games | Where-Object { $_.dir } | ForEach-Object { $_.dir -replace "'", "''" }) -join '|')
    $s = New-Step 'Install the game plugins' 20 ([scriptblock]::Create(@"
if (Test-GameRunning) { throw 'Close ATS / ETS2 first, then click Retry.' }
if (`$Test) { foreach (`$g in `$script:InstallGames) { if (`$g.dir) { `$pd = Get-PluginDir `$g.dir; New-Item -ItemType Directory -Path `$pd -Force | Out-Null; Copy-Item '$(Esc $PkgDir)/plugin/rignav_gps.dll' `$pd; Set-Content (Join-Path `$pd 'scs-telemetry.dll') 'x' } }; return 'Plugins installed (test)' }
# every game folder in one run (including folders typed in Setup), separated by |
Start-Proc 'powershell' @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', '$(Esc $dir)\server\gps-plugin-install.ps1', '-GameDir', '$dirs') '$(Esc $dir)'
"@))
    [void]$steps.Add($s)
  }
  if ($o.sleepAnywhere -and $haveGame) {
    [void]$steps.Add((New-Step 'Install SleepAnywhere' 3 ([scriptblock]::Create(@"
if (Test-GameRunning) { throw 'Close ATS / ETS2 first, then click Retry.' }
`$n = 0; Remove-Item -LiteralPath (Join-Path `$HomeDir 'sleepanywhere-removed') -Force -ErrorAction SilentlyContinue
foreach (`$g in `$script:InstallGames) { if (-not `$g.dir) { continue }
  `$src = Get-SaSource '$(Esc $PkgDir)' `$g.id; if (-not `$src) { continue }
  `$pd = Get-PluginDir `$g.dir; New-Item -ItemType Directory -Path `$pd -Force | Out-Null; `$name = Get-SaName `$g.id
  Remove-Item -LiteralPath (Join-Path `$pd "`$name.off") -Force -ErrorAction SilentlyContinue
  Copy-Item -LiteralPath `$src -Destination (Join-Path `$pd `$name) -Force; `$n++ }
if (-not `$n) { return 'skip: no game on this PC for the SleepAnywhere files in this package' }
"Installed in `$n game(s), switched on (Ctrl+F8 in the game while stopped)"
"@))))
  }
  # background helper (start with the game) and the browser window option
  $tn = [bool]$o.autostart; $mz = [bool]$o.moza; $mp = [string]$o.mozaPath; $ob = [bool]$o.openBrowser; $shOn = [bool]$o.simhub; $shp = [string]$o.simhubPath
  [void]$steps.Add((New-Step 'Start-with-the-game settings' 8 ([scriptblock]::Create(@"
`$cfgPath = Join-Path `$HomeDir 'settings.json'
`$c = Get-HelperCfg; `$c.openBrowser = `$$ob
if (`$$mz -and -not '$(Esc $mp)') { throw 'MOZA Pit House was not found: enter its location or untick that option.' }
if (`$$shOn -and -not '$(Esc $shp)') { throw 'SimHub was not found: enter where SimHubWPF.exe is, or untick that option.' }
Write-Json `$cfgPath `$c
if (`$Test) { `$c.trucknav = `$$tn; `$c.moza = `$$mz; `$c.mozaPath = '$(Esc $mp)'; `$c.simhub = `$$shOn; `$c.simhubPath = '$(Esc $shp)'; `$c.watcher = (`$$tn -or `$$mz -or `$$shOn); Write-Json `$cfgPath `$c; return 'Saved (test)' }
`$a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', '$(Esc $dir)\server\autostart-install.ps1', '-TruckNav', '$(if ($tn) { 'on' } else { 'off' })', '-Moza', '$(if ($mz) { 'on' } else { 'off' })', '-SimHub', '$(if ($shOn) { 'on' } else { 'off' })')
if ('$(Esc $mp)') { `$a += @('-MozaPath', '$(Esc $mp)') }
if ('$(Esc $shp)') { `$a += @('-SimHubPath', '$(Esc $shp)') }
Start-Proc 'powershell' `$a '$(Esc $dir)'
"@))))
  if ($o.shortcuts) {
    [void]$steps.Add((New-Step 'Desktop shortcuts' 2 ([scriptblock]::Create(@"
`$d = Get-DesktopDir
New-Shortcut (Join-Path `$d 'TruckNav Pro.lnk') '$(Esc $dir)\start-trucknav.bat' '' '$(Esc $dir)' 'Start TruckNav Pro' '$(Esc $dir)\web\icon.ico'
New-Shortcut (Join-Path `$d 'TruckNav Pro Setup.lnk') '$(Esc $dir)\TruckNav Pro Setup.bat' '' '$(Esc $dir)' 'Install, update or uninstall TruckNav Pro' '$(Esc $dir)\web\icon.ico'
`$l = New-BrowserLauncher '$(Esc $dir)'; Copy-Item -LiteralPath `$l -Destination (Join-Path `$d 'TruckNav Pro window.lnk') -Force
'Added TruckNav Pro, TruckNav Pro window and TruckNav Pro Setup to the desktop'
"@))))
  } else { [void]$steps.Add((New-Step 'Browser window launcher' 1 ([scriptblock]::Create("`$l = New-BrowserLauncher '$(Esc $dir)'; 'ok'")))) }
  $gd = [ordered]@{}; foreach ($g in $games) { if ($g.manual) { $gd[$g.id] = $g.dir } }
  $script:InstallGameDirs = $gd
  [void]$steps.Add((New-Step 'Finish' 1 ([scriptblock]::Create("Write-Json (Join-Path `$HomeDir 'install.json') ([ordered]@{ dir = '$(Esc $dir)'; version = (Get-Version '$(Esc $PkgDir)'); installedAt = (Get-Date).ToString('s'); gameDirs = `$script:InstallGameDirs }); 'Done'"))))
  Start-Job2 'install' $steps.ToArray() 'Installing TruckNav Pro'
  $script:Job.result = [ordered]@{ dir = $dir; ips = (Get-LanAddresses); port = $AppPort; noGame = (-not $haveGame); noMap = (-not $build.Count -and -not (@($games | Where-Object { Test-Path (Join-Path $HomeDir "data/$($_.id)/meta.json") }).Count)) }
}

# Unpacking a zip with Expand-Archive takes about a minute in Windows PowerShell (one progress update per file);
# .NET's ZipFile does the same in a second or two.
function Expand-ZipFast($zip, $dest) {
  try { Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction Stop; [IO.Compression.ZipFile]::ExtractToDirectory($zip, $dest); return }
  catch { Note "fast unzip failed ($($_.Exception.Message)), using Expand-Archive"; $global:ProgressPreference = 'SilentlyContinue'; Expand-Archive -LiteralPath $zip -DestinationPath $dest -Force }
}
function Unpack-UpdateZip($zip) {
  $x = Join-Path $TempDir ('tnp-update-' + [guid]::NewGuid().ToString('N')); Expand-ZipFast $zip $x
  $f = Get-ChildItem -LiteralPath $x -Recurse -Filter 'version.json' -Depth 3 | Select-Object -First 1
  if ($f) { return $f.DirectoryName }; throw 'That zip does not contain TruckNav Pro.'
}
function Resolve-UpdateSource($src) {
  if (-not $src) { return $PkgDir }
  $src = $src.Trim('"', ' ')
  if (Test-Path -LiteralPath $src -PathType Container) { $f = Get-ChildItem -LiteralPath $src -Recurse -Filter 'version.json' -Depth 2 -ErrorAction SilentlyContinue | Select-Object -First 1; if ($f) { return $f.DirectoryName }; throw 'No TruckNav Pro files found in that folder.' }
  if ($src -like '*.zip' -and (Test-Path -LiteralPath $src)) { return @{ zip = (Resolve-Path -LiteralPath $src).Path } }   # unpacked by the first step
  throw 'Choose the new TruckNav Pro zip file (or its extracted folder).'
}
function New-UpdateJob($o) {
  $inst = Get-InstallDir; if (-not $inst) { throw 'TruckNav Pro is not installed yet: use Install.' }
  $src = Resolve-UpdateSource ([string]$o.source)
  $zip = $(if ($src -is [hashtable]) { $src.zip } else { $null })
  $script:U = @{ src = $(if ($zip) { $null } else { $src }); zip = $zip; inst = $inst; wasRunning = ((Test-ServerRunning) -or (Get-ServerProcs).Count -gt 0); helper = (Get-HelperCfg); rebuild = [bool]$o.rebuildMaps }
  if ($IsWin -and (Test-Path (Join-Path ([Environment]::GetFolderPath('Startup')) 'TruckNav Pro autostart.lnk')) -and -not $script:U.helper.watcher) { $script:U.helper.watcher = $true; $script:U.helper.trucknav = $true }
  $steps = @(
    (New-Step 'Unpack the new version' 3 { if (-not $script:U.zip) { return 'skip: already unpacked' }; $script:U.src = Unpack-UpdateZip $script:U.zip; 'Unpacked' }),
    (New-Step 'Check the new version' 1 { $v = Get-Version $script:U.src; $c = Get-Version $script:U.inst; "Updating from $c to $v" }),
    (New-Step 'Pause the background helper' 2 { Stop-Helper; 'ok' }),
    (New-Step 'Stop TruckNav Pro' 3 { $script:U.closedWindow = ((Close-AppWindow) -gt 0); $w = $(if ($script:U.closedWindow) { ', its window closed' } else { '' }); if (-not $script:U.wasRunning) { if ($w) { return 'Closed its window' }; return 'skip: it was not running' }; Stop-Server; "Stopped$w (the game keeps running)" }),
    (New-Step 'Copy the new files' 6 { Copy-AppFilesStep $script:U.src $script:U.inst }),
    (New-Step 'Check your maps' 1 {
      # decided now, with the new version in place: which maps need new details (or a full rebuild if asked)
      $extra = @()
      if ($script:U.rebuild) { foreach ($g in @((Games-Now $null) | Where-Object { $_.dir -and (Test-Path (Join-Path $HomeDir "data/$($_.id)/meta.json")) })) { $extra += Map-Steps $g $script:U.inst } }
      else { $extra = Refresh-MapSteps $script:U.inst }
      if (-not $extra.Count) { return 'skip: your maps are up to date' }
      $j = $script:Job; $j.steps = Get-FlatSteps (@($j.steps[0..$j.cur]) + @(Get-FlatSteps $extra) + @($j.steps[($j.cur + 1)..($j.steps.Count - 1)]))
      "$($extra.Count) map step(s) added"
    }),
    (New-Step 'Update the game plugins' 10 {
      $new = Get-FileHashText (Join-Path $script:U.src 'plugin/rignav_gps.dll'); $stale = @()
      foreach ($g in (Games-Now $null)) { if ($g.dir) { $pd = Get-PluginDir $g.dir; $cur = Join-Path $pd 'rignav_gps.dll'; if ((Test-Path $cur) -and (Get-FileHashText $cur) -ne $new) { $stale += $g } } }
      if (-not $stale.Count) { return 'skip: already up to date' }
      if (Test-GameRunning) { return 'skip: the GPS plugin has an update; the game is running, so run Update again later with the game closed' }
      foreach ($g in $stale) { Copy-Item (Join-Path $script:U.src 'plugin/rignav_gps.dll') (Join-Path (Get-PluginDir $g.dir) 'rignav_gps.dll') -Force }
      "Updated in $($stale.Count) game(s)"
    }),
    (New-Step 'Update SleepAnywhere' 2 {
      # keeps it switched the way it was. 2.21.1: also put in the first time, when the personal folder was added to a
      # TruckNav Pro that was installed before. Not when it was taken out with Uninstall
      $gone = Test-Path -LiteralPath (Join-Path $HomeDir 'sleepanywhere-removed')
      $n = 0; $busy = $false
      foreach ($g in (Games-Now $null)) { if (-not $g.dir) { continue }
        $src = Get-SaSource $script:U.src $g.id; if (-not $src) { continue }
        $st = Get-SaState $g.dir $g.id; if ($st -eq 'none' -and $gone) { continue }
        $dst = Join-Path (Get-PluginDir $g.dir) ((Get-SaName $g.id) + $(if ($st -eq 'off') { '.off' } else { '' }))
        if ((Get-FileHashText $dst) -eq (Get-FileHashText $src)) { continue }
        if (Test-GameRunning) { $busy = $true; continue }
        New-Item -ItemType Directory -Path (Split-Path -Parent $dst) -Force | Out-Null
        Copy-Item -LiteralPath $src -Destination $dst -Force; $n++ }
      if ($busy) { return 'skip: SleepAnywhere has a new copy; the game is running, so run Update again later with the game closed' }
      if (-not $n) { return 'skip: nothing to update' }
      "Updated in $n game(s)"
    }),
    (New-Step 'Start the background helper again' 2 { if (-not $script:U.helper.watcher) { return 'skip: not used' }; if (Start-Helper) { 'ok' } else { 'skip: not set up' } }),
    (New-Step 'Start TruckNav Pro again' 12 {
      # an old version still running (it was missed, or came back): end it, so the new version starts
      $newV = Get-Version $script:U.inst; $runV = Get-RunningVersion
      if (((Test-ServerRunning) -and $runV -ne $newV) -or (-not (Test-ServerRunning) -and (Get-ServerProcs).Count -gt 0)) { Stop-Server; $script:U.wasRunning = $true }
      if (-not $script:U.wasRunning) { return 'skip: it was not running before' }
      # the helper starts it by itself if the game is running; otherwise (or if it doesn't within a few seconds) start it here
      if ($script:U.helper.watcher -and $script:U.helper.trucknav -and (Test-GameRunning)) { Set-Content -Path (Join-Path $HomeDir 'skip-browser-once') -Value '1'; for ($i = 0; $i -lt 40 -and -not (Test-ServerRunning); $i++) { Start-Sleep -Milliseconds 250 } }
      if (-not (Test-ServerRunning)) { Start-Server $script:U.inst -NoBrowser; for ($i = 0; $i -lt 40 -and -not (Test-ServerRunning); $i++) { Start-Sleep -Milliseconds 250 } }
      if ((Test-ServerRunning) -and (Get-RunningVersion) -and (Get-RunningVersion) -ne $newV) { Stop-Server; Start-Server $script:U.inst -NoBrowser; for ($i = 0; $i -lt 40 -and -not (Test-ServerRunning); $i++) { Start-Sleep -Milliseconds 250 } }
      if ((Test-ServerRunning) -and $script:U.closedWindow) { Open-AppWindow; return "Running $newV, its window opened again. The iPad reloads by itself." }
      if (Test-ServerRunning) { "Running $newV. The iPad reloads by itself." } else { throw 'TruckNav Pro did not start. Start it with the desktop shortcut.' }
    }),
    # gameDirs: the game folders typed in Setup, kept (2.21.1)
    (New-Step 'Finish' 1 { $i = Read-Json (Join-Path $HomeDir 'install.json'); Write-Json (Join-Path $HomeDir 'install.json') ([ordered]@{ dir = $script:U.inst; version = (Get-Version $script:U.inst); installedAt = $(if ($i) { $i.installedAt } else { (Get-Date).ToString('s') }); updatedAt = (Get-Date).ToString('s'); gameDirs = $(if ($i) { $i.gameDirs } else { $null }) }); 'Done' })
  )
  Start-Job2 'update' $steps 'Updating TruckNav Pro'
}
function New-RefreshMapsJob($o) {
  $inst = Get-InstallDir; if (-not $inst) { throw 'TruckNav Pro is not installed yet: use Install.' }
  $extra = Refresh-MapSteps $inst -All
  if (-not $extra.Count) { throw 'No maps to refresh yet: use Install and tick a game under Maps.' }
  $script:U = @{ inst = $inst; wasRunning = (Test-ServerRunning) }
  $steps = @((New-Step 'Stop TruckNav Pro' 3 { if (-not $script:U.wasRunning) { return 'skip: it was not running' }; Stop-Server; 'Stopped (the game keeps running)' })) + $extra + @(
    (New-Step 'Start TruckNav Pro again' 8 {
      if (-not $script:U.wasRunning) { return 'skip: it was not running before' }
      Set-Content -Path (Join-Path $HomeDir 'skip-browser-once') -Value '1'
      Start-Server $script:U.inst -NoBrowser; for ($i = 0; $i -lt 40 -and -not (Test-ServerRunning); $i++) { Start-Sleep -Milliseconds 250 }
      if (Test-ServerRunning) { 'Running again. The iPad reconnects by itself.' } else { throw 'TruckNav Pro did not start. Start it with the desktop shortcut.' }
    }))
  Start-Job2 'maps' $steps 'Refreshing your maps'
}
function New-UninstallJob($o) {
  $inst = Get-InstallDir
  $steps = @()
  $steps += New-Step 'Turn off start-with-the-game' 5 {
    Stop-Helper
    if (-not $Test) { Unregister-ScheduledTask -TaskName 'TruckNav Pro helper' -Confirm:$false -ErrorAction SilentlyContinue; Remove-Item (Join-Path ([Environment]::GetFolderPath('Startup')) 'TruckNav Pro autostart.lnk') -ErrorAction SilentlyContinue }
    $c = Get-HelperCfg; $c.trucknav = $false; $c.moza = $false; $c.simhub = $false; $c.watcher = $false; $c.openBrowser = $false; Write-Json (Join-Path $HomeDir 'settings.json') $c; 'Off'
  }
  $steps += New-Step 'Stop TruckNav Pro' 3 { if (Test-ServerRunning) { Stop-Server; 'Stopped' } else { 'skip: not running' } }
  if ($o.gps -or $o.telemetry -or $o.sleepAnywhere) {
    $rmTel = [bool]$o.telemetry; $rmGps = [bool]$o.gps; $rmSa = [bool]$o.sleepAnywhere
    $steps += New-Step 'Remove the game plugins' 3 ([scriptblock]::Create(@"
if (Test-GameRunning) { throw 'Close ATS / ETS2 first, then click Retry.' }
`$n = 0
foreach (`$g in (Games-Now `$null)) { if (-not `$g.dir) { continue }; `$pd = Get-PluginDir `$g.dir
  if (`$$rmGps) { `$f = Join-Path `$pd 'rignav_gps.dll'; if (Test-Path `$f) { Remove-Item `$f -Force; `$n++ } }
  if (`$$rmTel) { `$f = Join-Path `$pd 'scs-telemetry.dll'; if (Test-Path `$f) { Remove-Item `$f -Force; `$n++ } }
  if (`$$rmSa) { foreach (`$x in @((Get-SaName `$g.id), ((Get-SaName `$g.id) + '.off'))) { `$f = Join-Path `$pd `$x; if (Test-Path `$f) { Remove-Item `$f -Force; `$n++ } } } }
if (`$$rmSa) { Set-Content -LiteralPath (Join-Path `$HomeDir 'sleepanywhere-removed') -Value '1' }   # Update leaves it out from now on
"Removed `$n file(s)"
"@))
  }
  if ($o.shortcuts) { $steps += New-Step 'Remove desktop shortcuts' 1 { $d = Get-DesktopDir; foreach ($n in 'TruckNav Pro.lnk', 'TruckNav Pro window.lnk', 'TruckNav Pro Setup.lnk') { Remove-Item -LiteralPath (Join-Path $d $n) -Force -ErrorAction SilentlyContinue }; 'Removed' } }
  if ($o.maps) { $steps += New-Step 'Delete the maps and the map unpacker' 20 { foreach ($n in 'data', 'unpacker', 'work') { $p = Join-Path $HomeDir $n; if (Test-Path $p) { Remove-Item -LiteralPath $p -Recurse -Force } }; 'Deleted' } }
  if ($o.program -and $inst) {
    $script:UninstallDir = $inst
    $steps += New-Step 'Delete the TruckNav Pro folder' 3 {
      $inst = $script:UninstallDir
      Remove-Item -LiteralPath (Join-Path $HomeDir 'install.json') -Force -ErrorAction SilentlyContinue
      Remove-Item -LiteralPath (Join-Path $HomeDir 'TruckNav Pro window.lnk') -Force -ErrorAction SilentlyContinue
      # Setup may be running from inside that folder: delete it a few seconds after Setup closes
      if ($PkgDir.StartsWith($inst, [StringComparison]::OrdinalIgnoreCase)) { $script:DeleteAfterExit = $inst; return 'It will be deleted when you close Setup' }
      Remove-Item -LiteralPath $inst -Recurse -Force; "Deleted $inst"
    }
  }
  Start-Job2 'uninstall' $steps 'Uninstalling TruckNav Pro'
}

# ============================================================ web server
# Another Setup engine may still hold the port. If it answers, it is in use: leave it. If it doesn't answer
# (stuck), end it, so running Setup again always gives a working window.
function Test-SetupPing($sec) {
  try { $rq = [Net.HttpWebRequest]::Create("http://127.0.0.1:$Port/api/ping"); $rq.Timeout = $sec * 1000; $rq.Proxy = $null; $rs = $rq.GetResponse(); $rs.Close(); return $true } catch { return $false }
}
function Stop-OtherSetup {
  if ($Test -or -not $IsWin) { return 0 }
  $n = 0
  foreach ($p in @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -match 'setup[\\/]setup\.ps1' })) {
    try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop; $n++ } catch {}
  }
  return $n
}
$listener = New-Object Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
try { $listener.Start() } catch {
  if (Test-SetupPing 4) { Note "port $Port busy - another Setup is running and answering: leaving it"; exit 0 }
  $n = Stop-OtherSetup; Note "port $Port busy and the Setup there doesn't answer: ended $n stuck Setup process(es)"
  Start-Sleep -Seconds 2
  $listener = New-Object Net.HttpListener; $listener.Prefixes.Add("http://127.0.0.1:$Port/")
  try { $listener.Start() } catch { Note "port $Port still busy: $($_.Exception.Message)"; exit 1 }
}
Load-CheckCache   # show the last results right away...
Start-SlowCheck   # ...while checking the PC again in the background
Note "setup started (package $PkgDir, version $(Get-Version $PkgDir))"
$script:lastSeen = Get-Date; $script:quit = $false; $script:DeleteAfterExit = $null

function Send($ctx, $code, $body, $type = 'application/json; charset=utf-8') {
  $b = [Text.Encoding]::UTF8.GetBytes([string]$body)
  $ctx.Response.StatusCode = $code; $ctx.Response.ContentType = $type; $ctx.Response.Headers['Cache-Control'] = 'no-store'
  $ctx.Response.ContentLength64 = $b.Length; $ctx.Response.OutputStream.Write($b, 0, $b.Length); $ctx.Response.OutputStream.Close()
}
function SendJson($ctx, $o, $code = 200) { Send $ctx $code ($o | ConvertTo-Json -Depth 8 -Compress) }
function Read-Body($ctx) { $r = New-Object IO.StreamReader($ctx.Request.InputStream, [Text.Encoding]::UTF8); $t = $r.ReadToEnd(); if ($t) { return $t | ConvertFrom-Json }; return [pscustomobject]@{} }

function Handle($ctx) {
  $path = $ctx.Request.Url.AbsolutePath; $method = $ctx.Request.HttpMethod
  $script:lastSeen = Get-Date
  try {
    switch -regex ($path) {
      '^/$' { $b = [IO.File]::ReadAllBytes((Join-Path $SetupDir 'ui.html')); $ctx.Response.StatusCode = 200; $ctx.Response.ContentType = 'text/html; charset=utf-8'; $ctx.Response.Headers['Cache-Control'] = 'no-store'; $ctx.Response.ContentLength64 = $b.Length; $ctx.Response.OutputStream.Write($b, 0, $b.Length); $ctx.Response.OutputStream.Close(); return }
      '^/icon.png$' { $b = [IO.File]::ReadAllBytes((Join-Path $PkgDir 'web/icon.png')); $ctx.Response.ContentType = 'image/png'; $ctx.Response.OutputStream.Write($b, 0, $b.Length); $ctx.Response.OutputStream.Close(); return }
      '^/i18n\.js$' { $b = [IO.File]::ReadAllBytes((Join-Path $PkgDir 'web/i18n.js')); $ctx.Response.ContentType = 'text/javascript; charset=utf-8'; $ctx.Response.Headers['Cache-Control'] = 'no-store'; $ctx.Response.ContentLength64 = $b.Length; $ctx.Response.OutputStream.Write($b, 0, $b.Length); $ctx.Response.OutputStream.Close(); return }
      '^/i18n/([A-Za-z-]+)\.json$' { $f = Join-Path $PkgDir ('web/i18n/' + $Matches[1] + '.json'); if (-not (Test-Path $f)) { Send $ctx 404 '{}'; return }; $b = [IO.File]::ReadAllBytes($f); $ctx.Response.ContentType = 'application/json; charset=utf-8'; $ctx.Response.ContentLength64 = $b.Length; $ctx.Response.OutputStream.Write($b, 0, $b.Length); $ctx.Response.OutputStream.Close(); return }
      '^/api/config$' { $c = Read-Json (Join-Path $HomeDir 'settings.json'); SendJson $ctx @{ lang = $(if ($c -and $c.lang) { [string]$c.lang } else { '' }) }; return }
      '^/api/lang$' { # the language chosen in Setup: also the app's default language
        $b = Read-Body $ctx; $l = [string]$b.lang
        if ($l -notmatch '^(en|de|fr|es|it|pl|nl|pt-BR)?$') { SendJson $ctx @{ error = 'unknown language' } 400; return }
        $p = Join-Path $HomeDir 'settings.json'; $c = Read-Json $p; $h = [ordered]@{}
        if ($c) { foreach ($pr in $c.PSObject.Properties) { $h[$pr.Name] = $pr.Value } }
        $h['lang'] = $l; New-Item -ItemType Directory -Force -Path $HomeDir | Out-Null; Write-Json $p $h
        Note "language: $(if ($l) { $l } else { 'automatic' })"; SendJson $ctx @{ ok = $true }; return }
      '^/api/ping$' { SendJson $ctx @{ ok = $true; pkg = $PkgDir; version = (Get-Version $PkgDir); busy = [bool]($script:Job -and $script:Job.state -eq 'running') }; return }
      '^/api/checkgame$' { $ok = Test-GameFolder $ctx.Request.QueryString['path']; SendJson $ctx @{ ok = [bool]$ok; dir = $ok }; return }
      '^/api/status$' { SendJson $ctx (Get-Status -Fresh:([bool]$ctx.Request.QueryString['fresh'])); return }
      '^/api/progress$' {
        $p = Get-Progress; if ($p) { $since = [int]$ctx.Request.QueryString['log']; $l = $script:Job.log.ToString(); if ($since -gt $l.Length) { $since = 0 }; $p.log = $l.Substring($since); $p.logLen = $l.Length }
        SendJson $ctx $p; return
      }
      '^/api/(install|update|uninstall|refreshmaps)$' {
        if ($method -ne 'POST') { break }
        if ($script:Job -and $script:Job.state -eq 'running') { SendJson $ctx @{ error = 'Something is already running.' } 409; return }
        $o = Read-Body $ctx
        switch ($Matches[1]) { 'install' { New-InstallJob $o } 'update' { New-UpdateJob $o } 'uninstall' { New-UninstallJob $o } 'refreshmaps' { New-RefreshMapsJob $o } }
        SendJson $ctx @{ ok = $true; progress = (Get-Progress) }; return
      }
      '^/api/retry$' { if ($script:Job -and $script:Job.state -eq 'failed') { $s = $script:Job.steps[$script:Job.cur]; $s.status = 'waiting'; $s.detail = ''; $script:Job.cur--; $script:Job.cancel = $false; $script:Job.state = 'running' }; SendJson $ctx @{ ok = $true }; return }
      '^/api/cancel$' {
        $j = $script:Job
        if ($j -and $j.state -eq 'running') { $j.cancel = $true; if ($j.run) { if ($IsWin) { & taskkill.exe /PID $j.run.proc.Id /T /F | Out-Null } else { try { $j.run.proc.Kill() } catch {} } } }
        SendJson $ctx @{ ok = $true }; return
      }
      '^/api/clear$' { if ($script:Job -and $script:Job.state -ne 'running') { $script:Job = $null }; SendJson $ctx @{ ok = $true }; return }
      '^/api/start-server$' { $i = Get-InstallDir; if ($i -and -not (Test-ServerRunning)) { Start-Server $i }; SendJson $ctx @{ ok = $true }; return }
      '^/api/open-window$' { $l = Join-Path $HomeDir 'TruckNav Pro window.lnk'; if ($IsWin -and (Test-Path $l)) { Start-Process explorer.exe "`"$l`"" }; SendJson $ctx @{ ok = $true }; return }
      '^/api/quit$' { $script:quit = $true; SendJson $ctx @{ ok = $true }; Note 'closed from the window'; return }
    }
    Send $ctx 404 '{"error":"not found"}'
  } catch {
    Note "request error $path : $($_.Exception.Message)"
    try { SendJson $ctx @{ error = $_.Exception.Message } 400 } catch {}
  }
}

# The main loop must never stop because of one bad request or step: each part is guarded and errors are logged.
# Windows (Edge's efficiency mode, a handheld on battery, sleep) can pause a window in the background for minutes,
# so Setup only stops by itself after a long quiet time, and keeps a finished or failed job's result even longer.
$pending = $listener.GetContextAsync(); $errCount = 0
while (-not $script:quit) {
  try {
    $got = $false; try { $got = $pending.Wait(150) } catch { Note "listener: $($_.Exception.InnerException.Message)"; $pending = $listener.GetContextAsync() }
    if ($got) { $ctx = $null; try { $ctx = $pending.Result } catch {}; $pending = $listener.GetContextAsync(); if ($ctx) { Handle $ctx }; $script:lastSeen = Get-Date }
    try { Pump-Job } catch {
      Note "job error: $($_.Exception.Message)"
      $j = $script:Job; if ($j -and $j.state -eq 'running') { $s = $(if ($j.cur -ge 0 -and $j.cur -lt $j.steps.Count) { $j.steps[$j.cur] } else { $null }); if ($s) { $s.status = 'failed'; $s.detail = $_.Exception.Message }; $j.run = $null; $j.state = 'failed' }
    }
    try { Pump-Check } catch { Note "check error: $($_.Exception.Message)"; $script:CheckRun = $null }
    # the setup window was closed: stop when nothing is running
    $running = ($script:Job -and $script:Job.state -eq 'running') -or $script:CheckRun
    $limit = $(if ($script:Job) { 1800 } else { 600 })
    if (-not $running -and ((Get-Date) - $script:lastSeen).TotalSeconds -gt $limit) { Note 'window closed - exiting'; break }
    $errCount = 0
  } catch {
    $errCount++; Note "main loop error: $($_.Exception.Message)"
    if ($errCount -gt 50) { Note 'too many errors - exiting'; break }
    Start-Sleep -Milliseconds 200
  }
}
$listener.Stop()
if ($script:DeleteAfterExit -and $IsWin) {
  Set-Location $TempDir
  Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', "timeout /t 4 /nobreak >nul & rmdir /s /q `"$($script:DeleteAfterExit)`"" -WindowStyle Hidden
}
Note 'setup stopped'

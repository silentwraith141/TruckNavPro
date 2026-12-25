# TruckNav Pro background helper (runs hidden as a Windows scheduled task at sign-in).
# While ATS or ETS2 is running it can:
#   - start TruckNav Pro in a minimized window          (enable-autostart.bat / disable-autostart.bat)
#   - start MOZA Pit House                              (enable-moza.bat / disable-moza.bat)
#   - start SimHub                                      (enable-simhub.bat / disable-simhub.bat)
# About a minute after the game closes it stops what it started.
# Settings: %LOCALAPPDATA%\TruckNavPro\settings.json (also changeable on the iPad: Settings > System).
# Log:      %LOCALAPPDATA%\TruckNavPro\autostart.log

$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$home2 = Join-Path $env:LOCALAPPDATA 'TruckNavPro'
$cfgPath = Join-Path $home2 'settings.json'
$logPath = Join-Path $home2 'autostart.log'
$port = 8091
$grace = if ($env:TNP_HELPER_GRACE) { [int]$env:TNP_HELPER_GRACE } else { 60 }   # seconds after the game closes
$tick = if ($env:TNP_HELPER_TICK) { [int]$env:TNP_HELPER_TICK } else { 5 }
New-Item -ItemType Directory -Path $home2 -Force | Out-Null
. (Join-Path $root 'server\find-pithouse.ps1')
. (Join-Path $root 'server\find-simhub.ps1')

# only one copy of this helper at a time
$created = $false
$mutex = [System.Threading.Mutex]::new($true, 'TruckNavProAutostartWatcher', [ref]$created)
if (-not $created) { exit }

function Log($msg) {
  try {
    if ((Test-Path $logPath) -and (Get-Item $logPath).Length -gt 200KB) { Move-Item $logPath "$logPath.old" -Force }
    Add-Content -Path $logPath -Value ("{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $msg)
  } catch {}
}
function Get-Cfg {
  $c = @{ trucknav = $true; moza = $false; mozaPath = ''; mozaClose = $true; simhub = $false; simhubPath = ''; simhubClose = $true }
  try { $j = Get-Content $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json; foreach ($p in $j.PSObject.Properties) { $c[$p.Name] = $p.Value } } catch {}
  return $c
}
function Test-PortInUse { return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) }

# SimHub (2.13.8): started once per game session if it isn't open already; closed after the game only if we started it
$sh = @{ handled = $false; ours = $false }
function SimHub-Start($cfg) {
  $sh.handled = $true
  $exe = [string]$cfg.simhubPath
  if (-not (Test-SimHubExe $exe)) {
    $found = Find-SimHub
    if ($found) {
      Log "SimHub: using $found (was: $exe)"; $exe = $found
      try { $c2 = Get-Content -LiteralPath $cfgPath -Raw | ConvertFrom-Json; $c2.simhubPath = $found; $c2 | ConvertTo-Json | Set-Content -LiteralPath $cfgPath -Encoding UTF8 } catch {}
    }
  }
  if (-not (Test-SimHubExe $exe)) { Log 'SimHub: program not found - run enable-simhub.bat again'; return }
  $name = [IO.Path]::GetFileNameWithoutExtension($exe)
  if (Get-Process -Name $name -ErrorAction SilentlyContinue) {
    $sh.ours = -not $script:shMine
    if ($script:shMine) { Log 'SimHub was already open before the game: leaving it alone'; return }
    # running in the tray (left over from an earlier game, 2.14.4): brought up on screen, closed again after the game
    if (-not (Test-OnScreen $name)) { try { [void](Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe) -ErrorAction Stop) } catch {} }
    Log 'SimHub was running in the background: shown for the game, will close it after'; return
  }
  try { [void](Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe) -PassThru -ErrorAction Stop); $sh.ours = $true; Log 'game detected: started SimHub' }
  catch { Log "SimHub could not start: $($_.Exception.Message)" }
}
function SimHub-Stop($cfg) {
  if ($sh.ours -and $cfg.simhubClose -and $cfg.simhubPath) {
    $name = [IO.Path]::GetFileNameWithoutExtension([string]$cfg.simhubPath)
    foreach ($p in @(Get-Process -Name $name -ErrorAction SilentlyContinue)) { [void]$p.CloseMainWindow() }   # ask it to close nicely (it saves its settings)
    $t = 0; while ($t -lt [math]::Min(20, $grace) -and (Get-Process -Name $name -ErrorAction SilentlyContinue)) { Start-Sleep -Seconds 1; $t++ }
    $left = @(Get-Process -Name $name -ErrorAction SilentlyContinue)
    if ($left.Count) { $left | Stop-Process -Force -ErrorAction SilentlyContinue }   # it hides in the tray instead of closing
    if (Get-Process -Name $name -ErrorAction SilentlyContinue) { Log 'game closed: could not close SimHub' } else { Log 'game closed: closed SimHub' }
  }
  $sh.handled = $false; $sh.ours = $false
}

# The TruckNav Pro window on this PC (2.14.3): the Edge / Chrome app window titled exactly "TruckNav Pro" (a normal
# browser tab is named "TruckNav Pro - ..." and is left alone). Closed after the game, with TruckNav Pro itself.
function Close-AppWindow { return (AppWindows $true) }
function Test-AppWindow { return ((AppWindows $false) -gt 0) }
function AppWindows($close) {
  try {
    if (-not ('TnpWin2' -as [type])) {
      Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class TnpWin2 {
  delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static int Find(string title, int[] pids, bool close) {
    var set = new HashSet<uint>(); foreach (var p in pids) set.Add((uint)p);
    int n = 0;
    EnumWindows(delegate (IntPtr h, IntPtr p) {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(256); GetWindowText(h, sb, 256);
      if (sb.ToString() != title) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (!set.Contains(pid)) return true;
      if (close) PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero); n++; return true;
    }, IntPtr.Zero);
    return n;
  }
}
'@
    }
    $pids = @(Get-Process -Name 'msedge', 'chrome' -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
    if (-not $pids.Count) { return 0 }
    if ($close) { [void][TnpWin2]::Find('TruckNav Pro Gauges', [int[]]$pids, $true) }   # the gauge cluster too (2.21.1)
    return [TnpWin2]::Find('TruckNav Pro', [int[]]$pids, [bool]$close)
  } catch { return 0 }
}
# every TruckNav Pro server running (by its command line): started by this helper, by Setup after an Update, or by hand
function Stop-AllServers {
  $n = 0
  foreach ($p in @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match 'server[\\/]server\.mjs' })) {
    $t = $p.ProcessId; $par = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)" -ErrorAction SilentlyContinue
    if ($par -and $par.Name -eq 'cmd.exe') { $t = $par.ProcessId }
    & taskkill.exe /PID $t /T /F 2>$null | Out-Null; $n++
  }
  return $n
}
$exeName = { param($path) if ($path) { [IO.Path]::GetFileNameWithoutExtension([string]$path) } else { '' } }
# an app with a window on screen (not just running in the tray, left over from an earlier game)
function Test-OnScreen($name) { return [bool](@(Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }).Count) }
function Open-AppWindow {
  $l = Join-Path $home2 'TruckNav Pro window.lnk'
  if (Test-Path $l) { Start-Process explorer.exe "`"$l`"" } else { Start-Process explorer.exe "http://localhost:$port/" }
}

Log "helper started (app folder: $root)"
$server = $null; $goneSince = $null; $gameSession = $false; $winChecked = $false; $winWait = $null
$mozaProc = $null; $mozaOurs = $false; $mozaHandled = $false
# MOZA / SimHub you had open yourself before the game started are left alone after it (2.14.4: decided by what was on screen
# open while no game was running, so a helper restarted mid-game, like after an Update, still closes what it opened)
$mozaMine = $false; $shMine = $false

while ($true) {
  $cfg = Get-Cfg
  $game = Get-Process -Name 'amtrucks', 'eurotrucks2' -ErrorAction SilentlyContinue
  $ours = ($server -ne $null) -and (-not $server.HasExited)

  if (-not $game -and -not $gameSession) {
    $mn = & $exeName $cfg.mozaPath; $sn = & $exeName $cfg.simhubPath
    $mozaMine = [bool]($mn -and (Test-OnScreen $mn)) # open on screen before the game: yours. In the tray only: left over
    $shMine = [bool]($sn -and (Test-OnScreen $sn))
  }
  if ($game) {
    $goneSince = $null; $gameSession = $true
    # TruckNav Pro (unless it is already running: ours, or started by hand)
    if ($cfg.trucknav -and -not $ours -and -not (Test-PortInUse)) {
      $server = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'title TruckNav Pro && node server\server.mjs' `
        -WorkingDirectory $root -WindowStyle Minimized -PassThru
      Log 'game detected: started TruckNav Pro'; $winChecked = $false
    }
    # its window on this PC (2.14.4): once per game, if it isn't open (TruckNav Pro was already running, or it opened
    # none), give it a few seconds to open its own first
    if ($cfg.trucknav -and $cfg.openBrowser -and -not $winChecked -and (Test-PortInUse)) {
      if ($winWait -eq $null) { $winWait = Get-Date }
      elseif (((Get-Date) - $winWait).TotalSeconds -ge 12) { $winChecked = $true; $winWait = $null; if (-not (Test-AppWindow)) { Open-AppWindow; Log 'game detected: opened the TruckNav Pro window' } }
    }
    # MOZA Pit House, once per game session
    if ($cfg.moza -and -not $mozaHandled) {
      $mozaHandled = $true
      $exe = [string]$cfg.mozaPath
      if (-not (Test-PitHouseExe $exe)) { # missing, or an older version saved the installer instead of the app: find the app again
        $found = Find-PitHouse
        if ($found) {
          Log "MOZA Pit House: using $found (was: $exe)"; $exe = $found
          try { $c2 = Get-Content -LiteralPath $cfgPath -Raw | ConvertFrom-Json; $c2.mozaPath = $found; $c2 | ConvertTo-Json | Set-Content -LiteralPath $cfgPath -Encoding UTF8 } catch {}
        }
      }
      if (-not (Test-PitHouseExe $exe)) { Log 'MOZA Pit House: program not found - run enable-moza.bat again' }
      else {
        $name = [IO.Path]::GetFileNameWithoutExtension($exe)
        if (Get-Process -Name $name -ErrorAction SilentlyContinue) {
          $mozaOurs = -not $mozaMine
          if ($mozaMine) { Log 'MOZA Pit House was already open before the game: leaving it alone' }
          else { # running in the tray (left over from an earlier game): brought up on screen, closed again after
            if (-not (Test-OnScreen $name)) { try { [void](Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe) -ErrorAction Stop) } catch {} }
            Log 'MOZA Pit House was running in the background: shown for the game, will close it after'
          }
        }
        else {
          try {
            $mozaProc = Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe) -PassThru -ErrorAction Stop
            $mozaOurs = $true; Log 'game detected: started MOZA Pit House'
          } catch { Log "MOZA Pit House could not start: $($_.Exception.Message)" }
        }
      }
    }
    if ($cfg.simhub -and -not $sh.handled) { SimHub-Start $cfg }
  }
  elseif ($ours -or $mozaHandled -or $sh.handled -or $gameSession) {
    if ($goneSince -eq $null) { $goneSince = Get-Date }
    elseif (((Get-Date) - $goneSince).TotalSeconds -gt $grace) {
      if ($cfg.trucknav) { # TruckNav Pro and its window (2.14.3), however it was started; the next game starts it again
        $w = Close-AppWindow; $k = Stop-AllServers; $server = $null
        if ($w -or $k) { Log "game closed: stopped TruckNav Pro$(if ($w) { ' and closed its window' })" }
      } elseif ($ours) { & taskkill.exe /PID $server.Id /T /F | Out-Null; $server = $null; Log 'game closed: stopped TruckNav Pro' }
      if ($mozaOurs -and $cfg.mozaClose -and $cfg.mozaPath) {
        $name = [IO.Path]::GetFileNameWithoutExtension([string]$cfg.mozaPath)
        $procs = @(Get-Process -Name $name -ErrorAction SilentlyContinue)
        foreach ($p in $procs) { [void]$p.CloseMainWindow() }                 # ask it to close nicely first
        $t = 0; while ($t -lt [math]::Min(15, $grace) -and (Get-Process -Name $name -ErrorAction SilentlyContinue)) { Start-Sleep -Seconds 1; $t++ }
        $left = @(Get-Process -Name $name -ErrorAction SilentlyContinue)
        if ($left.Count) { $left | Stop-Process -Force -ErrorAction SilentlyContinue }  # it may hide in the tray instead of closing
        if (Get-Process -Name $name -ErrorAction SilentlyContinue) { Log 'game closed: could not close MOZA Pit House' } else { Log 'game closed: closed MOZA Pit House' }
      }
      if ($sh.handled) { SimHub-Stop $cfg }
      $mozaHandled = $false; $mozaOurs = $false; $mozaProc = $null; $goneSince = $null; $gameSession = $false; $winChecked = $false; $winWait = $null
    }
  }
  Start-Sleep -Seconds $tick
}

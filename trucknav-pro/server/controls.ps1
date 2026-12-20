# Reads button boxes, wheels and other game controllers (Windows joystick API) and chosen keyboard keys, and prints
# one JSON line per press for TruckNav Pro. It works while the game has focus. Read-only: it never sends input anywhere.
#   {"t":"btn","dev":"<vendor>:<product>:<name>","name":"<name>","b":7}     button 7 pressed (hat directions are b 101-104)
#   {"t":"key","vk":120,"name":"F9"}                                         keyboard key pressed (only keys you assigned, or any while learning)
#   {"t":"devs","list":[...],"nb":[...]}                                     controllers found and their button counts (at start and when it changes)
# The Windows joystick API reads a controller's first 32 buttons; higher ones (some wheels and button boxes) aren't seen.
# Commands on stdin: "keys 120,121" = keys to watch; "learn 1" / "learn 0" = watch every key for one assignment.
param([switch]$Test, [int]$ParentPid = 0)
$ErrorActionPreference = 'Stop'
if (-not $Test) {
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public static class TnpJoy {
  [StructLayout(LayoutKind.Sequential)] public struct JOYINFOEX { public int dwSize, dwFlags, dwXpos, dwYpos, dwZpos, dwRpos, dwUpos, dwVpos, dwButtons, dwButtonNumber, dwPOV, dwReserved1, dwReserved2; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct JOYCAPSW {
    public ushort wMid, wPid; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szPname;
    public uint wXmin, wXmax, wYmin, wYmax, wZmin, wZmax, wNumButtons, wPeriodMin, wPeriodMax, wRmin, wRmax, wUmin, wUmax, wVmin, wVmax, wCaps, wMaxAxes, wNumAxes, wMaxButtons;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szRegKey; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szOEMVxD; }
  [DllImport("winmm.dll")] public static extern int joyGetPosEx(int id, ref JOYINFOEX ji);
  [DllImport("winmm.dll", CharSet = CharSet.Unicode)] public static extern int joyGetDevCapsW(IntPtr id, ref JOYCAPSW caps, int size);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vk);
  public static int Read(int id, out int buttons, out int pov) {
    JOYINFOEX ji = new JOYINFOEX(); ji.dwSize = Marshal.SizeOf(ji); ji.dwFlags = 0xFF; // JOY_RETURNALL
    int r = joyGetPosEx(id, ref ji); buttons = ji.dwButtons; pov = ji.dwPOV; return r; }
  public static string Name(int id, out int vid, out int pid, out int nb) {
    JOYCAPSW c = new JOYCAPSW(); int r = joyGetDevCapsW((IntPtr)id, ref c, Marshal.SizeOf(c));
    vid = c.wMid; pid = c.wPid; nb = (int)c.wNumButtons; return r == 0 ? c.szPname : null; }
}
"@
}
function Out-Line($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush() }
$keyNames = @{ 8='Backspace'; 9='Tab'; 13='Enter'; 19='Pause'; 20='Caps Lock'; 32='Space'; 33='Page Up'; 34='Page Down'; 35='End'; 36='Home'; 37='Left'; 38='Up'; 39='Right'; 40='Down'; 45='Insert'; 46='Delete'; 106='Num *'; 107='Num +'; 109='Num -'; 110='Num .'; 111='Num /'; 144='Num Lock'; 145='Scroll Lock'; 186=';'; 187='='; 188=','; 189='-'; 190='.'; 191='/'; 192='`'; 219='['; 220='\'; 221=']'; 222="'" }
function Key-Name([int]$vk) {
  if ($keyNames.ContainsKey($vk)) { return $keyNames[$vk] }
  if ($vk -ge 48 -and $vk -le 57) { return [string][char]$vk }
  if ($vk -ge 65 -and $vk -le 90) { return [string][char]$vk }
  if ($vk -ge 96 -and $vk -le 105) { return "Num $($vk - 96)" }
  if ($vk -ge 112 -and $vk -le 135) { return "F$($vk - 111)" }
  return "Key $vk"
}
# keys never offered while learning: mouse buttons, Shift/Ctrl/Alt on their own, Windows keys, Escape
$skipKeys = @(1, 2, 4, 5, 6, 16, 17, 18, 27, 91, 92, 93, 160, 161, 162, 163, 164, 165)

$watch = @(); $learn = $false
# 2.13.8: read commands without waiting for them. [Console]::In.ReadLineAsync() in Windows PowerShell 5.1 does not
# return until a line arrives, so the loop stopped at the first command and never read a button or a controller.
# A StreamReader on the raw input stream reads in the background instead.
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$pending = $stdin.ReadLineAsync()
$lastParentCheck = [DateTime]::Now
$devs = @{}; $prevBtn = @{}; $prevPov = @{}; $prevKey = @{}; $lastScan = [DateTime]::MinValue; $sig = ''
if ($Test) { Out-Line @{ t = 'devs'; list = @() } }
while ($true) {
  # commands from TruckNav Pro
  while ($pending.IsCompleted) {
    if ($pending.IsFaulted -or $pending.IsCanceled) { exit 0 }
    $line = $pending.Result; if ($null -eq $line) { exit 0 }
    if ($line -match '^keys\s*(.*)$') { $watch = @($Matches[1] -split ',' | Where-Object { $_ -match '^\d+$' } | ForEach-Object { [int]$_ }) }
    elseif ($line -match '^learn\s+(\d)') { $learn = $Matches[1] -eq '1'; $prevKey = @{} }
    elseif ($line -eq 'quit') { exit 0 }
    $pending = $stdin.ReadLineAsync()
  }
  # TruckNav Pro closed without telling us: stop too
  if ($ParentPid -gt 0 -and ([DateTime]::Now - $lastParentCheck).TotalSeconds -ge 5) {
    $lastParentCheck = [DateTime]::Now
    if (-not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { exit 0 }
  }
  if ($Test) { Start-Sleep -Milliseconds 50; continue }
  # which controllers are plugged in (every 3 s)
  if (([DateTime]::Now - $lastScan).TotalSeconds -ge 3) {
    $lastScan = [DateTime]::Now; $found = @{}
    for ($i = 0; $i -lt 16; $i++) {
      $b = 0; $p = 0
      if ([TnpJoy]::Read($i, [ref]$b, [ref]$p) -eq 0) { $v = 0; $pd = 0; $nb = 0; $n = [TnpJoy]::Name($i, [ref]$v, [ref]$pd, [ref]$nb); if (-not $n) { $n = "Controller $($i + 1)" }; $found[$i] = @{ id = "{0:x4}:{1:x4}:{2}" -f $v, $pd, $n.Trim(); name = $n.Trim(); nb = $nb } }
    }
    $devs = $found
    $s2 = ($devs.Keys | Sort-Object | ForEach-Object { $devs[$_].id }) -join '|'
    if ($s2 -ne $sig) { $sig = $s2; Out-Line @{ t = 'devs'; list = @($devs.Keys | Sort-Object | ForEach-Object { $devs[$_].name }); nb = @($devs.Keys | Sort-Object | ForEach-Object { $devs[$_].nb }) } }
  }
  foreach ($i in @($devs.Keys)) {
    $b = 0; $p = 0
    if ([TnpJoy]::Read($i, [ref]$b, [ref]$p) -ne 0) { continue }
    $old = $(if ($prevBtn.ContainsKey($i)) { $prevBtn[$i] } else { $b })
    $down = $b -band (-bnot $old)
    if ($down) { for ($k = 0; $k -lt 32; $k++) { if ($down -band (1 -shl $k)) { Out-Line @{ t = 'btn'; dev = $devs[$i].id; name = $devs[$i].name; b = $k + 1 } } } }
    $prevBtn[$i] = $b
    # hat switch: up/right/down/left as buttons 101-104
    $dir = $(if ($p -eq 65535 -or $p -lt 0) { 0 } else { 101 + [int]([math]::Round($p / 9000.0) % 4) })
    $oldDir = $(if ($prevPov.ContainsKey($i)) { $prevPov[$i] } else { $dir })
    if ($dir -and $dir -ne $oldDir) { Out-Line @{ t = 'btn'; dev = $devs[$i].id; name = $devs[$i].name; b = $dir } }
    $prevPov[$i] = $dir
  }
  # keyboard: only the keys you assigned, or every key while assigning one
  $keys = $(if ($learn) { 8..254 | Where-Object { $skipKeys -notcontains $_ } } else { $watch })
  foreach ($vk in $keys) {
    $isDown = ([TnpJoy]::GetAsyncKeyState($vk) -band 0x8000) -ne 0
    $was = $prevKey.ContainsKey($vk) -and $prevKey[$vk]
    if ($isDown -and -not $was -and $prevKey.ContainsKey($vk)) { Out-Line @{ t = 'key'; vk = $vk; name = (Key-Name $vk) } }
    $prevKey[$vk] = $isDown
  }
  Start-Sleep -Milliseconds 25
}

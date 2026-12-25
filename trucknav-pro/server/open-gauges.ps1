# Opens the gauge cluster full screen on the second screen (on a handheld plugged into a monitor: its own screen).
# With several extra screens it takes the smallest one. -Screen 1, 2, 3... picks one yourself, in Windows' order.
param([int]$Screen = 0, [int]$Port = 8091)
Add-Type -AssemblyName System.Windows.Forms
$all = @([System.Windows.Forms.Screen]::AllScreens)
$i = 0; foreach ($s in $all) { $i++; Write-Host ("Screen {0}: {1} x {2}{3}" -f $i, $s.Bounds.Width, $s.Bounds.Height, $(if ($s.Primary) { ' (main)' } else { '' })) }
if ($Screen -ge 1 -and $Screen -le $all.Count) { $pick = $all[$Screen - 1] }
else {
  $pick = $all | Where-Object { -not $_.Primary } | Sort-Object { $_.Bounds.Width * $_.Bounds.Height } | Select-Object -First 1
  if (-not $pick) { $pick = $all[0] }
}
$b = $pick.Bounds; $url = "http://localhost:$Port/gauges?pc"
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $edge) { Start-Process $url; exit }
# its own Edge profile: an Edge that is already open would ignore where the window should go
$prof = Join-Path $env:LOCALAPPDATA 'TruckNavPro\gauges-window'
# through a shortcut and explorer.exe: it opens as you, not as administrator, even when the helper started TruckNav Pro
$home2 = Join-Path $env:LOCALAPPDATA 'TruckNavPro'; New-Item -ItemType Directory -Path $home2 -Force | Out-Null
$lnk = Join-Path $home2 'TruckNav Pro Gauges.lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = $edge; $s.WorkingDirectory = Split-Path $edge
$s.Arguments = "--app=$url --user-data-dir=`"$prof`" --no-first-run --no-default-browser-check --window-position=$($b.X + 40),$($b.Y + 40) --window-size=960,540 --start-fullscreen"
$s.Save()
Start-Process explorer.exe "`"$lnk`""

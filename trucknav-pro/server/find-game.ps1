# Prints the install folder of ATS (-Game ats) or ETS2 (-Game ets2) from your Steam libraries, or nothing.
param([ValidateSet('ats', 'ets2')][string]$Game = 'ats')
$name = if ($Game -eq 'ets2') { 'Euro Truck Simulator 2' } else { 'American Truck Simulator' }
$libs = @()
foreach ($k in 'HKCU:\Software\Valve\Steam', 'HKLM:\SOFTWARE\WOW6432Node\Valve\Steam', 'HKLM:\SOFTWARE\Valve\Steam') {
  try { $p = Get-ItemProperty -Path $k -ErrorAction Stop; foreach ($v in $p.SteamPath, $p.InstallPath) { if ($v) { $libs += $v } } } catch {}
}
foreach ($s in @($libs)) {
  $vdf = "$($s.TrimEnd('\'))\steamapps\libraryfolders.vdf"
  if (Test-Path -LiteralPath $vdf) { foreach ($m in [regex]::Matches((Get-Content -LiteralPath $vdf -Raw -Encoding UTF8), '"path"\s+"([^"]+)"')) { $libs += $m.Groups[1].Value -replace '\\\\', '\' } }
}
# common places, but only on local drives that are ready (network or DVD drives can stall Windows)
$local = @(); try { foreach ($x in [IO.DriveInfo]::GetDrives()) { if (($x.DriveType -eq 'Fixed' -or $x.DriveType -eq 'Removable') -and $x.IsReady) { $local += $x.Name.TrimEnd('\') } } } catch {}
foreach ($dr in $local) { $libs += "$dr\Program Files (x86)\Steam", "$dr\Program Files\Steam", "$dr\SteamLibrary", "$dr\Steam", "$dr\Games\Steam", "$dr\Games\SteamLibrary" }
foreach ($lib in ($libs | Select-Object -Unique)) {
  $d = "$($lib.TrimEnd('\'))\steamapps\common\$name"   # plain join: Join-Path fails for drive letters this PC doesn't have
  try { if (Test-Path -LiteralPath "$d\base.scs") { (Resolve-Path -LiteralPath $d).Path; exit 0 } } catch {}
}

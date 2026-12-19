# Finds the MOZA Pit House program (the app itself, never its installer).
# Used by enable-moza.bat, the background helper and Setup. Dot-source it, then call Find-PitHouse.
# Order: Start menu shortcuts (what you'd click), the usual install folders, then the "installed programs" entries.
# Anything that looks like a setup / installer / updater / uninstaller, or lives in an installer cache or Downloads, is skipped.
function Test-PitHouseExe($p) {
  if (-not $p -or $p -notlike '*.exe') { return $false }
  $name = [IO.Path]::GetFileNameWithoutExtension($p)
  if ($name -match '(?i)setup|install|unins|update|upgrade|crash|report|helper|redist|vc_?redist|launcher_update|bootstrap') { return $false }
  if ($p -match '(?i)\\Package Cache\\|\\Installer\\|\\Downloads\\|\\Temp\\|\\\$Recycle|\\WindowsApps\\Deleted') { return $false }
  if ($name -notmatch '(?i)pit ?house|moza') { return $false }
  return (Test-Path -LiteralPath $p)
}
function Find-PitHouse {
  $cands = New-Object System.Collections.Generic.List[string]
  try {
    $sh = New-Object -ComObject WScript.Shell
    foreach ($sm in "$env:ProgramData\Microsoft\Windows\Start Menu\Programs", "$env:APPDATA\Microsoft\Windows\Start Menu\Programs", [Environment]::GetFolderPath('Desktop'), "$env:PUBLIC\Desktop") {
      if (-not $sm -or -not (Test-Path -LiteralPath $sm)) { continue }
      foreach ($l in @(Get-ChildItem -LiteralPath $sm -Recurse -Filter '*.lnk' -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '(?i)pit ?house|moza' -and $_.Name -notmatch '(?i)unins|setup' })) {
        try { $cands.Add($sh.CreateShortcut($l.FullName).TargetPath) } catch {}
      }
    }
  } catch {}
  foreach ($base in ${env:ProgramFiles(x86)}, $env:ProgramFiles, "$env:LOCALAPPDATA\Programs", "$env:LOCALAPPDATA") {
    if (-not $base) { continue }
    foreach ($dir in 'MOZA Pit House', 'MOZA\MOZA Pit House', 'MOZA', 'Pit House') {
      foreach ($exe in 'MOZA Pit House.exe', 'MOZAPitHouse.exe', 'Pit House.exe', 'PitHouse.exe') { $cands.Add((Join-Path (Join-Path $base $dir) $exe)) }
    }
  }
  foreach ($k in 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*') {
    try {
      foreach ($e in @(Get-ItemProperty $k -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '*Pit House*' -or $_.DisplayName -like 'MOZA*' })) {
        foreach ($loc in @($e.InstallLocation, $(if ($e.DisplayIcon) { Split-Path ($e.DisplayIcon -replace '"', '' -replace ',\s*-?\d+$', '') }))) {
          if (-not $loc) { continue }; $loc = $loc -replace '"', ''
          if (Test-Path -LiteralPath $loc) { foreach ($f in @(Get-ChildItem -LiteralPath $loc -Filter '*.exe' -Recurse -Depth 1 -ErrorAction SilentlyContinue)) { $cands.Add($f.FullName) } }
        }
        if ($e.DisplayIcon) { $cands.Add(($e.DisplayIcon -replace '"', '' -replace ',\s*-?\d+$', '')) }
      }
    } catch {}
  }
  foreach ($c in $cands) { try { if (Test-PitHouseExe $c) { return (Resolve-Path -LiteralPath $c).Path } } catch {} }
  return $null
}

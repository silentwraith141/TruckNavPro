# Finds the SimHub program (SimHubWPF.exe, the app itself, never its installer) (2.13.8).
# Used by the background helper, enable-simhub.bat and Setup. Dot-source it, then call Find-SimHub.
# Order: Start menu and desktop shortcuts, the usual install folders, then the "installed programs" entries.
function Test-SimHubExe($p) {
  if (-not $p -or $p -notlike '*.exe') { return $false }
  $name = [IO.Path]::GetFileNameWithoutExtension($p)
  if ($name -match '(?i)setup|install|unins|update|upgrade|crash|report|redist|bootstrap') { return $false }
  if ($p -match '(?i)\\Package Cache\\|\\Installer\\|\\Downloads\\|\\Temp\\|\\\$Recycle') { return $false }
  if ($name -notmatch '(?i)^simhub(wpf)?$') { return $false }
  return (Test-Path -LiteralPath $p)
}
function Find-SimHub {
  $cands = New-Object System.Collections.Generic.List[string]
  try {
    $sh = New-Object -ComObject WScript.Shell
    foreach ($sm in "$env:ProgramData\Microsoft\Windows\Start Menu\Programs", "$env:APPDATA\Microsoft\Windows\Start Menu\Programs", [Environment]::GetFolderPath('Desktop'), "$env:PUBLIC\Desktop") {
      if (-not $sm -or -not (Test-Path -LiteralPath $sm)) { continue }
      foreach ($l in @(Get-ChildItem -LiteralPath $sm -Recurse -Filter '*.lnk' -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '(?i)simhub' -and $_.Name -notmatch '(?i)unins|setup' })) {
        try { $cands.Add($sh.CreateShortcut($l.FullName).TargetPath) } catch {}
      }
    }
  } catch {}
  foreach ($base in ${env:ProgramFiles(x86)}, $env:ProgramFiles, "$env:LOCALAPPDATA\Programs", 'C:', 'D:') {
    if (-not $base) { continue }
    foreach ($dir in 'SimHub', 'SimHub\SimHub') { $cands.Add((Join-Path (Join-Path $base $dir) 'SimHubWPF.exe')) }
  }
  foreach ($k in 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*') {
    try {
      foreach ($e in @(Get-ItemProperty $k -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'SimHub*' })) {
        foreach ($loc in @($e.InstallLocation, $(if ($e.DisplayIcon) { Split-Path ($e.DisplayIcon -replace '"', '' -replace ',\s*-?\d+$', '') }))) {
          if (-not $loc) { continue }; $loc = $loc -replace '"', ''
          if (Test-Path -LiteralPath $loc) { $cands.Add((Join-Path $loc 'SimHubWPF.exe')) }
        }
      }
    } catch {}
  }
  foreach ($c in $cands) { try { if (Test-SimHubExe $c) { return (Resolve-Path -LiteralPath $c).Path } } catch {} }
  return $null
}

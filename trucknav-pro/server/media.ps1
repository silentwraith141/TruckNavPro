# TruckNav Pro media reader.
# Reads what's playing on this PC (Spotify, or any app that shows up in Windows' media controls)
# and prints one JSON line per second. Button presses arrive as lines in a small command file
# (path given with -CmdFile): toggle, play, pause, next, prev. A file is used instead of stdin
# because reading stdin in PowerShell blocks until a line arrives.
# Album art is printed once per track as {"art":"<base64>"}.

param([string]$CmdFile = (Join-Path $env:TEMP 'trucknav-media-cmd.txt'), [string]$PrefFile = '', [switch]$Test)
# Which player to follow: auto | spotify | apple | youtube (written by TruckNav Pro to -PrefFile when you change it in Settings)
$script:pref = 'auto'
function Read-Pref { if ($PrefFile -and (Test-Path -LiteralPath $PrefFile)) { try { $v = (Get-Content -LiteralPath $PrefFile -Raw -ErrorAction Stop).Trim().ToLower(); if ($v) { $script:pref = $v } } catch {} } }
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function Out-Line($s) { [Console]::Out.WriteLine($s); [Console]::Out.Flush() }

if (-not $Test) {
  try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    [void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
    [void][Windows.Storage.Streams.IRandomAccessStreamWithContentType,Windows.Storage.Streams,ContentType=WindowsRuntime]
    [void][Windows.Storage.Streams.DataReader,Windows.Storage.Streams,ContentType=WindowsRuntime]
  } catch { Out-Line ('{"error":"Windows media controls are not available on this PC: ' + ($_.Exception.Message -replace '[\"\r\n]', ' ') + '"}'); exit 1 }
}

if ($Test) {
  # test mode (no Windows media APIs): fake player so the loop can be checked anywhere
  $script:fake = @{ artCalls = 0; i = 0; playing = $true; titles = @('Song A', 'Song B', 'Song C') }
  function Get-Now { $f = $script:fake; return [ordered]@{ srcs = @([ordered]@{ id = 'Spotify.exe'; name = ''; album = 'Album'; playing = $f.playing }, [ordered]@{ id = 'Chrome.TEST'; name = ''; album = 'X'; playing = $false }); app = 'Spotify.exe'; title = $f.titles[$f.i]; artist = 'Test'; album = 'Album'; playing = $f.playing; pos = 10; dur = 200; canNext = $true; canPrev = $true; key = $f.titles[$f.i] } }
  function Send-Cmd($c) { $f = $script:fake; switch ($c) { 'toggle' { $f.playing = -not $f.playing } 'next' { $f.i = ($f.i + 1) % 3 } 'prev' { $f.i = ($f.i + 2) % 3 } } }
  function Get-Art { if ($script:fake.artCalls++ -lt 2) { return '' }; return 'iVBORw0KGgo=' }
} else {
$asTaskG = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$t) {
  $task = $asTaskG.MakeGenericMethod($t).Invoke($null, @($op))
  if (-not $task.Wait(3000)) { throw 'timeout' }
  return $task.Result
}

$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])

# app ids as Windows reports them: Spotify.exe, AppleInc.AppleMusicWin_...!App (Apple Music), iTunes.exe,
# YouTube Music desktop apps (...youtube-music...), and browsers (chrome / msedge / firefox / brave / opera) for music.youtube.com
# Windows PowerShell's WinRT objects don't always have Dispose(): close quietly whichever way works
function Close-Obj($o) { if ($null -eq $o) { return }; try { $o.Dispose() } catch { try { $o.Close() } catch {} } }

# Friendly name of an app id, from the Start menu list (e.g. a YouTube Music web app installed from a browser has a random id)
$script:appNames = @{}; $script:startApps = $null; $script:startAt = [DateTime]::MinValue
function App-Name($id) {
  if (-not $id) { return '' }
  if ($script:appNames.ContainsKey($id)) { return $script:appNames[$id] }
  if (-not $script:startApps -or ([DateTime]::Now - $script:startAt).TotalMinutes -gt 5) {
    try { $script:startApps = @(Get-StartApps -ErrorAction Stop); $script:startAt = [DateTime]::Now } catch { $script:startApps = @(); $script:startAt = [DateTime]::Now }
  }
  $hit = $script:startApps | Where-Object { $_.AppID -eq $id } | Select-Object -First 1
  if ($hit) { $script:appNames[$id] = [string]$hit.Name; return [string]$hit.Name }
  return ''
}

function Is-App($s, $kind) {
  $id = [string]$s.SourceAppUserModelId + ' ' + (App-Name ([string]$s.SourceAppUserModelId))
  switch ($kind) {
    'spotify' { return $id -match 'spotify' }
    'apple'   { return $id -match 'AppleMusic|AppleInc\.|iTunes' }
    'youtube' { return $id -match 'youtube' -or $id -match 'chrome|msedge|firefox|brave|opera|vivaldi' }
  }
  return $false
}
# The card stays on the app it shows (no switching by itself, e.g. in the gap between two YouTube songs). You switch with the
# app buttons on the card, which send 'id:<app id>'. A new app is only picked when the shown one closes.
$script:sel = ''; $script:goneSince = $null
function Pick-Session {
  $all = @($mgr.GetSessions())
  if (-not $all.Count) { if ($script:sel -and -not $script:goneSince) { $script:goneSince = [DateTime]::Now }; if ($script:goneSince -and ([DateTime]::Now - $script:goneSince).TotalSeconds -lt 5) { return 'HOLD' }; $script:sel = ''; return $null }
  # the app being shown can vanish for a moment (Chrome drops and re-adds YouTube when the next video starts):
  # wait up to 5 s before giving up on it, showing the last song meanwhile ('HOLD')
  $want = $(if ($script:pref -like 'id:*') { $script:pref.Substring(3) } else { $script:sel })
  if ($want) {
    $hit = $all | Where-Object { [string]$_.SourceAppUserModelId -eq $want } | Select-Object -First 1
    if ($hit) { $script:sel = $want; $script:goneSince = $null; return $hit }
    if (-not $script:goneSince) { $script:goneSince = [DateTime]::Now }
    if (([DateTime]::Now - $script:goneSince).TotalSeconds -lt 5) { return 'HOLD' }
  }
  $script:goneSince = $null
  $pick = Pick-New $all
  if ($pick) { $script:sel = [string]$pick.SourceAppUserModelId }
  return $pick
}
# every open player, for the app buttons (album checked every 5 s: a browser playing music with an album is YouTube Music)
$script:srcAlbum = @{}; $script:srcArtist = @{}; $script:srcAt = @{}
function Src-List {
  $out = @()
  foreach ($x in @($mgr.GetSessions())) {
    $id = [string]$x.SourceAppUserModelId
    if (-not $script:srcAt.ContainsKey($id) -or ([DateTime]::Now - $script:srcAt[$id]).TotalSeconds -gt 5) {
      try { $pp = Await ($x.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]); $script:srcAlbum[$id] = [string]$pp.AlbumTitle; $script:srcArtist[$id] = [string]$pp.Artist } catch {}
      $script:srcAt[$id] = [DateTime]::Now
    }
    $out += [ordered]@{ id = $id; name = (App-Name $id); album = [string]$script:srcAlbum[$id]; artist = [string]$script:srcArtist[$id]; playing = ([int]$x.GetPlaybackInfo().PlaybackStatus -eq 4) }
  }
  return , $out
}
function Pick-New($all) {
  if ($script:pref -in @('spotify', 'apple', 'youtube')) {
    $mine = @($all | Where-Object { Is-App $_ $script:pref })
    if ($script:pref -eq 'youtube') { # prefer a real YouTube Music app, then a browser that is playing
      $app = $mine | Where-Object { ([string]$_.SourceAppUserModelId + ' ' + (App-Name ([string]$_.SourceAppUserModelId))) -match 'youtube' } | Select-Object -First 1; if ($app) { return $app }
    }
    $playing = $mine | Where-Object { [int]$_.GetPlaybackInfo().PlaybackStatus -eq 4 } | Select-Object -First 1
    if ($playing) { return $playing }
    if ($mine.Count) { return $mine[0] }
    return $null
  }
  # auto: whichever music app is playing (Spotify first), then whatever Windows thinks is current
  $playing = @($all | Where-Object { [int]$_.GetPlaybackInfo().PlaybackStatus -eq 4 })
  foreach ($k in 'spotify', 'apple', 'youtube') { $hit = $playing | Where-Object { Is-App $_ $k } | Select-Object -First 1; if ($hit) { return $hit } }
  if ($playing.Count) { return $playing[0] }
  $sp = $all | Where-Object { Is-App $_ 'spotify' } | Select-Object -First 1
  if ($sp) { return $sp }
  return $mgr.GetCurrentSession()
}

function Get-Now {
  $s = Pick-Session
  if ($s -is [string] -and $s -eq 'HOLD') { return 'HOLD' }
  if (-not $s) { return $null }
  $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  $script:props = $p
  $pb = $s.GetPlaybackInfo(); $tl = $s.GetTimelineProperties()
  $playing = [int]$pb.PlaybackStatus -eq 4
  $pos = $tl.Position.TotalSeconds
  if ($playing -and $tl.LastUpdatedTime.Year -gt 2000) { $pos += ([DateTimeOffset]::Now - $tl.LastUpdatedTime).TotalSeconds }
  $dur = ($tl.EndTime - $tl.StartTime).TotalSeconds
  if ($dur -gt 0 -and $pos -gt $dur) { $pos = $dur }
  return [ordered]@{
    app = $s.SourceAppUserModelId; appName = (App-Name ([string]$s.SourceAppUserModelId)); title = $p.Title; artist = $p.Artist; album = $p.AlbumTitle
    playing = $playing; pos = [math]::Round([math]::Max(0, $pos), 1); dur = [math]::Round([math]::Max(0, $dur), 1)
    canNext = $pb.Controls.IsNextEnabled; canPrev = $pb.Controls.IsPreviousEnabled; key = "$($p.Title)|$($p.Artist)|$($p.AlbumTitle)"
    srcs = (Src-List)
  }
}
function Send-Cmd($c) {
  $s = Pick-Session
  if (-not $s -or $s -is [string]) { return }
  switch ($c) {
    'toggle' { [void](Await ($s.TryTogglePlayPauseAsync()) ([bool])) }
    'play'   { [void](Await ($s.TryPlayAsync()) ([bool])) }
    'pause'  { [void](Await ($s.TryPauseAsync()) ([bool])) }
    'next'   { [void](Await ($s.TrySkipNextAsync()) ([bool])) }
    'prev'   { [void](Await ($s.TrySkipPreviousAsync()) ([bool])) }
  }
}
function Get-Art {
  $p = $script:props
  if (-not $p) { throw 'no song info yet' }
  if (-not $p.Thumbnail) { throw 'the player gives Windows no cover picture for this song' }
  $rs = Await ($p.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
  try {
    $bytes = $null; $errs = @()
    # Windows PowerShell hides the stream's own methods (GetInputStreamAt etc.), so hand the stream object itself to .NET's
    # converters, which find what they need. Three ways, first one that works wins.
    $readAll = { param($st) $ms = New-Object System.IO.MemoryStream; $buf = New-Object byte[] 65536; $total = 0
      while (($n = $st.Read($buf, 0, $buf.Length)) -gt 0) { $ms.Write($buf, 0, $n); $total += $n; if ($total -gt 8MB) { break } }
      $r = $ms.ToArray(); Close-Obj $ms; Close-Obj $st; , $r }
    # PowerShell can't convert this object itself, but .NET can when called through reflection (it asks the object for the
    # interface): call the converters that way, passing the raw object.
    $raw = $rs; if ($rs -is [System.Management.Automation.PSObject]) { $raw = $rs.psobject.BaseObject }
    $ext = [System.IO.WindowsRuntimeStreamExtensions]
    foreach ($try in @(@('AsStreamForRead', [Windows.Storage.Streams.IInputStream]), @('AsStream', [Windows.Storage.Streams.IRandomAccessStream]))) {
      if ($bytes -and $bytes.Length -ge 16) { break }
      try {
        $mi = $ext.GetMethod($try[0], [type[]]@($try[1]))
        $st = $mi.Invoke($null, [object[]]@($raw))
        $bytes = & $readAll $st
      } catch { $errs += "$($try[0]): $($_.Exception.InnerException.Message)$($_.Exception.Message)" }
    }
    if (-not $bytes -or $bytes.Length -lt 16) { # last resort: a DataReader made through reflection too
      try {
        $ctor = [Windows.Storage.Streams.DataReader].GetConstructor([type[]]@([Windows.Storage.Streams.IInputStream]))
        $reader = $ctor.Invoke([object[]]@($raw))
        $got = [uint32](Await ($reader.LoadAsync([uint32]8MB)) ([uint32]))
        if ($got -gt 0) { $bytes = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::ToArray($reader.ReadBuffer($got)) }
        Close-Obj $reader
      } catch { $errs += "DataReader: $($_.Exception.InnerException.Message)$($_.Exception.Message)" }
    }
    $e1 = ($errs -join '; ')
    if (-not $bytes -or $bytes.Length -lt 16) { throw ("the cover picture came back empty" + $(if ($e1) { " ($e1)" } else { '' })) }
    $ok = ($bytes[0] -eq 0xFF -and $bytes[1] -eq 0xD8) -or ($bytes[0] -eq 0x89 -and $bytes[1] -eq 0x50) -or ($bytes[0] -eq 0x52 -and $bytes[1] -eq 0x49) -or ($bytes[0] -eq 0x42 -and $bytes[1] -eq 0x4D)
    if (-not $ok) { throw "the picture Windows gave was not an image (first bytes $($bytes[0]) $($bytes[1]))" }
    return [Convert]::ToBase64String($bytes)
  } finally { Close-Obj $rs }
}
}

$lastKey = ''
$lastPoll = [DateTime]::MinValue
$lastSessions = -1
Out-Line '{"ready":true}'
while ($true) {
  # button presses from TruckNav Pro
  if (Test-Path -LiteralPath $CmdFile) {
    $cmds = @()
    try { $cmds = @(Get-Content -LiteralPath $CmdFile -ErrorAction Stop); Remove-Item -LiteralPath $CmdFile -Force -ErrorAction Stop } catch {}
    foreach ($c in $cmds) { try { Send-Cmd ($c.Trim()) } catch {} }
    if ($cmds.Count) { $lastPoll = [DateTime]::MinValue; Start-Sleep -Milliseconds 250 }
  }
  if (([DateTime]::Now - $lastPoll).TotalMilliseconds -ge 1000) {
    $lastPoll = [DateTime]::Now
    $was = $script:pref; Read-Pref; if ($was -ne $script:pref) { $lastKey = ''; $script:sel = '' }
    try {
      $o = Get-Now
      if ($o -is [string] -and $o -eq 'HOLD') { } # keep showing the last song for a moment
      elseif (-not $o) { Out-Line '{"none":true}' }
      else {
        Out-Line ($o | ConvertTo-Json -Compress -Depth 4)
        if ($o.key -ne $lastKey) { $lastKey = $o.key; $artTries = 0; $artDone = $false }
        # covers can reach Windows a few seconds late (YouTube Music in a browser): try every second at first, then every 4 s
        # for as long as this song has none. Tell TruckNav Pro after 8 tries (so it can look the cover up instead).
        if (-not $artDone -and $artTries -lt 60 -and ($artTries -lt 8 -or ((++$script:artSkip) % 4) -eq 0)) {
          $artTries++
          $art = ''; $why = ''
          try { $art = Get-Art } catch { $why = $_.Exception.Message }
          if ($art -or $artTries -eq 8) {
            if ($art) { $artDone = $true }
            $j = '{"art":"' + $art + '","key":' + ($o.key | ConvertTo-Json -Compress)
            if (-not $art -and $why) { $j += ',"why":' + ($why | ConvertTo-Json -Compress) }
            Out-Line ($j + '}')
          }
        }
      }
    } catch { Out-Line ('{"none":true,"why":' + ($_.Exception.Message | ConvertTo-Json -Compress) + '}') }
  }
  # stop when TruckNav Pro is gone
  if ($env:TNP_PARENT_PID -and ((++$script:pc) % 15 -eq 0) -and -not (Get-Process -Id $env:TNP_PARENT_PID -ErrorAction SilentlyContinue)) { exit 0 }
  Start-Sleep -Milliseconds 150
}

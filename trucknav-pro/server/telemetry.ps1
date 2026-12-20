# TruckNav Pro telemetry reader.
# Reads the truck's live data from the SCS telemetry shared memory ("Local\SCSTelemetry",
# created by the scs-telemetry plugin that SimHub also uses) and prints one JSON line
# about 10 times a second for the TruckNav Pro server.
# It also passes on the route planned by the game's own GPS when the GPS plugin
# (rignav_gps.dll) is installed: shared memory "Local\RigNavRoute".
# Byte offsets match scsTelemetryMap_t (scs-sdk-plugin, revision 10+).

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Core

function Out-Line($s) { [Console]::Out.WriteLine($s); [Console]::Out.Flush() }

$mmf = $null
while ($mmf -eq $null) {
  try { $mmf = [System.IO.MemoryMappedFiles.MemoryMappedFile]::OpenExisting('Local\SCSTelemetry', [System.IO.MemoryMappedFiles.MemoryMappedFileRights]::Read) }
  catch { Out-Line '{"connected":false}'; Start-Sleep -Seconds 2 }
}
$acc = $mmf.CreateViewAccessor(0, 21600, [System.IO.MemoryMappedFiles.MemoryMappedFileAccess]::Read)
$buf = New-Object byte[] 64

function Read-Str([int]$off) {
  $len = 0
  while ($len -lt 64) {
    $b = $acc.ReadByte($off + $len)
    if ($b -eq 0) { break }
    $buf[$len] = $b; $len++
  }
  if ($len -eq 0) { return '' }
  return [System.Text.Encoding]::UTF8.GetString($buf, 0, $len)
}

# ---- in-game GPS route (rignav_gps.dll)
$script:rnMap = $null; $script:rnSeq = -1; $script:rnSt = -1; $script:rnNext = [DateTime]::MinValue
$RN_HDR = 128; $RN_ITEM = 24; $RN_MAX = 16000
function Poll-Route {
  if ($script:rnMap -eq $null) {
    if ([DateTime]::Now -lt $script:rnNext) { return }
    $script:rnNext = [DateTime]::Now.AddSeconds(3)
    try { $script:rnMap = [System.IO.MemoryMappedFiles.MemoryMappedFile]::OpenExisting('Local\RigNavRoute', [System.IO.MemoryMappedFiles.MemoryMappedFileRights]::Read) }
    catch { return }
  }
  try {
    $hs = $script:rnMap.CreateViewStream(0, $RN_HDR, [System.IO.MemoryMappedFiles.MemoryMappedFileAccess]::Read)
    $h = New-Object byte[] $RN_HDR
    [void]$hs.Read($h, 0, $RN_HDR); $hs.Dispose()
    if ([BitConverter]::ToUInt32($h, 0) -ne 0x50474e52) { return }
    $seq = [BitConverter]::ToUInt32($h, 8)
    if ($seq % 2 -eq 1) { return }   # plugin is writing right now
    $n = [BitConverter]::ToUInt32($h, 12); $st = [BitConverter]::ToUInt32($h, 16)
    if ($seq -eq $script:rnSeq -and $st -eq $script:rnSt) { return }
    if ($n -gt $RN_MAX) { $n = $RN_MAX }
    $b64 = ''
    if ($st -eq 2 -and $n -gt 0) {
      $len = $n * $RN_ITEM
      $is = $script:rnMap.CreateViewStream($RN_HDR, $len, [System.IO.MemoryMappedFiles.MemoryMappedFileAccess]::Read)
      $data = New-Object byte[] $len
      $got = 0; while ($got -lt $len) { $r = $is.Read($data, $got, $len - $got); if ($r -le 0) { break }; $got += $r }
      $is.Dispose()
      $hs = $script:rnMap.CreateViewStream(0, 16, [System.IO.MemoryMappedFiles.MemoryMappedFileAccess]::Read)
      $h2 = New-Object byte[] 16; [void]$hs.Read($h2, 0, 16); $hs.Dispose()
      if ([BitConverter]::ToUInt32($h2, 8) -ne $seq) { return }   # changed while reading: try again next time
      $b64 = [Convert]::ToBase64String($data, 0, $got)
    }
    $script:rnSeq = $seq; $script:rnSt = $st
    Out-Line ('{"groute":{"st":' + $st + ',"seq":' + $seq + ',"n":' + $n + ',"b64":"' + $b64 + '"}}')
  } catch { $script:rnMap = $null }
}


# ---- diagnostic dump from the test build of rignav_gps.dll (2.13.8): raw route data, recorded with the drive
$script:dbMap = $null; $script:dbSeq = 0; $script:dbNext = [DateTime]::MinValue
function Poll-Dbg {
  if ($script:dbMap -eq $null) {
    if ([DateTime]::Now -lt $script:dbNext) { return }
    $script:dbNext = [DateTime]::Now.AddSeconds(5)
    try { $script:dbMap = [System.IO.MemoryMappedFiles.MemoryMappedFile]::OpenExisting('Local\RigNavRouteDbg', [System.IO.MemoryMappedFiles.MemoryMappedFileRights]::Read) } catch { return }
  }
  try {
    $hs = $script:dbMap.CreateViewStream(0, 32, [System.IO.MemoryMappedFiles.MemoryMappedFileAccess]::Read)
    $h = New-Object byte[] 32; [void]$hs.Read($h, 0, 32); $hs.Dispose()
    if ([BitConverter]::ToUInt32($h, 0) -ne 0x44474e52) { return }
    $seq = [BitConverter]::ToUInt32($h, 8); $used = [BitConverter]::ToUInt32($h, 12)
    if ($seq % 2 -eq 1 -or $seq -eq $script:dbSeq -or $used -le 32 -or $used -gt 2097152) { return }
    $vs = $script:dbMap.CreateViewStream(0, $used, [System.IO.MemoryMappedFiles.MemoryMappedFileAccess]::Read)
    $data = New-Object byte[] $used; $got = 0; while ($got -lt $used) { $r = $vs.Read($data, $got, $used - $got); if ($r -le 0) { break }; $got += $r }; $vs.Dispose()
    if ([BitConverter]::ToUInt32($data, 8) -ne $seq) { return }   # changed while reading: next time
    $script:dbSeq = $seq
    Out-Line ('{"gdbg":{"seq":' + $seq + ',"b64":"' + [Convert]::ToBase64String($data, 0, $got) + '"}}')
  } catch { $script:dbMap = $null }
}

# ---- trailers for hitch assist: up to 10 trailer slots of 1560 bytes from offset 6000
function Read-Trailers {
  $list = @()
  for ($k = 0; $k -lt 10; $k++) {
    $b = 6000 + 1560 * $k
    $tx = $acc.ReadDouble($b + 872); $tz = $acc.ReadDouble($b + 888)
    if ($tx -eq 0 -and $tz -eq 0) { continue }
    $list += ,@(
      [int]$acc.ReadBoolean($b + 80),          # attached
      [math]::Round($tx, 3), [math]::Round($acc.ReadDouble($b + 880), 3), [math]::Round($tz, 3),
      [math]::Round($acc.ReadDouble($b + 896), 6),   # heading 0..1
      [math]::Round($acc.ReadSingle($b + 664), 3), [math]::Round($acc.ReadSingle($b + 668), 3), [math]::Round($acc.ReadSingle($b + 672), 3),  # kingpin, trailer space
      $k
    )
  }
  return ,$list
}
$tick = 0
while ($true) {
  if (($tick++ % 5) -eq 0) { Poll-Route }
  if (($tick % 10) -eq 3) { Poll-Dbg }
  $o = [ordered]@{
    connected = $true
    sdk       = $acc.ReadBoolean(0)
    rev       = $acc.ReadUInt32(40)      # telemetry plugin revision
    paused    = $acc.ReadBoolean(4)
    game      = $acc.ReadUInt32(52)      # 1 = ETS2, 2 = ATS
    time      = $acc.ReadUInt32(64)      # in-game minutes
    scale     = $acc.ReadSingle(700)
    speed     = $acc.ReadSingle(948)     # m/s
    navDist   = $acc.ReadSingle(1060)
    navTime   = $acc.ReadSingle(1064)
    limit     = $acc.ReadSingle(1068)
    x         = $acc.ReadDouble(2200)
    y         = $acc.ReadDouble(2216)    # game Z (south)
    h         = $acc.ReadDouble(2224)    # heading 0..1, 0 = north, counter-clockwise
    cargo     = Read-Str 2620
    cityDstId = Read-Str 2684
    cityDst   = Read-Str 2748
    compDstId = Read-Str 2812
    compDst   = Read-Str 2876
    onJob     = $acc.ReadBoolean(4300)
    cargoLoaded = $acc.ReadBoolean(1564) # the job's cargo is on the truck (set when you hook a freight-market trailer)
    ty        = $acc.ReadDouble(2208)    # truck height
    hook      = @([math]::Round($acc.ReadSingle(1664), 3), [math]::Round($acc.ReadSingle(1668), 3), [math]::Round($acc.ReadSingle(1672), 3))  # fifth wheel, truck space
    tr        = (Read-Trailers)
    # trip computer (fuel, wear, cargo, rest, truck)
    restStop  = $acc.ReadInt32(500)      # minutes until you need to sleep
    timeDue   = $acc.ReadUInt32(88)      # delivery deadline, absolute game minutes
    fuel      = $acc.ReadSingle(1000)    # liters
    fuelCap   = $acc.ReadSingle(704)
    fuelAvg   = $acc.ReadSingle(1004)    # liters per km
    fuelRange = $acc.ReadSingle(1008)    # km
    odometer  = $acc.ReadSingle(1056)    # km
    # instruments (Gauges tab). RenCloud scs-telemetry rev 12 layout: config floats from 704, truck floats from 948
    rpm       = $acc.ReadSingle(952)
    rpmMax    = $acc.ReadSingle(740)
    gear      = $acc.ReadInt32(508)      # what the dashboard shows (0 = N, negative = reverse)
    gears     = $acc.ReadUInt32(68)
    airP      = $acc.ReadSingle(992)     # psi
    airWarn   = $acc.ReadSingle(720)
    airEmerg  = $acc.ReadSingle(724)
    brakeT    = $acc.ReadSingle(996)     # C
    adblue    = $acc.ReadSingle(1012)    # liters
    adblueCap = $acc.ReadSingle(712)
    oilP      = $acc.ReadSingle(1016)    # psi
    oilPWarn  = $acc.ReadSingle(728)
    oilT      = $acc.ReadSingle(1020)    # C
    waterT    = $acc.ReadSingle(1024)    # C
    waterWarn = $acc.ReadSingle(732)
    volts     = $acc.ReadSingle(1028)
    voltsWarn = $acc.ReadSingle(736)
    fuelWarnF = $acc.ReadSingle(708)
    cruise    = $acc.ReadSingle(988)     # m/s
    wEngine   = $acc.ReadSingle(1036)
    wTrans    = $acc.ReadSingle(1040)
    wCabin    = $acc.ReadSingle(1044)
    wChassis  = $acc.ReadSingle(1048)
    wWheels   = $acc.ReadSingle(1052)
    cargoDmg  = $acc.ReadSingle(1468)
    cargoMass = $acc.ReadSingle(748)     # kg
    income    = $acc.ReadUInt64(4000)
    special   = $acc.ReadBoolean(1565)
    brand     = Read-Str 2364
    truck     = Read-Str 2492
    citySrcId = Read-Str 2940
    citySrc   = Read-Str 3004
    compSrcId = Read-Str 3068
    compSrc   = Read-Str 3132
    # money events (flags stay on for a moment after each event; TruckNav Pro counts each rise once)
    gp        = @([int]$acc.ReadBoolean(4302), [int]$acc.ReadBoolean(4303), [int]$acc.ReadBoolean(4304), [int]$acc.ReadBoolean(4305), [int]$acc.ReadBoolean(4306), [int]$acc.ReadBoolean(4307), [int]$acc.ReadBoolean(4309),
                  $acc.ReadInt64(4200), $acc.ReadInt64(4208), $acc.ReadInt64(4216), $acc.ReadInt64(4224), $acc.ReadInt64(4232), $acc.ReadInt64(4240), [math]::Round($acc.ReadSingle(1464), 2))
    fineOffence = Read-Str 3436
  }
  Out-Line ($o | ConvertTo-Json -Compress -Depth 5)
  Start-Sleep -Milliseconds 100
}

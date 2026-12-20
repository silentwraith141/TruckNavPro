# RigNav GPS plugin

`rignav_gps.dll` is a game plugin (SCS telemetry SDK) for ATS and ETS2. It shares the route planned by the
game's own GPS through shared memory `Local\RigNavRoute`, which RigNav's telemetry reader passes on to the server.

- Read-only: it never writes to game memory and has no steering, input or force-feedback code.
- If its memory lookups fail (e.g. after a game update), it marks itself "unsupported" and does nothing.
- Install with `3-install-game-plugins.bat` (TruckNav Pro) or `install-gps-plugin.bat` (RigNav).

Shared memory layout: 128-byte header (`magic "RNGP"`, version, seq — odd while writing, count, status, total,
updates, game name, and from 2.13.8 at offset 96: `float` total distance, total time, distance and time to the next pin you set in the game,
`uint32` valid — what the route advisor shows), then `count` items of 24 bytes: `uint64 node uid, float x, y, z (metres), float distance to end (metres)`.
Status: 0 starting, 1 no route, 2 route, 3 unsupported game version, 4 not driving.

Build from source:
- Windows (Visual Studio Build Tools, "x64 Native Tools Command Prompt"): `cl /O2 /LD /EHsc /Isdk rignav_gps.cpp /Fe:rignav_gps.dll`
- Linux cross-compile: `x86_64-w64-mingw32-g++ -O2 -shared -static -s -o rignav_gps.dll rignav_gps.cpp -Isdk`
- Tests (Linux): `g++ -O1 -DRIGNAV_LINUX_TEST -I. -Isdk test/test_linux.cpp -o /tmp/t && /tmp/t`

Credits: memory locations from the ETS2LA plugin (MIT, © 2024 Dario Wouters, https://github.com/ets2la/plugin),
see `ETS2LA-PLUGIN-LICENSE.md`. SCS SDK headers © SCS Software (`sdk/sdk_license.txt`).

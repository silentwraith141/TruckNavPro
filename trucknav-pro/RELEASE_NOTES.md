Turn-by-turn navigation and a CarPlay-style dashboard for American Truck Simulator and Euro Truck Simulator 2, built from **your own game map** and shown on an iPad, tablet, phone or a second window on your PC.

## Install
1. Download **TruckNavPro-2.13.0.zip** below (under Assets) and extract it.
2. Run **TruckNav Pro Setup.bat** and click **Install**. It installs the tools it needs, unpacks your game map and adds the game plugins.
3. On your iPad, open Safari, go to the address Setup shows, and tap **Start Navigation**.

Already installed? Run Setup from the new zip and click **Update**. This version refreshes your map once (about 10 minutes
for a whole map, from the game files you already unpacked) to add the new road surfaces.

## New in 2.13.0
- **Seamless road surfaces.** Up close, all the asphalt around you is now drawn as one shape, the way Apple Maps does it,
  and the white edge lines are traced around that shape. They run on around every corner, junction, merge and split
  without a break: no more blunt ramp ends, notches, steps or gaps where two pieces of road meet. This replaces the
  patches of the last few releases with one map-wide rule, so the same spots don't keep coming back.
- **Gaps in the game data filled in.** Where the game's road pieces don't quite meet, TruckNav Pro completes the road by
  rules that work everywhere on the map: pieces that stop a few metres short of each other are joined; a road that drops
  a lane (two lanes into one) narrows smoothly into the lane that carries on; a crossroads' turning lanes become one
  surface with rounded corners that meets each road exactly; two roads with a short junction piece between them (signs,
  a road change) join at full width; small notches and steps are smoothed away. The grass V where a ramp leaves the road
  stays a clean point.
- **Centre turn lanes and medians.** Many two-way roads in the game have a turn lane or a median in the middle that the
  map data doesn't record (the game's "template" roads, like "2-1-2"), so TruckNav Pro drew them too narrow and the
  junctions looked wider than the roads. It now works out each road's real lane layout from where the game's own
  junction lanes start, and draws a turn lane (a yellow line each side) or, when it's wider than 5 m, a grass median.
  The lane lines and the route in your lane use it too.
- Settings → Appearance → **Seamless road surfaces** (on by default; switching it off draws roads as before). Centre
  turn lanes follow **True road widths**.

Your map is refreshed once during Update (map format 14): about 10 minutes for a whole map, from the game files you
already unpacked (no re-unpacking).
Maps that haven't been refreshed yet look exactly as they did in 2.12.16.

## Earlier versions (2.11 to 2.12.16)
Close-up zoom at the trailer and drop-off, smooth roads, bridges and overpasses, the route drawn in your lane, holding
the next prompt until you're through a turn, no job directions until the trailer is hooked, yard routes around
buildings, spoken lane prompts ("use the right 2 lanes"), updates that restart the app, buildings no longer drawn on
roads, a job card ETA and progress fix, exit numbers, road directions ("I-80 East"), lane fitting, roundabouts,
seamless junctions (map format 13) and shoulder tapers.

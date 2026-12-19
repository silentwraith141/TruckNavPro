Turn-by-turn navigation and a CarPlay-style dashboard for American Truck Simulator and Euro Truck Simulator 2, built from **your own game map** and shown on an iPad, tablet, phone or a second window on your PC.

## Install
1. Download **TruckNavPro-2.13.4.zip** below (under Assets) and extract it.
2. Run **TruckNav Pro Setup.bat** and click **Install**. It installs the tools it needs, unpacks your game map and adds the game plugins.
3. On your iPad, open Safari, go to the address Setup shows, and tap **Start Navigation**.

Already installed? Run Setup from the new zip and click **Update**. Coming from 2.12 or older, Update refreshes your map
once (about 10 minutes for a whole map, from the game files you already unpacked) to add the new road surfaces.

## New in 2.13.4
Your maps stay as they are (no map refresh needed).
- **A truck instead of the arrow.** Your position on the map is now a little semi seen from above, pointing the way
  you drive, in your marker colour. Prefer the arrow? Settings → Appearance → Position marker.
- **Cruise control speed** shows next to the speed limit and your speed while cruise control is on, and is hidden
  when it's off.
- **More accurate guidance.** Your position is now followed along the road's real curves instead of straight lines
  between road points that can be hundreds of metres apart. Distances to the next turn and the timing of the spoken
  prompts are right on bends too, and a long curve no longer looks like leaving the route. Off-route is noticed
  sooner (35 m instead of 45 m, twice as fast when you're well clear), and a part of the route that passes close by
  later on (a loop, the street back from a yard) can no longer make TruckNav Pro jump ahead and say you've arrived.

## New in 2.13.3
Better spoken directions. Your maps stay as they are (no map refresh needed).
- **Turns and roundabouts you've driven before are announced again.** A turn that had been announced once stayed silent
  until the app was reloaded, so driving back through the same junction or roundabout (to the pickup, then out for the
  delivery) gave no directions. Prompts are now forgotten a few minutes after you pass the turn, and for each new destination.
- **Leaving a roundabout.** On the ring you now hear "Exit the roundabout onto …" as your exit comes up. Where the map
  doesn't know the exit number, it says which way to go ("At the roundabout, turn right") instead of "Go through the roundabout".
- **"Turn right" at the turn.** When a turn was announced well before it (fast road, then braking), it's said once more
  a few seconds before you reach it.
- **Which side your destination is on.** "In half a mile, your destination is on the right", then "Your destination is
  on the right" as you get close (from the yard's driveway, or the company's position).
- **Arriving.** "You have arrived" now also needs the truck to be near the end of the route, so it can't come early when
  the route bends back close to the road.
- New phrases are translated in all languages.

## New in 2.13.2
A Setup fix release; the app and your maps are unchanged (no map refresh needed).
- **Install with a map works again.** In 2.13.0, Install (with a game ticked under Maps), Refresh map data and
  Update with a map refresh stopped with "Method invocation failed ... op_Addition", or started in the background
  while the Setup window stayed empty. Two of the map steps were passed along as one item and broke the progress.
- **Setup no longer shows an empty window.** If Setup was busy or had stopped, the window could open on an empty
  progress page with only "Show details". It now shows the progress straight away, says when Setup isn't answering,
  and always has a way back.
- **Setup keeps running.** Windows can pause a window in the background (Edge's efficiency mode, a handheld on battery,
  sleep). Setup used to close itself after 90 seconds without hearing from the window, so long installs could end in a
  "fetch" error while the tools kept installing. It now waits much longer and keeps the result of a finished install.
- **No more freezes during install.** Copying TruckNav Pro now runs in the background, and the tools check can no
  longer hang on a program that doesn't close its output. If an old Setup is stuck, running Setup again replaces it.
- **Folders with an apostrophe work** (for example a Windows user name like O'Brien). Install, maps and update steps
  used to fail there. The "refresh your maps" step also failed when the unpacked game files had been deleted.
- Files from the downloaded zip are unblocked during install (Windows marks them as "from the internet").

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

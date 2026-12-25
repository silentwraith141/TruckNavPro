Turn-by-turn navigation and a CarPlay-style dashboard for American Truck Simulator and Euro Truck Simulator 2, built from **your own game map** and shown on an iPad, tablet, phone or a second window on your PC.

## Install
1. Download **Source code (zip)** below (under Assets) and extract it.
2. Run **TruckNav Pro Setup.bat** and click **Install**. It installs the tools it needs, unpacks your game map and adds the game plugins.
3. On your iPad, open Safari, go to the address Setup shows, and tap **Start Navigation**.

Already installed? Run Setup from the new zip and click **Update**. Coming from 2.17 or older, Update rebuilds your
maps once, from the game files you already unpacked: allow about half an hour for each game.

## New in 2.21.1
Run Update. It only takes a moment: the maps stay as they are.
- **Gauge cluster: a button to open it.** On the **Gauges** screen, and in Settings, General: **Open** puts the full-screen gauges on
  the PC's second screen. It works from the iPad too.
- **Gauge cluster: opens with the game.** Turn on **Open them with the game** in Settings, General. They open when ATS or ETS2 starts and
  close after you quit.
- **Setup remembers your game folder.** If you typed the game's folder in Setup, an update forgot it, and later updates skipped that
  game's plugins. If that was you, choose Install / change options once and enter it again.

## New in 2.21.0
Run Update. Coming from 2.20 it only takes a moment: the maps stay as they are.
- **Gauge cluster.** A full-screen instrument panel for a small second screen, such as one built into your dash: speed, rpm and gear,
  fuel, air, oil, water and battery, the next turn, the speed limit and the time. On the PC, start TruckNav Pro and run
  **open-gauges.bat** in the TruckNav Pro folder: it opens on the second screen. On any other screen open `http://<your PC>:8091/gauges`.
- **Two looks:** Classic (chrome and woodgrain) and Modern (one big digital speed). Tap the screen to change the look, units, lighting and size.
- **Dashboard lights from the game:** blinkers, high beams, parking brake, low air, engine brake, cruise control and warnings. The lamps
  light up and the needles sweep when you turn the key, and the night lighting comes on with your headlights.
- **Gauges: the battery dial works in American trucks.** It started at 18 volts, so a 12-volt truck always read empty.

## New in 2.20.1
Run Update. Coming from 2.20.0 it only takes a moment: the maps stay as they are.
- **Updates: the download is right there.** When a new version is out, a card on the map has **Download**, **What's new** and
  **Later**. It only shows while you stand still. On an iPad, Download opens it on your PC.
- **Detailed roads (beta) are on from the start.** Every lane, lane lines and the real road shapes up close. It's still a beta: some
  junctions have issues that are being worked on. This update turns it on once for everyone; the switch is in Settings.

## New in 2.20.0
Run Update. It cleans up your maps: about 3 to 6 minutes for each game, not a full rebuild.
- **Ferries: cost, time and sleep.** The turn card and the list of turns show what a ferry or train costs, how long it takes in
  the game and whether you're rested after it. Tap a port on the map to see every crossing from there.
- **Ferries: the arrival time is right.** The game's clock jumps ahead by the whole crossing and yours doesn't. Both arrival
  times, the delivery deadline and the sleep and fuel warnings now count that.
- **Trains** say "Take the train" instead of "Take the ferry".
- **Cleaner roads.** Leftover lines from the map builder that lay on top of the real road are out of the map: 32 in ATS and 43 in
  ETS2 on the full map. They showed as double roads and lane lines through junctions, and could pull the route to the wrong side.
- **Big parking lots: no more flipping routes.** In a lot the map has no roads for, the app keeps your route until you're back at a
  street. After half a minute in there it planned a new way every few seconds.
- **Leaving a lot or a yard.** The route starts at the street the game sends you to, without a detour to one side and a U-turn. And
  when you drive out the other way, it notices that you're following the route backwards and plans a new one.
- **Voice that stayed silent.** The browser keeps a page quiet until it's tapped once, and the start screen now closes by itself. When
  that happens the map says **Tap the screen once to turn the voice on**, and after the tap you hear the next turn.
- **Never two windows after an update.** The app checks for an open window first. With two, the hidden one could be the one that talked.
- **Company** shows the time of the game save the balance comes from.

## New in 2.19.0
- **Log Book.** A new screen and home panel that look like a driver's daily log, made easy to read: the 24-hour grid with Off duty,
  Sleeper, Driving and On duty, the hours of each, numbered remarks (pickups, deliveries, fuel, fines, ferries, sleep) and your
  driving over the last 7 days. It fills in by itself while you drive, and starts with the drives the drive recorder still has.
  Open it with the notebook button in the dock, or add the panel with **+ Add**.
- **Report a problem with one tap.** The new button under the map's zoom buttons saves the last 2 minutes of your drive, a picture,
  the log and the map around you as one file on your PC. Nothing is sent anywhere. Find them under Settings → Features → Saved
  reports, drives and logs. You can put it on a wheel or button box button, or turn it off.
- **The "Next stop" bar no longer covers your speed** on an iPad: the speed and the warnings move up above it.
- **Company: your hired drivers count now.** What they earn and what they cost you (wages, fuel, upkeep) is in the totals, with
  their trips in the latest payments and a summary on the company screen. It's read from your saves, so it updates every time the
  game saves.
- **Company: your real bank balance, with nothing to set up.** The app reads the game's saves as they are now, also from Steam
  Cloud profiles, and adds your own payments in between as they happen. Repairs, purchases and
  anything that happened while TruckNav Pro was closed show up after the next save.
- **Company: fixed.** Every second delivery, fine, toll and ferry was missed, and fuel showed the litres instead of the price.
- **Checked against real drives.** Before each release, saved drives are played through the app and compared with the last good result.

## New in 2.18.3
Run Update. It redraws a few road surfaces: about 5 to 10 minutes for each game, not a full rebuild.
- **Directions stay until you're at the pickup.** The blue line and the last turn used to disappear when the trailer was within
  250 m, replaced by "Hook up your trailer first", so the turn into the yard was easy to miss.
- **Quicker after a missed turn.** The game's new route is taken within a few seconds; it could take 20.
- **The route line gets in the right lane earlier.** When two lanes work here but only one of them at the next junction, the
  line is in that one already.
- **Yards work everywhere.** Only about one company in five has its driveways in the game's data. At the others the app didn't
  know you were in a yard: it kept rerouting, and the blue line ran straight to a road somewhere else, even across water. Now
  it keeps the game's route while you're in there, and until you're back on a road.
- **The hitch helper opens at every yard** once you back up to the trailer.
- **The blue line stays on your side of the road.** On some two-way roads it was on the oncoming side.
- **Ferries.** The crossing is a dashed line along the ferry's own route instead of a thick straight one through the town, and
  the distance counts down to where you board. "Turn right" goes away once you've made the last turn at the port.
- **The blue line shows faintly through 3D buildings** in narrow streets.
- **External contracts:** the Deadline said 71 million hours. The game doesn't tell apps the real-time deadline, so it shows "—".
- **No more holes in the road.** At some junctions a piece of the road was missing, like at the turn into Golden Meadows in
  Columbia.
- **Smaller roads on the zoomed-out map are whole**, no longer dashes.

## New in 2.18.2
No map rebuild needed coming from 2.18.
- **State lines are complete and where the game has them.** Many were missing altogether, like California-Nevada and
  Missouri-Illinois, and the rest came from real-world maps, while the game moves places around: Reno sat in California and
  St. Louis in Illinois. Now each line runs through the spots where the game's own roads cross from one state into the next.
  The same goes for the country borders in Euro Truck Simulator 2.
- **Roads are back on the zoomed-out map.** Since 2.15 they disappeared once you zoomed out past the close-up view. Smaller
  roads can still show gaps there; those close the next time your map is rebuilt.

## New in 2.18.1
- **"Update available" works again.** The app looked for new versions at an address that doesn't exist, so it never told you
  about one. From this version on it checks the right place. (Older versions can't: download this one by hand, once.)

## New in 2.18.0
Run Update. It rebuilds both maps once from the game files you already unpacked: allow about half an hour for each game.
- **Arrows in the turn lanes** (Detailed roads (beta)). Each turn lane shows where it goes, from the game's own lane data, near
  the stop line and again further back. In Europe the straight-on lanes get one too. The arrows in your own lanes are drawn on
  top of the route line.
- **The route line shows which lanes to be in.** One lane works: the line is in the middle of it. Several work: it's in the
  middle of them all. It moves over in good time, also for an exit lane you have to stay out of, follows the game's own
  lanes through every junction, and has a point every 4 m so it bends with the road. In the UK it's on the left.
- **Painted lines no longer clash.** Lines don't cross or double up, dashes run on evenly from one road piece to the next, and
  turn-lane tapers join their lines without a gap.
- **Overpasses with a junction on them are one bridge deck**, so the highway below no longer shows through the middle.
- **Big motorway interchanges built as one piece are no longer called a roundabout.** The line goes round the real loop ramp, and
  the card says to leave on the side the loop is on.

## New in 2.17.0
Run Update. It rebuilds both maps once from the game files you already unpacked. The new lines are worked out for every
road, so this takes longer than before: allow about half an hour for each game. Turn on **Detailed roads (beta)** in
Settings to see the lines.
- **New painted lines.** Lane, centre, edge and stop lines are worked out from the game's own lanes. A ramp and the highway
  meet in a V that runs on as one long solid line, exit lanes get the short dotted line, turn lanes have their solid and
  broken yellow pair, and lines stop at the junction.
- **Painted by each country's rules.** US federal rules in ATS: yellow centre and left edge, 10 ft lines with 30 ft gaps. In
  ETS2 the national line lengths, widths and colours for Germany, France, the UK, Austria, Italy, Spain, Belgium, Denmark,
  Sweden, Finland, Norway and Iceland; other countries use the common European pattern.
- **Real shoulders.** The white line sits at the edge of the lanes and the paved shoulder outside it has the game's width.
- **Towns stand on land.** The background water no longer covers streets and houses (New Orleans, San Francisco, Seattle).
- **No more blue patches on the road.** The see-through blue lane shading is gone; the lane arrows on the card show the same.
  With two junctions close together, the route line now takes the lanes of the first one, not the second.
- **Roads no longer vanish** at the zoom between the close-up and the regional map (simple roads).
- Building the map needs less memory.

## New in 2.16.0
Run Update. It rebuilds both maps once from the game files you already unpacked (about 10 minutes for ATS and 15 for
ETS2, sometimes longer on a slow PC), so the new roads show everywhere.
- **Roads have their real shape.** The close-up map now draws every road from the game's own road pieces, with the
  right number of lanes, shoulders and centre gap, instead of one width for a whole highway. Lanes are added and dropped
  where the game does it, and roads line up with their junctions (they could sit half a lane off before).
- **Smooth merges and exits.** Ramps blend into the highway with no bumps, blocks or stubs (Jefferson City, US-54 / US-50).
- **Clean overpasses.** A road under a bridge runs straight through, no longer rounded into it like a crossroads.
- **Round roundabouts.** Each one is a single clean ring with its island, including small ones and the UK's.
- **No made-up roads.** Straight slabs of road across interchanges that don't exist in the game are gone (London).
- **Roads you can't drive on are hidden**, and so are the stubs that led to them. This includes the hidden highway pieces
  that 2.15.0 started drawing.
- The painted lines in **Detailed roads (beta)** are the next thing to be reworked; the road shape under them is the new one.

## New in 2.15.0
Run Update. It redraws both maps once from the game files you already unpacked (about 10 minutes for ATS and 15 for
ETS2, sometimes longer on a slow PC), so the road changes below show everywhere.
- **Cloverleafs look like the real thing.** The highway runs straight through, and the loops and ramps blend into it
  without pinching or moving its lanes. Ramps that pass over the junction are drawn as bridges at their own height.
- **Lines carry on smoothly through junctions.** Yellow centre lines and white lane lines no longer break or jump
  sideways on small two-lane junctions or where one-way roads meet a junction.
- **Bridges have a black border.** Their lane lines run straight on and off the bridge, and a divided highway's two
  bridges show as one wide bridge with both yellow centre lines.
- **Cleaner ramp merges.** No more stray yellow loops, short spurs where a road doubled back through a junction, or a
  kink where a two-lane ramp joins a merge (Jefferson City, US-54 / US-50).
- **Road edges don't break at map tile borders.** The edge lines and the road width now match on both sides of a border.
- **Missing highway pieces are drawn.** Highway pieces the game leaves off its own map (Mannheim: the southbound highway
  above the cloverleaf) are drawn, while hidden town streets stay hidden.

## New in 2.14.5
Run Update. Your maps stay as they are (nothing is redrawn).
- **Settings search in your language.** Searching Settings now finds settings by the words on your screen, not only by
  their English names, and accents don't matter ("reglages" finds "Réglages"). Tapping a result still jumps to it.
- **More of the app translated.** Detailed roads (beta), the Settings search box and its results, "Loading…" and the
  bank balance box are now translated in all 7 languages. A new check makes sure new settings can't stay English-only.
- **German ferry announcement.** "Nehmen Sie die Fähre" is now "Fähre nach … nehmen", matching the other spoken
  directions.
- **The language you picked in Setup sticks.** After the background helper had saved your settings (for example when it
  found MOZA Pit House or SimHub in a new place), the app could no longer read the language chosen in Setup and fell back
  to your device's language.

## New in 2.14.4
Run Update so the background helper gets the changes.
- **The start screen closes when you drive off.** Once your truck moves in the game, the "Start Navigation" screen goes
  away by itself. If your browser only lets the page talk after a tap, the first tap or key anywhere turns the voice on.
- **The TruckNav Pro window opens with the game.** When the game starts and TruckNav Pro is already running (or its
  window didn't open), the background helper now opens the window on your PC. A note an Update left behind could also
  keep the window from opening; that note now only counts for two minutes.
- **MOZA Pit House and SimHub left running in the background.** If one is still running in the system tray from an
  earlier game, the helper now brings it up on screen when the game starts (before, it thought you had it open and did
  nothing), and closes it again after the game.

## New in 2.14.3
Run Update so the background helper gets the change.
- **Everything closes after the game.** About a minute after ATS or ETS2 closes, the background helper now also closes
  the TruckNav Pro window on your PC and stops TruckNav Pro however it was started (also when Setup started it after an
  Update); the next game starts it again. MOZA Pit House and SimHub are closed too when they were opened for the game,
  also after the helper was restarted mid-game, as an Update does. Ones you had open yourself before the game are still
  left alone.

## New in 2.14.2
- **Place names in their own language.** Names written in another alphabet, like Ηράκλειο or София, are no longer read
  out letter by letter. They're said by a voice for that language when your device has one (Greek, Bulgarian, Russian,
  Ukrainian, Georgian and others), and otherwise in Latin letters (Irakleio, Sofiya) so your voice can say them.

## New in 2.14.1
Run Update: it redraws your maps' road surfaces (about 10 minutes per game, from the map you already have).
- **Simple roads flow into junctions.** Where a road meets a junction's lanes, it now ends rounded right where the
  lanes take over, instead of a knob of road sticking out past them.
- **Detailed roads (beta) tidied up.** Junction lanes that lead nowhere no longer leave stubs or blocks sticking out of
  the road, and small spikes on the road edges are rounded off.

## New in 2.14.0
Run Update with the game closed, so the new GPS plugin is installed. Update also redraws your maps' road surfaces
(about 10 minutes per game, from the map you already have: no game files or full rebuild needed).
- **Simple roads, like the game's own map (new default).** Up close, roads are now plain smooth asphalt with no lanes or
  lane lines: junction lanes that lead nowhere are left out, small gaps where road pieces meet are closed, and bridges
  blend into the road. The detailed view (every lane, lane lines and the real road shapes) is still there as
  **Detailed roads (beta)** in Settings > Appearance, off by default: there are still issues at some junctions that are
  being worked on, but you're free to try it.
- **Search in Settings.** Type what you want in plain words, like "turn off lane lines", "use kilometres" or "make the
  voice quieter", and the matching settings from every page show up, choices in their drop-down menus too. Tap one to
  go straight to it.
- **Next stop bar for pins set in the game.** With a pin (waypoint) on the in-game map, a second bar above the trip bar
  shows the next stop with its own arrival time, time left and distance, like the game's route advisor set to "next
  destination". The pin is a stop on the route: it's announced as you get close and marked when you reach it. Stops you
  add in TruckNav Pro get the same bar. The Follow route button moves up above it while it shows.
- **Road shapes that look like the game.** Where ramps join or leave, the road's edges now run on smoothly through the
  junction: the lanes reach out to the edges of the roads they join, so there are no notches or steps where a road
  meets a junction, two ramps merge into one in a clean Y, and gaps between junction pieces in the same lane are
  filled. The whole outline is then smoothed over a few metres, which also tidies up crossroads and road ends.
- **Junction pieces between two roads filled in smoothly.** Where a road changes width, drops a lane or a ramp leaves
  or joins through a junction piece, the road now runs smoothly from one road's edges to the other's instead of
  pinching in the middle.
- **Roads whose centre lines stop short of each other joined up.** Where one road's centre line ends a few metres
  before the next road's (often with only a junction's narrow lanes between them), the two are now joined as one smooth
  stretch at their own widths, instead of the road pinching to a lane's width there or breaking into lumps. Junction
  lanes that ended inside such a stretch no longer stick out past it.
- **Your own road edits.** Changes drawn in the separate TruckNav Road Editor are saved with your map
  (`road-edits.json` in the map folder) and drawn into the road surfaces: added and removed road, lines cleared and
  white lines painted. They stay through map refreshes and Updates.
- **Ferries.** Routes over the water now work all the way: at the port you get "Take the ferry to Heraklion" (card,
  turn list and voice), and it stays the next step while you wait for the boat. The crossing is drawn as a straight
  line over the water, there's no more "Make a U-turn" as you drive off the boat, and the route carries on from the
  far port. The game's own route over a ferry is now followed past the crossing too (before, it stopped at the second
  port).
- **Left and right at exits, ramps and forks.** "Keep left", "Take the exit on the right" and "Take the ramp on the
  left" now go by which side of the other road yours lies on. Before, where both ways ran almost straight on, the side
  came from which way your road bent by a degree or two, so it was often the wrong one. A stub of road that ends after
  a few metres no longer makes a keep or exit prompt where the road simply runs on.
- **Update closes the TruckNav Pro window.** The window on your PC is closed while Update replaces the app and opened
  again with the new version when it starts, instead of staying open on the old one.
- **Starting TruckNav Pro in the middle of a trip.** The game keeps its route from where it was planned, so after a
  ferry or a restart the route could lead you all the way back to that point first. It now starts from where you are.
- **Straighter route line through merges.** The blue line no longer zig-zags or hooks back where the map's lines jog
  sideways at a merge: small sideways steps on a straight stretch are eased into a smooth curve.

## New in 2.13.8
Your maps stay as they are (no map refresh needed).
- **A wrong turn in town gets you back.** Turning down the wrong street often went unnoticed: in a town you stay close to
  the route line, and being 35 m away was the only test. Driving across the route or against it now counts too, so the
  new route comes within about 30 m of the wrong turn. On the game's own route, TruckNav Pro now also takes up the
  game's reroute instead of keeping the old line.
- **Pins on the in-game map are followed.** When a screen (iPad or PC window) connected, it sent its route type
  (fastest / shortest), and TruckNav Pro then planned its own route to the job and stopped following the game's: a pin
  or stop set in game was ignored, with "off route" over and over. The game's route now stays the game's, and when you
  leave our line but are on the game's route, TruckNav Pro takes the game's route again.
- **After a U-turn the game's route is kept.** A route started at the next road point ahead, which on a long road can be
  a few hundred metres away, so you were "off route" from the start and TruckNav Pro replanned without your pin. Routes
  (ours and the game's) now start on the road you're on.
- **Stops you add in game are on the route.** A fuel, rest or repair stop added in the game's route advisor was ignored
  because the route still ended at the same place. The route now goes by the stop, in the order the game plans it.
- **Button box and wheel buttons work.** The part of TruckNav Pro that reads controllers stopped after its first message
  from the app on Windows, so it never saw a button or a controller. Assign them under *Settings → Features →
  Assign buttons*. Only a controller's first 32 buttons can be read; if yours has more, that page says so.
- **The sleep planner after you sleep.** It now offers the furthest truck stop you can still reach (it only ever looked at
  the next 6, so after a sleep it kept showing the same one), and it no longer comes and goes in towns, where the game's
  clock runs at a different speed. If one sleep isn't enough for the whole trip, it still says so.
- **"Route updated" only when it is.** With the game paused (its map open, a menu, alt-tab) the game keeps reporting
  your last speed, so standing still counted as driving off the route and it said "Route updated" every minute. Paused
  now counts as stopped, and the same route planned again isn't announced.
- **No more rerouting every few seconds** while you turn round in a truck stop's lot: each new try waits longer.
- **SimHub with the game.** Like MOZA Pit House: tick *Open SimHub automatically* in TruckNav Pro Setup (Install /
  change options), or run `enable-simhub.bat`. It opens when ATS or ETS2 starts and closes about a minute after you
  quit, unless it was already open. Switch it under *Settings → General → With the game* too.

## New in 2.13.7
Your maps stay as they are (no map refresh needed).
- **The yard is where the yard is.** A yard used to be a box around the company's whole map piece, square to the map,
  so a yard at an angle took in the street in front and the lots next door: it "started" before you'd pulled in and
  "ended" after you'd left. It's now the yard's own outline, around its driveways, gate and delivery spots. The quiet
  rule, the yard zoom and finding the trailer all use it, and the yard zoom lets go as soon as you're back out.
- **Leaving a yard: the route starts at the gate.** The line on the map starts at the yard's gate and shows which way to
  turn onto the road, with "Turn left/right" on the turn card, also when routes through company yards are switched off.

## New in 2.13.6
Your maps stay as they are (no map refresh needed).
- **Right and left near your destination.** A turn shortly before the destination (or just after the start) could be
  announced the wrong way round, or as a U-turn: the direction after the turn was measured past the end of the route.
- **The route line goes round roundabouts.** Roundabouts in one piece that the map data didn't recognise were drawn
  straight across the middle (a 3rd exit looked like "turn left") and announced as an ordinary turn. They're now found
  from the junction's ways out: drawn round the ring, and announced as "At the roundabout, take the 3rd exit".
- **"Exit the roundabout" comes sooner:** about 6 seconds before your exit instead of 3.
- **Lanes on roundabouts:** for the 3rd exit or later you're told to use the inside lane: the left lane on
  anticlockwise roundabouts, the right lane on clockwise (UK) ones.
- **Quiet in company yards.** Inside a yard there are no spoken directions and no rerouting; they start once you've
  driven out, like the game's own GPS. Pop-ups, the yard view and "You have arrived" still work.
- "Your destination is on the left/right" is worked out from the road before you turn in, so it's no longer thrown by
  the last bend into the place.

## New in 2.13.5
Your maps stay as they are (no map refresh needed).
- **ETS2's big roundabouts are roundabouts.** Roundabouts built from separate road pieces (most big ones in ETS2) weren't
  recognised, so you got a muddle of "turn left, turn right", or nothing. They're now found from the road layout itself:
  "At the roundabout, take the 3rd exit", and "Exit the roundabout" as your exit comes up. Clockwise (UK) ones too.
- **Every turn is announced at the turn.** Each turn now gets a heads-up, "In a quarter mile, turn right" about 10
  seconds before, and "Turn right" right at it.
- **Turns that were missed:** forks (the road splits into two branches) now say "keep left" or "keep right" on any road;
  two turns close together (right, then left 35 m on) are both announced instead of cancelling each other out.
- **A junction you come back to is announced again** (rerouted round the block, back out of a yard): before, it stayed
  silent for a few minutes after you'd been told once.
- "Route updated" no longer cuts off a direction that's being spoken.
- Downloads: each release is now just **Source code (zip)**. "Tell me about updates" offers it, and Setup's Update
  installs from it.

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

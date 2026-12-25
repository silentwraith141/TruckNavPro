# TruckNav Pro – tablet GPS and dashboard for American Truck Simulator / Euro Truck Simulator 2

TruckNav Pro runs on your gaming PC and turns an iPad (or any tablet, phone, or a second monitor) into a truck GPS and a
CarPlay-style dashboard: live map with turn-by-turn voice directions, the route you set in the game, your music (Spotify, Apple Music or YouTube Music),
your job details, and a hitch assist that pops up when you back up to a trailer.

Everything is free. After setup it needs no internet connection, no account and no subscription.
Available in English, Deutsch, Français, Español, Italiano, Polski, Nederlands and Português (Brasil).

![TruckNav Pro driving through Jefferson City, from the light look to the dark one](https://raw.githubusercontent.com/silentwraith141/TruckNavPro/main/trucknav-pro/docs/images/driving.gif)

| Light | Dark |
|---|---|
| ![Dashboard with map, music, job and company, light](https://raw.githubusercontent.com/silentwraith141/TruckNavPro/main/trucknav-pro/docs/images/dashboard.png) | ![Dashboard with map, music, job and company, dark](https://raw.githubusercontent.com/silentwraith141/TruckNavPro/main/trucknav-pro/docs/images/dashboard-dark.png) |
| ![Panels you arrange: map, gauges and music, light](https://raw.githubusercontent.com/silentwraith141/TruckNavPro/main/trucknav-pro/docs/images/panels.png) | ![Panels you arrange: map, gauges and music, dark](https://raw.githubusercontent.com/silentwraith141/TruckNavPro/main/trucknav-pro/docs/images/panels-dark.png) |
| ![Gauges, light](https://raw.githubusercontent.com/silentwraith141/TruckNavPro/main/trucknav-pro/docs/images/gauges.png) | ![Gauges, dark](https://raw.githubusercontent.com/silentwraith141/TruckNavPro/main/trucknav-pro/docs/images/gauges-dark.png) |
| ![Log Book, light](https://raw.githubusercontent.com/silentwraith141/TruckNavPro/main/trucknav-pro/docs/images/logbook.png) | ![Log Book, dark](https://raw.githubusercontent.com/silentwraith141/TruckNavPro/main/trucknav-pro/docs/images/logbook-dark.png) |
| ![The whole map with state lines, light](https://raw.githubusercontent.com/silentwraith141/TruckNavPro/main/trucknav-pro/docs/images/states.png) | ![The whole map with state lines, dark](https://raw.githubusercontent.com/silentwraith141/TruckNavPro/main/trucknav-pro/docs/images/states-dark.png) |

![Hitch assist](https://raw.githubusercontent.com/silentwraith141/TruckNavPro/main/trucknav-pro/docs/images/hitch.png)

The look follows the time of day in the game (dark from 8 PM to 6 AM), or pick one yourself: Settings → **Map style**. The
pictures have **Detailed roads (beta)** turned on, as it is from the start (Settings has the switch), with sample company figures.

> **Unofficial fan project.** Its look is modeled on TruckNav Sim by Rares Muntean (GPL-3.0), but all the code is new.
> It is not made or endorsed by SCS Software. The map is built from **your own game files** on your own PC.

## Download

Get the newest version from the [Releases](https://github.com/silentwraith141/TruckNavPro/releases/latest) page: under **Assets**, click **Source code (zip)**.
Use the release rather than the green "Code → Download ZIP" button: the release is the tested version. Extract the zip,
then follow [Install with TruckNav Pro Setup](#2-install-with-trucknav-pro-setup).

Already installed? Download the new zip, run **TruckNav Pro Setup.bat** from it and click **Update**.

---

## Contents

1. [Before you start](#1-before-you-start)
2. [Install with TruckNav Pro Setup](#2-install-with-trucknav-pro-setup) (one time, about 30-60 minutes, mostly waiting)
3. [Every time you drive](#3-every-time-you-drive)
4. [Optional: start TruckNav Pro and MOZA Pit House with the game](#4-optional-start-trucknav-pro-and-moza-pit-house-with-the-game)
5. [What it does and how to use it](#5-what-it-does-and-how-to-use-it)
6. [Updating to a new version](#6-updating-to-a-new-version)
7. [Troubleshooting](#7-troubleshooting)
8. [Uninstalling](#8-uninstalling)
9. [Credits and licenses](#9-credits-and-licenses)

---

## 1. Before you start

You need:

- A **Windows 10 or 11** PC with **American Truck Simulator** and/or **Euro Truck Simulator 2** installed **from Steam**.
  Start the game at least once before setting up.
- **16 GB of RAM** (building the map uses a lot of memory once) and about **15 GB of free disk space** during setup.
- An **internet connection** during setup.
- An **iPad, tablet or phone on the same Wi-Fi network as the PC**. A second monitor on the PC also works.

You don't need to install anything by hand: TruckNav Pro Setup checks for the free tools it needs and installs whatever is missing.

## 2. Install with TruckNav Pro Setup

1. **Before unzipping:** right-click the downloaded zip → **Properties** → at the bottom tick **Unblock** (if you see it) → **OK**.
2. Right-click the zip → **Extract All…** (anywhere, for example your Downloads folder).
3. In the extracted folder, double-click **`TruckNav Pro Setup.bat`**. Click **Yes** when Windows asks for permission.
   (If Windows shows "Windows protected your PC", click **More info → Run anyway**.)
4. The **TruckNav Pro Setup** window opens. It shows what's already on your PC. Click **Install** and choose:
   - **Install folder** (default `C:\TruckNavPro`)
   - **Load map data from American Truck Simulator** / **Euro Truck Simulator 2**: tick the games you play (it shows which games it found)
   - **Install the game plugins** (keep this on, and close the game first)
   - **Start TruckNav Pro automatically** when the game starts
   - **Open TruckNav Pro in a window on this PC** (for a second monitor)
   - **Open MOZA Pit House automatically** when the game starts (and close it after)
   - **Desktop shortcuts**
5. Click **Install**. Setup installs any missing free tools (Git, Node.js, Python and the **Visual Studio C++ build tools**), the map unpacker,
   your maps, the game plugins and your choices. A progress bar shows how far along it is and about how long is left
   (the first install takes roughly 30-60 minutes, mostly the Visual Studio download and building the maps).
   Windows may ask for permission a few times while tools install: click **Yes**.
6. When it says **All set!**, it shows the address to open on your iPad. Click **Start TruckNav Pro now**.
7. On the iPad, open **Safari**, go to that address (like `http://192.168.1.25:8091`) and tap **Start Navigation**.
   Tip: Share → **Add to Home Screen** makes it an app icon.
8. The **first time** TruckNav Pro starts, Windows Firewall asks about **Node.js**: tick **Private networks** → **Allow access**.
   In the game, click **OK** on the "SDK plugins" message (it shows every time you start the game; that's normal).

If a step fails, Setup says why and shows a **Retry** button: fix the problem (for example close the game) and click Retry to continue from there.
**Show details** has the full output.

Run **TruckNav Pro Setup** again any time (there's a shortcut on the desktop) to change these choices, add the other game's map,
update, or uninstall.

## 3. Every time you drive

1. Double-click the **TruckNav Pro** shortcut on the desktop (or let it start by itself with the game, see the next section).
2. Open TruckNav Pro on the iPad (the home screen icon, or the address in Safari) and tap **Start Navigation**.
3. Start the game.

## 4. Optional: start TruckNav Pro and MOZA Pit House with the game

A small background helper can do these for you while ATS or ETS2 is running. The easiest way to turn them on or off is **TruckNav Pro Setup → Install / change options**. You can also use these files:

| Feature | Turn on | Turn off |
|---|---|---|
| **Start TruckNav Pro** with the game, stop it about a minute after you quit | `enable-autostart.bat` | `disable-autostart.bat` |
| **Open MOZA Pit House** with the game, close it about a minute after you quit | `enable-moza.bat` | `disable-moza.bat` |
| **Open SimHub** with the game, close it about a minute after you quit | `enable-simhub.bat` | `disable-simhub.bat` |

- The first time you turn one on, Windows asks for permission (**Yes**). The helper runs as a Windows scheduled task, so it can open
  and close Pit House without asking every time. It starts with Windows, uses almost no resources, and only checks every few seconds whether the game is running.
- `enable-moza.bat` finds MOZA Pit House by itself. If it can't, it asks you to paste the folder (right-click the Pit House shortcut → **Open file location**, then copy the address bar).
- If Pit House or SimHub was **already open** before you started the game, the helper leaves it alone and doesn't close it.
- You can also tick these in TruckNav Pro Setup (**Install / change options**, "When the game starts").
- After the first time, you can switch both on and off on the iPad too: **Settings → General → With the game (on the PC)**.
- What the helper did is written to `%LOCALAPPDATA%\TruckNavPro\autostart.log`.
- If you move the TruckNav Pro folder, run the enable file(s) again.

## 5. What it does and how to use it

### Apple Maps look

- **3D map** while driving: the map tilts back toward the horizon (tap **3D/2D** on the map, or Settings → Appearance → 3D map).
- **3D buildings** in towns (blocks at each building's real size and height, from the map designers' placed buildings). Setup finds them with an extra unpacker step; if that step fails, everything else still works.
- **Lane guidance** in the turn card: an arrow for every lane, with the lanes you want in white (from the intersection data in your game files).
- **Map style** (Settings → Appearance): **Auto** switches the whole map and the panels between day and night with the in-game clock (night from 8 PM to 6 AM), **Light** and **Dark** stay put, and **My colors** uses your own.
- **Smooth route line** that follows the curves of the road instead of cutting corners.
- **Routes through company yards**: from the trailer out to the road and from the gate to the drop-off spot, along the yard's driveways instead of through the buildings (Settings → Navigation; maps updated with 2.12.5 or newer).
- **Wait for reverse**: hitch and parking assist open once you put it in reverse inside the yard (Settings → Navigation).
- **Save map sample** (Settings → Updates & help): the map around your truck as one file, to send with a road or route problem.
- **Seamless junctions**: crossroads drawn as one surface with curbs and stop lines; ramps, splits and merges flow into the road, with lane lines that carry on through them (Settings → Appearance).
- **Seamless road surfaces**: up close, all the asphalt is one shape with edge lines that never break, gaps in the game data filled in, and centre turn lanes and medians drawn where the game has them (Settings → Appearance; maps updated with 2.13 or newer, see [Junctions and interchanges](#junctions-and-interchanges)).
- **Wait for the trailer**: at the pickup, the app says to hook up your trailer before giving directions to the delivery (Settings → Navigation).
- **Finish the turn first**: the next turn only shows and is said once you're through the one you're making (Settings → Navigation).
- **Route in your lane** up close: the line runs in your lane, moves into the lanes the lane arrows say to use, and at junctions it takes the turn lane for the way you go (Settings → Appearance → **Route in your lane**).
- **Road directions**: "turn right onto I-80 East" (Settings → Navigation).
- **Says which lanes to use**: "keep right, use the right 2 lanes" (Settings → Navigation).
- **Roundabouts**: the route line goes round the ring and you hear "at the roundabout, take the 2nd exit" (Settings → Navigation → **Roundabout exits**; maps updated with 2.12.11 or newer).
- **Default zoom**: pick the zoom the map drives at, or Auto to zoom with your speed (Settings → Map details by zoom). The start screen shows the app and server versions (also in Settings → Updates & help).
- **Apple-style lanes** when zoomed in: gray asphalt, white dashed lane lines, yellow center lines, with lanes through junctions and ramps joining the roads as one surface.
- The trip pill shows **arrival · time · distance**, and the speed limit looks like a US sign.

### Map details

- **Zoom in** and every lane is drawn with its lane lines, the double yellow in the middle of two-way roads, and the yellow/white edge lines of divided highways.
- **Traffic lights and stop signs** show at intersections when you're zoomed in (from the intersection data in your game files).
- **Water and terrain**: oceans, lakes, rivers, national parks, forested mountains, deserts and wetlands from real-world geography,
  lined up with the game map the same way SCS scales the real world. Towns in the game are bigger than real life, so near a town the water
  can be a little off; the game's own roads and town areas are always drawn on top.
- Turn each one on or off in **Settings → Appearance → Colors & map**. The water and terrain colors follow your Background color.
- **Choose how far out each detail shows** in **Settings → Appearance → Show when zoomed in**: lane lines, traffic lights and stop signs,
  gas/parking/service icons and their names. Zoom is shown as a percentage (100% = closest); a small "Zoom 63%" badge appears next to the
  zoom buttons while you zoom, so you can see the number to use. Lanes can show from 65% (roads are drawn a bit wider than life there
  so the lanes stay readable); traffic lights from 50%.

### Dashboard (CarPlay style)

The home screen is made of panels: **Map**, **Music**, **Current job** and **Company** to start with, plus **Vehicle** (fuel, range,
odometer, wear), **Gauges** and **Log Book** you can add. Tap **+ Add** (bottom right) to add a panel, and **Edit** to arrange them (tap **Done** when finished):

- **Size**: each panel has **Small**, **Medium** and **Large**. Beside the map, Small is half the column (a square), Medium is the
  full column width, and Large is the full width and twice as tall. With no map (or under the map on a portrait iPad), the panels
  use the whole screen in the same proportions. Panels fill gaps by themselves, and each one tidies its contents to the space it
  has (a short Music panel puts the song and buttons on one row, a Small Job panel shows just the cities and arrival time, and so on).
- **Order**: the arrows move a panel earlier or later.
- **Remove**: ✕. The map is a panel too: remove it and the other panels fill the screen; add it back with **+ Add → Map**.
- **Swap sides**: the green ⇄ button on the map puts the map on the right and the panels on the left (and back).
- **Map size**: on the map, **Half**, **Normal** or **3/4** of the screen. At 3/4 the other panels are shown Small, one per
  row (your own sizes come back when you make the map smaller again).

Your layout is remembered.

**Company** shows your bank balance, money earned in the last 7 in-game days with a day-by-day chart, deliveries, expenses and net.
Tap it (or the bank button in the dock) for the full view with fuel, tolls, fines and ferries, and your latest payments.
Two sources are put together:
- **Your own payments** as they happen: jobs, fuel, tolls, fines, ferries.
- **Your saves**, checked every 10 seconds: the real balance, and every **hired driver's** trips with what they earned and cost
  (wages, fuel, upkeep). Whatever nothing else explains, like repairs or a new truck, is listed as **Repairs, purchases and
  other**. Any save works, also from Steam Cloud profiles: autosaves, or press F6 for a quick save. The app only reads them.
If no save is found, type the balance in once on the company screen; it's then kept up to date from your payments.

### Log Book
The notebook button in the dock opens your **driver's daily log**. It writes itself from what the game sends:
- **Driving**: the truck moves (a stop of less than 10 game minutes, like a red light, stays driving). **On duty**: stopped with the
  engine running. **Off duty**: stopped with the engine off. **Sleeper**: you slept, or slept on a ferry.
- **Remarks**: pickups, deliveries, fuel, fines, ferries and sleep, numbered on the grid. Tap one to find it.
- The arrows turn the page. Tap a bar on the right to open that day. Days are in-game days.
Add the small version to the home screen with **+ Add → Log Book**.

### Report a problem
Tap the speech bubble under the zoom buttons when something looks wrong. It saves the last 2 minutes of your drive, a picture, the
log and the map around you as one zip on your PC, and nothing leaves it. Download it in **Settings → Features → Saved reports, drives
and logs** and attach it to an issue on GitHub. The switch for the button is in the same place.

### Gauges

The **Gauges** button in the dock opens your truck's instruments: speedometer, tachometer with the gear (N, R1, …), and dials for
fuel, AdBlue, air pressure, oil pressure, oil temperature, water temperature, battery voltage and brake temperature. Dials turn
orange at the game's own warning levels (low air, low oil pressure, hot water, low battery, low fuel) and red when it's serious.
Units follow Settings (mph, psi, °F or km/h, bar, °C). Add the smaller **Gauges** panel to the home screen for speed, rpm, fuel and air.

On an iPad (or any screen at least 900 pixels wide) TruckNav Pro opens as a dashboard:

- **Dock** on the far left: real time at the top, in-game day and time at the bottom, and buttons for **Dashboard, Maps, Music, Job & truck, Gauges, Company, Settings**.
- **Map** on the left with all the navigation.
- **Music** at the top right and your **job** at the bottom right.
- **Tap any card** to make it full screen. The expand button at the top of the map's buttons makes the map full screen.
  The dock's **Dashboard** button brings you back. On a portrait iPad the map goes on top with the two cards underneath.
- Prefer the classic full-screen map with a tab bar? **Settings → General → System → Screen layout → Map only**.

### Gauge cluster (second screen)

A full-screen instrument panel for a small screen in your dash, a second monitor or a spare tablet, in two looks.

| Classic | Modern |
|---|---|
| ![Gauge cluster, classic look with chrome and woodgrain](https://raw.githubusercontent.com/silentwraith141/TruckNavPro/main/trucknav-pro/docs/images/cluster-classic.png) | ![Gauge cluster, modern digital look](https://raw.githubusercontent.com/silentwraith141/TruckNavPro/main/trucknav-pro/docs/images/cluster-modern.png) |

- **On the PC:** open the **Gauges** screen and tap **Open on the second screen**, or go to Settings → **General** → **Gauge cluster**. It opens
  full screen on the second screen (the smallest one, if there are several). Close it with **Alt+F4**.
- **With the game:** turn on **Open them with the game** in the same place. They open when the game starts and close after you quit.
- Wrong screen? Run `open-gauges.bat -Screen 2` in the TruckNav Pro folder with the screen's number.
- **On a tablet or phone:** open `http://<your PC>:8091/gauges`.
- **Tap the screen** for the look, units, day or night lighting, size and full screen. Night lighting comes on with your headlights.
- Run the game in borderless or windowed mode, so touching the gauges doesn't minimize it.

### Navigation

- **Take a job** and the route appears. With the GPS plugin installed (step 5), TruckNav Pro follows **exactly the route the game picked**,
  including a destination you set yourself on the in-game map. The trip bar shows a compass icon while it follows the game's route.
- **Turn card** at the top: the next turn, its distance and a "then" preview. **Tap it to drop down a list of every turn on the route**,
  with distance and arrival time (five at a time; scroll for more). Tap a turn to see it on the map; **Follow route** brings you back.
- **Road names**: directions say the road, e.g. "Take the ramp onto I-70", and on long stretches "Continue on US-63 for 12 miles" (spoken as "U.S. 63"). Names come from the road signs in your map, so refresh your map data once to get them.
- **Exit numbers**: on freeways, directions read the game's own exit signs, e.g. "Take exit 358 to US-75 toward Fairview"
  (Settings → Navigation → **Exit numbers**). Maps updated with 2.11 or newer.
- **Learned arrival times**: while you follow routes, TruckNav Pro learns how fast you really drive on freeways, main roads
  and in towns (breaks and pauses don't count) and adjusts arrival times to match. Settings → Navigation →
  **Learn my driving for ETAs** (with **Reset** to start over).
- **Lane arrows** come from the junction you're actually at; when nearby junctions overlap, it shows the one whose lanes go
  your way, or none, never another junction's arrows.
- **Ferries and trains**: the turn card and the turn list show the price, how long the crossing takes in the game and whether
  you're rested after it (each minute on board gives a minute of driving back). Arrival times count the hours the game's clock
  jumps. Tap a port on the map to see every crossing from there.
- **Voice directions** only at real decisions (turns, exits, real forks), not for every lane split or curve.
- **Search** ("Where to?") for any city, company, gas station, parking or service: **Go** sets the destination, **+ Stop** adds a stop.
  Long-press the map, or tap a map icon, to drive there.
- **Trip bar** at the bottom: tap it for **Routes** (Best / Shortest / Scenic), **Stops**, and **Nearby** (nearest gas, parking, service).
- A destination you pick in TruckNav Pro wins over the game's route until you tap **End**.
- **Ended the route by accident?** If the game still has a route, a card offers **Use game route**: tap it and guidance comes back.
- Distances match the game's own GPS. To see arrival times in game time: Settings → Navigation → **Estimated time → Game**.

### Music

The music card shows what's playing on the PC in **Spotify**, **Apple Music** (the Microsoft Store app) or **YouTube Music** (its desktop app, or
music.youtube.com in Chrome / Edge / Firefox): album art, the song, a progress bar, and previous / play-pause / next buttons.
The card stays on the app it's showing (it doesn't jump to another app by itself, e.g. between two YouTube songs, when YouTube
disappears from Windows for a moment). When
more than one is open, the card shows a button per app (Spotify, YouTube Music, YouTube, …): tap one to switch the card and its
controls to it. Regular YouTube videos in the browser work too (play / pause / skip). Settings → Music app sets which one it starts on.
It reads Windows' own media controls (what the volume pop-up shows), so there's nothing to sign in to, and free Spotify works too.
Music playing on another device (Spotify Connect, AirPlay, a phone) (a phone, a speaker) can't be seen from the PC, so play it on the PC.

### Job and truck

The job card shows from → to, cargo, weight, damage, payout, progress, arrival time, drive time, deadline (orange when it's getting tight,
red when late), fuel, range and when you need to sleep. Tap it for the full **Job & truck** page with vehicle damage.
Warnings for low fuel, needing rest and late deliveries appear on the right edge of the map.

### State lines

Zoomed out, the map shows state and province lines (dashed) and country borders (solid). Their shapes come from
Natural Earth like the water layer, moved to where the game's own roads cross from one state or country into the next, so
every town is on the right side. Settings → Map details by zoom → **State lines** sets the zoom where they appear: they show at that zoom
and further out, and 0% turns them off.

### Junctions and interchanges

Maps built with 2.9.1 or newer draw the real lanes through junctions, ramps, merges and interchanges, following the
game's own lane curves, with white edge lines on ramps and merges. Older maps drew those pieces as straight dark stubs,
which looked skewed next to the roads and had no lanes. **To get this, run TruckNav Pro Setup → Update** once: it
rebuilds your map from the game files you already unpacked (a minute or two, no re-unpacking).
Where a junction piece's lanes don't cover it (many ramps and road changes), the road itself is drawn instead, so every
ramp connects. Roads and shoulders are drawn as wide as in the game (Settings → Appearance → **True road widths**).
Up close, roads and lane lines are smoothed so they curve instead of showing kinks and zigzags from the map data
(Settings → Appearance → **Smooth roads**).
Bridges and overpasses are drawn on top of the roads and water they cross, with a darker edge and a soft shadow, so
you can see which road goes over which (Settings → Appearance → **Bridges and overpasses**; maps updated with 2.12 or
newer). They're found from the heights of the roads and the ground in your game files.

**Which lane to be in**: up close the route line runs in the middle of the lanes that go your way (one lane: in it, several:
in the middle of them), moves over before each junction and follows the game's own lanes through it. With Detailed roads
(beta) the turn lanes have painted arrows as well (maps updated with 2.18 or newer).

**Painted lines by the rules** (Detailed roads (beta), maps updated with 2.17 or newer): lane, centre, edge and stop lines
where the game's lanes are, painted the way each country does it: the US federal manual (MUTCD) in ATS, and in ETS2 the
national rules for the countries whose official tables were found, with the common European pattern for the rest. The
rules are in `web/markings.json`, with where each number comes from. Shoulders have the width the game gives each road.

**Real road shapes** (maps updated with 2.16 or newer): up close, every road is drawn from the game's own road pieces, with
the number of lanes, shoulders and centre gap each piece really has, so roads line up with their junctions, lanes are
added and dropped where the game does it, and ramps blend smoothly into the highway. Overpasses cross the road below
without joining it, and roundabouts are one clean ring. Roads the game hides because you can't drive on them aren't drawn.

**Seamless road surfaces** (maps updated with 2.13 or newer): up close, all the asphalt around you is drawn as one
shape, the way Apple Maps does it, and the white edge lines are traced around that shape, so they run on around every
corner, junction, merge and split without a break. Where the game data leaves gaps, TruckNav Pro fills them in by rules
that apply everywhere on the map: pieces that stop a few metres short of each other are joined, a road that drops a lane
narrows smoothly into the lane that carries on, a crossroads' turning lanes become one surface with rounded corners,
small notches and steps are smoothed away, and the grass V where a ramp leaves the road stays a clean point. Many
two-way roads have a centre turn lane or a median that the map data doesn't record; TruckNav Pro works it out from where
the game's own junction lanes start, and draws it (a turn lane with a yellow line each side, or a grass median when it's
wider than 5 m). Settings → Appearance → **Seamless road surfaces** (switching it off draws roads as before). The surface
is worked out when your map is built, so **run TruckNav Pro Setup → Update** once: it refreshes your map from the game
files you already unpacked (about 10 minutes for a whole map).

### Zoom

The map zooms by itself with your speed (closer in town, farther out on the highway). Zoom with + / − or pinch while it's
following you and it **keeps your zoom** (still following you and the route) and stops zooming with speed. Tap **Auto zoom**
to hand it back.

### Job flags

Like in the game, the map shows a **green flag** where your trailer waits for pickup and a **red flag** on the drop-off spot. The green
flag sits on the trailer itself once the game reports it, and goes away when you hook the trailer. Zoom in to see the company names.

### Parking assist

When you arrive at the delivery company with the trailer hooked (within about 230 ft, driving slowly), a **Parking assist** panel pops up.
The picture stays fixed on the drop-off spot (green) while your truck and trailer are drawn at their real positions and angles.
It picks one spot per job (the one the game's route leads to, or the one you approach) and keeps it while you manoeuvre; if it's
the wrong one, tap the spot the game wants. It judges "parked" the way the game does, by the trailer's own position, and it
learns the game's exact spot from each delivery, so it gets more precise after your first one.

- **Farther than about 20 ft:** *Overhead overview* (rig, spot and a distance ruler), *Rear approach* (the back of the trailer against
  the spot's lines, with the distance left to the end of the spot) and *Spot plan* (the spot, the spots around it and your rig).
- **Close in:** *Rear end* ("At the end", or how far to go / how far past) and *Spot plan* (room left on each side).

Along the bottom: distance to the spot, angle, side-to-side and the truck–trailer bend. When the job completes it shows "Delivered"
and closes by itself (or tap **Back to map**). It needs a map built or refreshed with version 2.6.0 or later; for the direction each
spot faces, rebuild the map from the game files (Setup → Install with the map ticked).

### Zoom to the yard

Pulling into the pickup or the delivery company, the map turns flat and zooms so the whole yard fits around your truck,
with a green flag on the trailer to pick up (where the game reports it) and the red flag on the drop-off spot. It goes
back to normal when you leave. Pinch or zoom by hand to keep your own zoom (all the way in to 120%). Settings → Features → **Zoom to the yard**.

**Close-up at the trailer or drop-off:** within about 80 m of the green or red flag, the map closes in on your truck and
the flag, and sits at 120% once you're close, so you can see exactly where the trailer is going. Your + / − zoom here is
remembered separately. Settings → Features → **Close-up at the trailer or drop-off**.

### More than one screen

With TruckNav Pro open on several screens (iPad, the PC window, a browser tab), only one speaks the directions: the
screen you used last, or the one you choose in Settings → Navigation → **Speak directions on**.

### Hitch assist

When you back up to a trailer (within about 115 ft, slower than about 13 mph), a **Hitch assist** panel pops up and changes with distance:

- **Far away (more than about 20 ft):** *Overhead overview* (your truck, the trailer and a ruler with the distance), *Side approach*
  (side view of truck and trailer, so you can see the trailer height) and *Coupling plan* (top-down).
- **Close in:** two close-ups, *Side approach* (fifth wheel, drive axles and trailer nose, with "Height OK" or how high/low the trailer is)
  and *Coupling plan* (fifth wheel and kingpin from above, "Lined up" or how far off).

Close in, the fifth wheel (plate, slot and jaws) and the kingpin are drawn on top of the see-through trailer, ringed in blue and amber. Along the bottom: distance, side-to-side, trailer angle and height.
It closes by itself once you're hooked up, or tap **Back to map**.
After you take a job, the route goes to the trailer first; once the game says the cargo is loaded, it switches to the delivery.
Hitch assist and parking assist can each be turned off in **Settings → Features → Assists**.

### Features (Settings → Features)

Every extra can be switched on or off:

- **Fuel planner**: when the fuel left won't get you to the destination, a warning appears with the last fuel stop on your route
  you can still reach. Tap the warning, then **Add fuel stop** to put it on the route.
- **Sleep planner**: when your rest timer runs out before you arrive, it offers the furthest truck stop you can reach in time
  (**Add rest stop**).
- **Weigh stations**: a heads-up (spoken too, with voice on) before a weigh station on your route, or just ahead when roaming.
- **Speed warning**: the speed turns red when you're over the limit by the amount you set, with an optional chime.
  (There are no speed camera alerts: the game files TruckNav Pro reads don't say where cameras are.)
- **Button box, wheel & keys**: see below.
- **Keep screen awake**: stops the iPad from dimming and locking while TruckNav Pro is open.
- **Tell me about updates**: checks GitHub for a newer version. When there is one, a card shows up while you stand still, with **Download** on it
  (on an iPad it opens on your PC). The download is under Settings → Features too.
- **Copy diagnostics**: versions, status and the recent log in one text, ready to paste into a bug report.
- **Drive recorder**: saves your last 5 drives (what the game reported: position, speed, job, trailer, the in-game route)
  on the PC in `%LOCALAPPDATA%\TruckNavPro\recordings`, a few MB per hour. A drive can be played back exactly
  (`node server\server.mjs --replay <file>`), so a problem you hit can be reproduced and fixed.
- **Saved logs**: the app log of the last 10 sessions is kept in `%LOCALAPPDATA%\TruckNavPro\logs`.
  **Saved reports, drives and logs** in Settings → Features lists both, with download links.

### Button box, wheel and keyboard

Settings → Features → **Assign buttons**: tap **Assign** next to an action and press a button on your button box, wheel or a
keyboard key within 10 seconds. Actions: zoom in/out, auto zoom, follow route, route overview, 2D/3D, north up, voice on/off,
repeat the next direction, show the dashboard / full map / gauges / music / job, and play/pause, next and previous song.
It works while the game is in front, and needs no game restart. TruckNav Pro reads controllers through Windows (up to 32 buttons
and the hat switch per controller) and only watches the keyboard keys you assign. Music buttons act once on the PC, the rest on
every screen you have open.

### Languages

TruckNav Pro Setup asks for your language the first time, and TruckNav Pro uses the same one. Change it any time in Setup
(top right) or in the app (Settings → General → Language; "Automatic" follows Setup). Voice directions use a voice for that
language when your device has one. The translations are in `web/i18n/` as plain text files: corrections are welcome.

### iPad: full screen

In Safari, tap **Share → Add to Home Screen**, then open TruckNav Pro from its icon: it runs full screen without the browser bar.

### Settings

Settings are saved separately for ATS and ETS2: colors and map style, fonts, units, voice and voice choice, ETAs in real or game time,
default route type, button and text sizes, north-up map, screen layout, and the "with the game" switches.

## 6. Updating to a new version

1. Download the new version (the update card in the app has the button), then unblock and extract the zip (anywhere, for example Downloads).
2. In the **new** folder, double-click **`TruckNav Pro Setup.bat`** and click **Update** → **Update now**.
   (Or open Setup from the desktop shortcut, click **Update**, and paste the path of the new zip.)

Setup stops TruckNav Pro for a few seconds, swaps in the new files and starts it again. **The game can keep running** and the iPad reconnects
by itself. Your maps, settings and choices stay. If the in-game route plugin also changed while the game is running, Setup says so: run Update
once more later with the game closed.

You only need to rebuild the maps after a big game update or a new map DLC (tick **Also rebuild my maps** in Update).

Setup's home screen has a **Maps** card that shows which version built each map, with a **Refresh map data** button: it converts your maps again with the current version (lanes, buildings, traffic lights) in a few minutes, without reading the game files again.

Maps built by an older version get the new lane, traffic light and stop sign details automatically during Update (a minute or two per game),
as long as the unpacked game files in `%LOCALAPPDATA%\TruckNavPro\work` are still there. If you deleted that folder, Update tells you to tick
**Also rebuild my maps** instead.

## 7. Troubleshooting

**The TruckNav Pro Setup window doesn't open.** Run `TruckNav Pro Setup.bat` again and click **Yes** on the permission question.
If it still doesn't open, open `http://127.0.0.1:8099` in any browser while Setup is running. What Setup did is written to
`%LOCALAPPDATA%\TruckNavPro\setup.log`.

**Setup says winget is not available** (or `0-install-prerequisites.bat` does). Install **App Installer** from the Microsoft Store, or install the tools by hand
(the links are in step 2 under "Installing the tools by hand").

**`1-setup-unpacker.bat` says something is missing or "the native build failed".** Run `0-install-prerequisites.bat` again: every line must say
**ok**. Close the window, then run `1-setup-unpacker.bat` again. If you just installed something, restart the PC first.

**`2-build-map.bat` fails partway.** Most often the PC ran out of memory: close other programs (browser, game) and run it again. 16 GB RAM is recommended.
After a very new game update the unpacker may not support it yet: delete `%LOCALAPPDATA%\TruckNavPro\unpacker`, run
`1-setup-unpacker.bat latest`, then `2-build-map.bat` again.

**The iPad page won't load.**
- The iPad and the PC must be on the same Wi-Fi network (not a guest network).
- Type the address exactly as the TruckNav Pro window shows it, including `:8091`. `localhost` only works on the PC itself.
- Firewall: Windows Security → **Firewall & network protection** → **Allow an app through firewall** → **Change settings** → tick **Private** next to **Node.js**.
- On the PC, check that the network is set to **Private**: Settings → Network & internet → your Wi-Fi/Ethernet → **Private network**.

**The iPad says "Game offline" or "waiting for the game" while you're driving.** The telemetry plugin isn't loaded. Close the game, run
`3-install-game-plugins.bat` again, start the game and click **OK** on the SDK message. The TruckNav Pro window says
`telemetry plugin revision ...` when it's connected.

**It doesn't follow the route I set in the game.** Look at **Settings → General → System → In-game route** on the iPad:
- "not installed": close the game and run `3-install-game-plugins.bat`.
- "not supported on this game version yet": a game update changed things. TruckNav Pro plans its own routes until the plugin is updated.
- "does not match the map data": rebuild the map with `2-build-map.bat`.
- A destination you picked on the iPad wins over the game's route until you tap **End**.

**No music, or "Nothing playing".** Play something in Spotify, Apple Music or YouTube Music **on the PC** (not on your phone). The TruckNav Pro window prints
`music: now playing from Spotify.exe` when it sees it. Other `music:` lines say what's wrong.

**MOZA Pit House doesn't open or close.** Check `%LOCALAPPDATA%\TruckNavPro\autostart.log`. If it says "program not found", run `enable-moza.bat` again.

**No voice.** Tap **Start Navigation** first (the iPad requires a tap), make sure the iPad isn't muted, and check Settings → Navigation → **Voice navigation**.

**The game shows the "SDK plugins" message every time.** That's normal while plugins are installed; just click OK.

**Hitch assist never appears.** The TruckNav Pro window prints `hitch assist: game reports ...` when the game shares trailer data.
If it never does, the game isn't sharing that trailer with plugins.

**Map mods (ProMods, etc.)** aren't supported; the official map is used.

## 8. Uninstalling

Open **TruckNav Pro Setup** (desktop shortcut) → **Uninstall**, choose what to remove (the program, the game plugins, your maps, the shortcuts)
and click **Uninstall**. The tools Setup installed (Git, Node.js, Python, Visual Studio Build Tools) stay, because other programs may use them;
you can remove them in Windows Settings → Apps.

## Files

```
TruckNav Pro Setup.bat       install, update or uninstall (start here)
0-install-prerequisites.bat  step 2: checks for / installs Git, Node.js, Python, Visual Studio C++ tools
1-setup-unpacker.bat         step 3: downloads and builds the map unpacker
2-build-map.bat              step 4: builds your map from your game files
3-install-game-plugins.bat   step 5: installs the telemetry and GPS plugins into the game
start-trucknav.bat           runs TruckNav Pro
enable-/disable-autostart.bat   start TruckNav Pro with the game
enable-/disable-moza.bat        open MOZA Pit House with the game
remove-gps-plugin.bat        removes the GPS plugin from the game
water-test.bat               one-time test: looks for water and bridges in your game files (changes nothing)
server/  web/  tools/  plugin/   the program itself
```

**Testing without the game:** `start-trucknav.bat --sim` drives a simulated truck on your built map.
Options: `--simspeed 5` (faster), `--simjob none` (no job), `--simgame ets2`.

## Advanced: manual setup with the numbered files

#### Step 1 – Unzip TruckNav Pro

1. **Before unzipping:** right-click the downloaded zip → **Properties** → at the bottom tick **Unblock** (if you see it) → **OK**.
   (This stops Windows from asking "Do you want to run this file?" for every file.)
2. Right-click the zip → **Extract All…** → extract to **`C:\`**, so you end up with a folder **`C:\TruckNavPro`**.
   Any folder works, but keep the path simple (no special characters). Don't run anything from inside the zip.

In this guide, "double-click `something.bat`" means double-click that file inside `C:\TruckNavPro`.
A black window opens and shows what's happening. Read what it says at the end, then press a key to close it.
If Windows shows **"Windows protected your PC"**, click **More info → Run anyway**.

#### Step 2 – Install the free tools (`0-install-prerequisites.bat`)

You normally don't need these: TruckNav Pro Setup runs the same steps. They're handy for redoing one step by itself.

Double-click **`0-install-prerequisites.bat`**. It checks for:

| Tool | Why |
|---|---|
| **Git** | downloads the map unpacker |
| **Node.js** (LTS, 20 or newer) | runs TruckNav Pro and the map tools |
| **Python 3** | needed to build the map unpacker |
| **Visual Studio Build Tools** with the **C++** workload | needed to build the map unpacker (a free Microsoft download) |

Each line shows **ok** or **missing**. If something is missing, type **Y** and press Enter: it installs the missing tools with
Windows' built-in installer (winget). Windows asks for permission for each one; click **Yes**. The Visual Studio Build Tools are
a big download (2–6 GB) and take 10–20 minutes, so be patient even if the window seems stuck.

When it's done, **close the window and double-click `0-install-prerequisites.bat` again**. Every line should now say **ok**.
If one still says missing, restart the PC and check once more.

<details>
<summary>Installing the tools by hand instead (if the automatic install doesn't work)</summary>

- Git: https://git-scm.com/download/win (default options are fine)
- Node.js: https://nodejs.org, the **LTS** version (default options are fine)
- Python: https://www.python.org/downloads/. On the first screen of the installer **tick "Add python.exe to PATH"**.
- Visual Studio Build Tools: https://visualstudio.microsoft.com/visual-cpp-build-tools/ → **Download Build Tools** → in the installer
  tick **"Desktop development with C++"** → **Install**. (If you already have Visual Studio, open the **Visual Studio Installer**,
  click **Modify** and make sure **"Desktop development with C++"** is ticked.)

Then run `0-install-prerequisites.bat` to check.
</details>

#### Step 3 – Download the map unpacker (`1-setup-unpacker.bat`)

Double-click **`1-setup-unpacker.bat`** (5–10 minutes). It downloads and builds the free, open-source map unpacker.
It's finished when it says **"Done. Next: run 2-build-map.bat"**.

#### Step 4 – Build your map (`2-build-map.bat`)

Double-click **`2-build-map.bat`**, type **1** for American Truck Simulator or **2** for Euro Truck Simulator 2, and press Enter.
It finds the game in your Steam library (or asks you to paste the game folder) and builds the map from your game files: 10–30 minutes,
depending on your PC and DLCs. It's finished when it says **"Map ready"**.

Play both games? Run it again and pick the other one. Run it again after a big game update or a new map DLC.

#### Step 5 – Install the game plugins (`3-install-game-plugins.bat`)

**Close the game first.** Then double-click **`3-install-game-plugins.bat`**. It puts two small plugins into the game's
`bin\win_x64\plugins` folder (Windows may ask for permission; click **Yes**):

- **`scs-telemetry.dll`**: lets TruckNav Pro see your truck's position, speed and job. It's the standard free plugin many trucking apps use.
  If you already have it (for example from another app), it's kept; otherwise it's downloaded from its official GitHub page.
- **`rignav_gps.dll`**: lets TruckNav Pro follow the route you set on the in-game map. It only *reads* the route; it never changes the game.

Start the game. It now shows a message about **"SDK plugins" / "Advanced SDK features"**: click **OK**.
This message appears every time you start the game while plugins are installed; that's normal.

#### Step 6 – Start TruckNav Pro (`start-trucknav.bat`)

Double-click **`start-trucknav.bat`**. Leave this window open while you drive (you can minimize it).

The **first time**, Windows Firewall asks about **Node.js**: tick **Private networks** and click **Allow access**.
(Without this the iPad can't connect.)

The window shows an address like:

```
On your iPad, open:  http://192.168.1.25:8091
```

#### Step 7 – Open it on the iPad

1. On the iPad, open **Safari** and type the address from the window (the numbers will be different on your network).
2. Tap **Start Navigation** (this turns on voice directions and keeps the screen awake).
3. Tip: tap the **Share** button → **Add to Home Screen**. Now TruckNav Pro opens full screen from its own icon, like an app.

Using a second monitor instead? Open **http://localhost:8091** in a browser on the PC. Voice directions then come out of the PC's speakers.

**That's it.** Start the game, take a job, and the route appears.

## 9. Credits and licenses

TruckNav Pro's own code is under the MIT license (see `LICENSE`). Parts made by others keep their licenses:


- Look and features inspired by TruckNav Sim by Rares Muntean (GPL-3.0). No code, images or voice files from it are included.
- Map unpacker (downloaded in step 3): TruckSim Maps by truckermudgeon (GPL-3.0).
- Telemetry plugin (downloaded in step 5): scs-sdk-plugin by RenCloud (MIT).
- GPS plugin (`plugin/`): uses memory locations worked out by the open-source ETS2LA plugin (MIT, © 2024 Dario Wouters,
  https://github.com/ets2la/plugin), see `plugin/ETS2LA-PLUGIN-LICENSE.md`. SCS Telemetry SDK © SCS Software.
- Water and terrain: made with Natural Earth (public domain, naturalearthdata.com), see `nature/README.md`.
- Road surfaces: Clipper by Angus Johnson (Boost Software License 1.0), `tools/vendor/clipper.cjs`, see `tools/vendor/clipper-LICENSE.txt`.
- Icons: Lucide (ISC license), `web/licenses/Lucide-ISC.txt`. Font: Plus Jakarta Sans (SIL Open Font License), `web/licenses/PlusJakartaSans-OFL.txt`.

### Map unpacker repairs itself

Before each map build Setup checks that the map unpacker's packages are in place. If an earlier install stopped halfway
(the error "Cannot find package '@truckermudgeon/base'"), it reinstalls them, and links them by hand if npm doesn't. If it still
can't, delete `%LOCALAPPDATA%\TruckNavPro\unpacker` and run Install again.

### MOZA Pit House

enable-moza.bat (and Setup) find the Pit House app itself, never its installer. If an older version saved the installer, the
background helper finds the app again the next time you start the game.

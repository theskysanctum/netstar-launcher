# NetShell

A controller-friendly app and web launcher for Windows, built with Electron and plain web tech
(HTML, CSS, JS — no framework).

It lives in the notification area and draws an overlay with three tabs: **Apps**, the programs you
add by hand; **Web**, NetShell's built-in sites plus the websites you keep there; and **Gaming**,
the launchers NetShell finds on the PC. Shipped tiles and user-added tiles are separate, unlabelled
grids. Pick a tile and the overlay gets out of the way, so that window comes up in front. The overlay is transparent — your desktop and its icons show
through it.

While NetShell runs, Windows' own taskbar has its auto-hide trigger disabled and is hidden outright,
so it cannot slide up when the pointer reaches the bottom edge. The taskbar's previous state is put
back when NetShell quits. The Windows key opens NetShell rather than the Start menu; Win+<key>
combinations (Win+E and the like) still reach Windows.

NetShell draws its own bar along the bottom edge. A left click brings an app up maximised; a second
click puts it away. A right click asks first: a small dialog names the window, and its buttons close
it or leave it alone (`Escape` cancels). Only one question is ever on screen, and the window is asked
to close rather than killed, so it can still prompt to save. Windows of the same program share one
button, which shows how many there are; windows opened from the Web tab never share, so each site
keeps a button that is only its own, and it carries the site's own icon rather than the browser's.
Every button has a picture, whether or not the app was ever added to the Apps tab: the icon the
window itself shows (which is where Electron apps such as Freebuff keep their logo, since their .exe
has none), then the executable's icon from Windows, and when neither exists the program's initial on
a grey tile — never a blank one. A window whose program is in the Apps tab wears that tile's name and
logo instead, so a launcher entry names and pictures what it starts: RetroBat's entry covers the
EmulationStation window one folder beneath its own, and no deeper, so a games tree installed under a
Steam or Epic entry keeps each game's own name and icon. Web tab windows keep their own site name
and icon. The strip is updated in place rather than redrawn, so a title change
or an icon that arrives late does not make it blink, and if the bar window is closed while NetShell
runs it puts itself back. The bar claims no work area of its own, so maximised windows run
underneath it and nothing on screen resizes when it hides or comes back, and it gets out of the way
entirely while a fullscreen window (a game, a video, `F11`) is in front — only once the foreground
has stayed fullscreen across a second check, so a window that passes through it cannot make the bar
blink out and back. Exclusive-fullscreen frontends can leave Windows with no foreground window at
all, so a lone window filling the display counts the same way, while the desktop and Windows' own
surfaces never do. NetShell Play is the one program the bar is told about rather than finding out:
while its window is up — fullscreen over the shelf, or minimized behind an emulator — the bar is
put down at once and the bottom edge cannot bring it back, because the frontend's own start menu is
the way out of it. The Windows key is held back the same way, so the launcher cannot be opened over
Play either, and so is the guide button: the popup menu is the shell's too, so with Play in front
the key does nothing at all (an emulator Play started is the window in front instead, and there the
menu still opens to leave the game). The volume, Wi-Fi and Bluetooth quick controls are held back with
them, and so are the notification cards: a card raised while Play is in front is kept in the
notifications list without ever being drawn over the shelf. All of them come back when Play has gone. The real bar is put back exactly as it was when NetShell quits. The battery, speaker, Wi-Fi and Bluetooth controls sit at the right of the bar, in that order. The
battery fills with the charge and shows the percentage beside it, and a press opens **Settings →
Power**; a machine without a battery shows no button at all. Clicking the speaker opens compact
quick controls above the bar, scrolling over it adjusts the output volume, and right-click mutes it.
Wi-Fi and Bluetooth have a right-click menu for their radio and settings. The bar has no notification
area of its own, so a tray icon an app registers stays in Windows' notification area: it comes back
with the taskbar when NetShell quits, and windowed mode leaves Windows' taskbar, meter included,
alone — Windows keeps that setting in a key only an administrator can write.

The launcher, bar, quick controls, keyboard and close dialog all scale from the short side of the
display, with 28px body text and a 24px floor for secondary copy, so they stay legible on a
television at 10–20 feet. The launcher and settings reflow for portrait displays, and every window
repositions itself when the display is rotated or its resolution or scaling changes; the bar grows
with the display instead of staying a desktop-sized strip.

## Run it

```bash
npm install
npm start
```

`npm run dev` runs the launcher in a small normal window instead — use that while developing. It
starts hidden; the tray icon or the shortcut brings it up.

## Using it

| Action | How |
| --- | --- |
| Show / hide the launcher | The Windows key, `Ctrl` + `Alt` + `Space`, or click the tray icon |
| Switch tab | **Apps** / **Web** / **Gaming**, beside the search box |
| Open an app or site | Click its tile, or `Enter` on the selected one |
| Switch windows | Click a button on NetShell's bar at the bottom |
| Search everything | Type once the launcher is up — programs, sites and games all match, whichever tab is showing |
| Recent things | The **Recent** row above the grid, newest first; **Clear** empties it |
| Unlock the Adult shelf | Press its chip and enter the PIN (A opens the keypad, digits only); it stays open while the launcher is in use, and locks itself when that launcher is put away or the section is left |
| Move between tiles | `←` `→` `↑` `↓` (follows the grid columns) |
| Clear the search | `Esc` (a second `Esc` hides the launcher) |
| Put the launcher away | `Esc`, `Alt` + `F4`, or the tray icon |
| Add something | The `+` button, top right: a file picker in Apps, a form in Web |
| Remove a tile | Hover it, click `×` |
| Use the desktop from the controller | Left stick moves, X clicks and Circle right-clicks, right stick scrolls, L1/R1 step the launcher's tabs and go back and forward in Brave, L2/R2 step the chips under those tabs and the Adult sorts below them, L2 forward |
| Type something | `Ctrl` + `Alt` + `K`, or press *L3* (click the left stick) |
| Power options | The power button, top right |
| Open settings | The gear button, top right, or tray menu → *Settings…* |
| Audio quick controls | Click the speaker, or `Ctrl` + `Alt` + `Shift` + `V` |
| Wi-Fi quick controls | Click the Wi-Fi icon, or `Ctrl` + `Alt` + `Shift` + `W` |
| Bluetooth quick controls | Click the Bluetooth icon, or `Ctrl` + `Alt` + `Shift` + `B` |
| Quit NetShell | Windowed mode: tray menu → *Quit NetShell*, or power button → *Exit NetShell*; kiosk mode hides *Exit* until it is turned off |
| Start with Windows | Settings → **Advanced** → *Start with Windows*: an ordinary per-user Run entry, not a shell replacement |
| Choose the screen | Settings → **Display** → *NetShell display*: the launcher, bar and panels follow it |
| Games and emulators | Settings → **Advanced**: the *games folder*, the *emulators folder* and any number of *drive pools* |

**Start with Windows** uses Electron's per-user login item — the same `Run` entry a normal startup
shortcut uses. Explorer stays the Windows shell: it starts first, the taskbar is there, and NetShell
takes the taskbar only once it is up. A failed launch therefore costs an app, not the desktop; there
is no Winlogon value to repair and no administrator rights involved. Turning the switch off removes
the entry again.

Settings → **Advanced** also says where gaming and emulation live: the **games folder** the family
reads, the **emulators folder** NetShell Store installs into, and any number of **drive pools** —
more folders on any drive, merged into the same library, so a collection split across drives still
reads as one list. The emulators folder is searched one level down
(`Emulators/<emulator>/<program folder>/`), which is how a store install is laid out, so an emulator
installed by NetShell is found the same way as one installed by hand. The Gaming tab's Emulated row
lives in NetShell Play now, which reads that same folder; there, Start opens a small menu —
**Resume**, **Manage the library**, **Exit to NetShell** — walked with the d-pad instead of dropping
straight into Manage. Exit is the only way out of it: the window has no frame, a close asked for any
other way is turned down, and while it is open NetShell's bar and its Windows-key launcher stay off
the screen. The choice is the family's,
not one window's: it is kept in `%APPDATA%\netshell\gaming.json` and NetShell Store installs into
that emulators folder while NetShell Play, Downloads and the other programs read that games folder
and its pools, so a collection or an emulator on another drive is used by every one of them. The first run
takes across whatever folder each of those programs had already saved for itself, so a choice made
before the setting was shared is kept, and the shared value wins from then on.

The Web tab starts with NetShell's built-in sites and the Apps tab with NetShell's permanent
entries; your own websites and programs go in the second grid. Websites are still typed in and
programs are picked by hand. Hover a user-added tile to edit its name, address or program path and
its icon, or to remove it.

The Entertainment tab sorts its sites twice. The chips across the top pick the kind — Video, Music,
Social, Cloud, Books, Adult — and a strip down the left picks what it costs: **Free**, **Freemium** or
**Premium**. A tile that is not free says so in its corner, `$` for a site that is paid and `?` for
one with a free tier and a paid one above it, and each cost tab carries how many tiles the pressed
chip holds, so a paid service is known before it is opened. On Video, Music, Books and Adult the
costs stay at the top of the column and the sorts are a drop-down under them — the FMHY sections the
harvest keeps, labels and all, with NetShell's own **Hubs** shelf first — with a tick on the sort
showing; both narrow the same grid, so a few hundred tiles become the shelf you wanted. A chip or a sort opens on Free whenever
Free holds tiles, and otherwise on the cost that holds the most, so the studios and AI sorts, which are
sold far more than given away, never open on an empty or a one-tile grid; pressing a cost yourself is
still a filter, and it may be empty. A website added by hand is free: there is nothing at add time to
say otherwise.

Video, Music and Books do not stop at the sites NetShell ships. They also carry the free streaming,
live TV, radio, podcast and reading sites catalogued by [FMHY](https://fmhy.net/): 1,292 of them, one
row per host, in `electron/fmhy-sites.js`. Its tools, clients, torrent indexers
and its NSFW page are not part of the harvest, and nothing is fetched at build time — the list is a
file in the repo. `npm run fmhy` fetches FMHY's pages again, keeps the same sections, drops anything
NetShell already ships and rewrites that file, saying what it added and what went (`--dry-run` to look
first).

The three shelves also carry [The Index](https://theindex.moe/)'s anime, manga and novel sites — 209 of
them, in `electron/index-sites.js`, filed under the same sorts as FMHY's rows of that shelf. Hentai,
image board and doujin sites come with them, behind the parental section like the rest of Adult. Its
applications, its BitTorrent trackers and its VPNs are left out: programs, clients and subscriptions
rather than a site to watch or read. `npm run index` fetches its API again and rewrites that file the
same way (`--dry-run` to look first); The Index is Unlicense and open source.

And they carry what r/Piracy's [megathread](https://rentry.co/5sahc) lists: 113 more, in
`electron/megathread-sites.js`. Its anime, movies and TV, books and music pages are read, each section
filed under the FMHY sort for the same shelf; its games, mobile, software and tools pages are not,
since those are programs rather than a site to watch or read, and the sites it marks NSFW stay off
these shelves. `npm run megathread` reads the pages again and rewrites that file the same way
(`--dry-run` to look first).

## Gaming

The **Gaming** tab is a fixed set of tiles: RetroBat, Steam, Heroic and Playnite, kept
alphabetical. Epic and GOG games are opened through Heroic, so neither launcher has a tile. A tile is live when that launcher is on the PC — found at a usual
install place, or added to the Apps tab (a RetroBat under `D:\Games` is there because it is in Apps,
and it keeps the name and logo that entry has). One that is not installed yet stays on the tab,
dimmed and showing its initial, and works once the launcher is there. Only the launchers are listed,
not the games inside them, and another launcher is one more line in `electron/gaming.js`.

The Games tab's **Web** chip carries 517 browser games, and its strip files them by genre: arcade,
adventure, shooter, platformer, sports and racing, simulation, strategy, RPG, MMO, sandbox, party and
tabletop, puzzle, physics, trivia, rhythm, idle, hack and slash, fighting, battle royale, life sim,
creative, retro and educational. Four hundred and sixty-seven of those are FMHY's, taken from its
gaming page, where it already files its browser games by genre — `electron/webgames-sites.js`, one
entry per site, each with the category it is drawn under. The one-off games that page lists above its
first genre heading carry no genre of their own, so the harvest files those by hand from the line FMHY
gives each: a crafting game is a puzzle, a Mario fangame a platformer, a virtual pet a life sim. Its
clients, wikis and chats are left out. `npm run webgames` reads the page again and rewrites that file,
saying what it added and what went (`--dry-run` to look first).

Its **Adult** chip holds the adult shops NetShell knows — Nutaku, DLsite, Kagura, JAST and
MangaGamer — and twenty-eight adult game sites: the portals that play in the browser (Best Porn
Games, Funny Games' adult shelf, Mopoga, Lewdzone, Hentai Heroes, Play Classic's adult shelf,
itch.io's adult tag, LustNexus, SexGames.cc, SexGames.xxx, Comdotgame, Lewd.ninja, im3D, Hentai
Games, EroticGames.com, EroGames, Lewdspot and Games of Desire), the communities that catalogue and
patch the rest (F95zone, LewdCorner, LoversLab, Fenoxo's forums and play page, FapForFun), and the
two niches the big portals file too shallowly: otome (Otome, Otome Games Online) and furry
(PlayFurryGames, Kemono Games). Those twenty-eight are listed in `electron/gaming.js` with the other
web games. Beside them sit the 573 sites Best Porn Games catalogues, one tile each in
`electron/adultgames-sites.js`, filed under the Games strip's own categories the way that page files
them into its forty sections, so this chip is narrowed by genre too (`npm run adultgames` reads those
pages again and rewrites the file, saying what it added and what went; `--dry-run` to look first).
The shops keep their own run pinned at the top of the chip, and the strip narrows only the sites below
them, so a store is never filed under a game's genre or lost in Other. Everything adult exists only
while the parental section is open: locked, the tiles and the category strip are not drawn, their
names and addresses never reach the page, and their icons are not fetched.

## Parental controls

Settings → **Credentials** sets a 4–8 digit PIN. With one set, the Adult chips stay on the Games
and Entertainment strips but their tiles are away until the PIN is entered at the chip — on a
controller, A on the prompt opens a digits-only keypad, and A on a key types it. The unlock is a
session, not a setting: putting the launcher away, stepping off the Adult tab, changing the PIN or
turning the Adult switch off locks it again. While it is locked, Adult sites and games are
also left out of search and the Recent row, so a search cannot be a way round the shelf. Five wrong
tries are free; after that the wait doubles from 30 seconds up to five minutes and is remembered
across restarts. The kiosk switch is behind the same PIN when one is set, since it is the control
that hides *Exit NetShell*.

## One window per address

Each site opens through Chromium's app mode (`--app=<url>`): its own window, no tabs, no address
bar. The window's AppUserModelID is derived from the address up front, so clicking a site that is
already open focuses that window instead of starting a second one. A different address gets its own
window.

## Controllers

Windows exposes PlayStation and Switch controllers as plain HID devices, while games only read
XInput, so NetShell bridges the two: **SDL3** reads whichever controller is connected and its state
is pushed into a **virtual Xbox 360 pad** created through **ViGEmBus**. A game then sees an ordinary
Xbox controller.

The SDL3 build is NetShell's custom one, compiled with the dynamic **libusb** backend. That is what
lets it see wired Nintendo Switch 1 and Switch 2 controllers, which SDL's official Windows binaries
cannot enumerate. Joy-Cons are combined into one pad, and the bundled community
**GameControllerDB** adds mappings for third-party Switch pads and other controllers that SDL does
not recognise on its own.

NetShell also does the desktop mapping itself, which is what replaces JoyXoff: the left stick moves
the pointer, the south face button (X on a DualSense, A on an Xbox pad) holds the left mouse button
and the east face (Circle, B) the right, L2/R2 step the kind chips under the launcher's tabs and,
under the Entertainment tab's Adult chip, the sorts below them — L2 forwards, R2 back, and the
pressed sort is scrolled into the strip's band — the right
stick scrolls up and down or, pushed left and right, side to side, and a DualShock/DualSense
touchpad drags the pointer and clicks like a laptop trackpad. The wheel spins up as the stick is held and coasts a little when it
is let go, rather than jumping straight to a fixed speed. L1/R1 send `Alt` + `←`/`→` only while
Brave is the foreground app, on every controller; they do nothing in other apps. Input is sent with
`SendInput`, so it is ordinary mouse and keyboard input to whatever has focus. The pointer has a
radial stick deadzone and a cursor response curve for drift and fine control, and the triggers learn
their resting pressure with release hysteresis. A fullscreen window
in front — a game, a video, `F11` — switches it off, the same test the bar uses to step aside, and
a held button is let go first so a trigger held when a game comes up cannot leave the desktop
dragging. The switch, pointer speed, deadzone and curve, and the wheel's speed and spin-up, are in
**Settings → Input** (the gear button, top right). If JoyXoff is still running both will act on the pad, so only one of them should be left on.

The virtual pad exists only while a real controller is connected, so nothing shows up as a phantom
second pad when you are not using one. Plugging in a different controller takes over from the first,
and a controller on a cable is preferred over one connected over Bluetooth when both are present.

A controller is picked up whenever it appears: while none is attached the bridge resets SDL's input
backend every few seconds, so a pad plugged in after NetShell started — or plugged back in — shows up
within a moment, with no restart. The virtual pad goes away with the controller it was made for.

If the physical pad should not appear alongside the virtual one (DirectInput and HID apps see both),
HidHide from Nefarius can hide it from everything else; the launcher's own executable then has to be
white-listed so the bridge keeps reading it. Without HidHide the bridge still works, controllers are
just listed twice.

NetShell also steps aside for the programs that read the controller themselves: **NetShell Play**,
and every emulator it knows how to wire — PCSX2, DuckStation, melonDS, MAME, Dolphin, RPCS3,
shadPS4, Cemu, Vita3K, xemu, Xenia, Ruffle, Azahar, PPSSPP, Supermodel and Visual Pinball. While one
of those has a window open, wherever the focus is, the virtual pad is unplugged and the pointer
mapping stands aside: alt-tabbing away from a game does not put a second pad back in its port list,
and the program sees one real controller and answers to it. Both come back when the last of their
windows closes. The names are the core's emulator table, so an emulator installed under a renamed
executable is not recognised as one.

**RetroArch is the exception, and it is wired the other way round.** Its config is given
`input_joypad_driver = "xinput"`, which sees no HID controller at all, so RetroArch plays from
NetShell's virtual Xbox pad rather than the real one: a PS1 or N64 core gets an ordinary Xbox pad,
the same one an XInput game would get. Its window therefore keeps the pad plugged in even while
NetShell Play is still on screen behind it — which is the moment a game starts, and the one case
where asking "is any window open that is not RetroArch" would leave it with no controller at all.
The launch also passes `netshell-retroarch.cfg` with `--appendconfig` (written by the core beside
the emulator): no OSD, no menu combo, no save-state or fast-forward hotkeys on the pad, so a resting
thumb cannot overwrite a save. Saving and loading are the launcher panel's rows instead, and they
work by sending RetroArch one function key.

Standing aside is only ever the virtual pad. NetShell's own handle on the controller stays open
through it, and the saved lights are still written: any program that opens the pad — RetroArch, or
a game under HidHide — paints its own player-1 colour over the lightbar as it opens, so the chosen
colour, dots and triggers are set again a second and a half after that window appears. The same
handle is what the pad feed serves to NetShell Play, so closing it while a game is in front takes
the controller away from both. Only the virtual pad goes; the reading and the light writes stay.

A NetShell that is restarted — or killed and started again — beside a running game does not disturb
it. The bridge comes up with its pad unplugged, the first window poll runs at once and decides from
the windows already open whether the pad belongs (in for RetroArch, out for a game that reads the
controller itself), and the pad is plugged within a second. Every plug-in says where it landed —
`Controller bridge: virtual pad in XInput slot 0` — because the slot is the only thing RetroArch can
see: it reads slots 0–3 and nothing else, so a pad that never arrived and a pad that arrived too high
would both look like a dead controller. A killed NetShell leaves nothing behind: the device the
bridge made goes within a sampling tick and its slot empties. Windows keeps a PnP record for every
pad ever plugged in, which is why the device list grows one `Xbox 360 Controller for Windows` entry
per launcher start, nearly all of them marked not present; they hold no slot, so one can never stand
in front of the live pad.

A game on the Games tab's **Standalone** chip can ask for the same guard from its Edit dialog.
**Hold NetShell's pad back** is on by default, and switching it off gives that game the virtual pad
back, which an XInput-only game may need — and forgets the `pad-guard.json` entry its
last launch wrote down, so a later restart does not keep the pad away on its behalf. A guarded game is held by the windows its
launch puts up rather than by its executable, so a shortcut or a launcher exe counts the same; a
game started from its own desktop shortcut is not seen, because nothing asked NetShell to start it.
Which games asked is written to `pad-guard.json` beside the other NetShell stores the moment they
ask, because a window handle does not outlive the launcher: one restarted — or killed and started
again — beside a guarded game still keeps the pad away, and the entry goes as soon as the game's
last window closes.

For the same reason a sibling program cannot open the pad itself — NetShell holds it, and HidHide can
hide it from everything else. So NetShell shares what it reads: `electron/pad-feed.js` serves a
sample at 30 Hz on a loopback socket (name, buttons, axes, one JSON line each, plus a keep-alive when
nothing changes), and NetShell Play navigates from that instead of starting a controller stack of its
own. The port and a one-off token are written to `%APPDATA%\netshell\pad-feed.json` while the launcher
runs, so a listener joins without guessing and nothing else on the machine can pose as the feed. The
socket is bound to 127.0.0.1, needs no firewall rule and goes away with the process; a named pipe
would have been tidier, but creating one is refused on this machine (EACCES from both Node and
Electron). With nothing listening it costs one sample a tick.

This needs the ViGEmBus 1.22.0 driver installed — it is a kernel driver, so NetShell does not ship
or install it. `SDL3.dll`, `libusb-1.0.dll`, `ViGEmClient.dll` and the GameControllerDB file are
vendored in `vendor/` with their licences and loaded through `koffi`, so no build tools are needed.

| Controller | SDL3 button | XInput button |
| --- | --- | --- |
| Cross / B (Switch) | SOUTH | A |
| Circle / A (Switch) | EAST | B |
| Square / Y (Switch) | WEST | X |
| Triangle / X (Switch) | NORTH | Y |

Sticks and both triggers are forwarded; stick Y is flipped because SDL and XInput disagree on which
way is up. Rumble from the virtual pad is not sent back to the physical controller. On a
Nintendo-layout Switch controller the on-screen keyboard swaps its hint labels to match the pad's
physical A/B/X/Y buttons; a third-party pad whose mapping already matches its labels keeps the
normal wording.

SDL numbers every joystick it can see, and the virtual pad is one of them, so left to itself it
lights the real controller as player 2 (red lightbar, two dots). The launcher therefore owns the
lights: SDL is told not to touch the player LEDs before its input starts, and `lightPad()` in
`electron/gamepad.js` writes the DualSense's own output report to set the lightbar colour and the
player dots — player 1 is a single centre dot. USB uses report `0x02`; Bluetooth uses `0x31` with
the sequence/tag header and Sony's CRC32. Pads that are not a DualSense use SDL's colour handling.

The lightbar colour and the dot pattern are chosen in **Settings → Input**: a colour picker
and five dots that toggle the pattern (centre dot alone is player 1). Each controller gets its own
saved values in `leds.json`, keyed by its vendor/product and serial number (or model name when the
pad exposes no serial), so swapping pads swaps their lights; the values saved before this change
remain the fallback for a controller with no profile yet. Changes apply as the controls move, and
the **Reset controller lights** button restores that controller to the blue centre-dot default.

DualSense adaptive triggers are in the same pane, with an effect and a strength for the left and
right triggers separately. **Off**, **Rigid**, **Pulse** and **Full click** are the fixed presets:
Rigid holds a constant resistance from the top of travel, Pulse buzzes the trigger, and Full click
puts a stiff region near the end that gives way. They are written as the pad's own simple trigger
effects — feedback `0x01`, weapon `0x02`, vibration `0x06`, and off `0x05` — in each trigger's
11-byte block of the same USB or Bluetooth report as the lights, and saved per trigger in
`triggers.json`; a file saved before the split still applies its one preset to both. The effect is
deliberately static: NetShell presents an Xbox pad to games, so game-driven adaptive-trigger effects
are not forwarded, and a game that talks to the physical DualSense directly can take the motors
back. Other controllers ignore the setting.

Later DualSense revisions (hardware generation 0x04 and up) wire the outer two player LEDs
together and the inner two together, so only symmetrical patterns can light at all. The launcher
reads the generation from the pad's version feature report (`0x20`) and, on such a pad, treats
each click as selecting the pair and says why under the dots; an earlier pad keeps all five dots
independent. Only the lightbar itself is full-range colour on every revision.

The light report is sent half a second after the pad is picked up (and again two seconds later):
written at the very moment SDL opens the device it is dropped. Each light change goes out as three
reports: the pad's release-LEDs frame (`valid_flag1` bit `0x08`), then the colour, then the dot
pattern in a frame of its own with the no-fade bit set, so it shows at once instead of fading from
the old pattern, the way `dualsensectl` and SDL set the dots. The release frame is resent with
every change because the pad can ignore it while its Bluetooth startup animation is still running.
The trigger effect is sent when the pad connects or the setting changes; later light-only reports
leave it running.

RetroArch reads the pad through XInput, so it cannot paint over any of this. Every game that opens
the real controller itself can — SDL lights player 1 blue with a single dot as it opens the device —
so for those the saved lights are written again 1.5, 4 and 8 seconds after the game's window appears,
whichever of the two arrangements the game uses.

## On-screen keyboard

A PS3-XMB-style key grid in a dark rounded panel, with the text typed so far and a caret above
it. It types into whatever window has focus and
never takes focus itself (`focusable: false`, shown inactive), so it works system-wide, not only
inside NetShell; the launcher is put away when it opens, so focus falls back to the app in front.
Every key goes out through `SendInput` — characters as Unicode, so a keycap types what it says
whatever the keyboard layout — and the window ignores the mouse, so a click can never take focus
away from the app being typed into.

| Control | Does |
| --- | --- |
| D-pad | Move the selection |
| A | Type the selected key |
| X | Backspace |
| Y | Space |
| R3 | Shift — tap for one key, double-tap to lock |
| Right stick | Drag the keyboard around the screen |
| Enter | Type it and close the keyboard |
| B, or *Done* | Close it |

A PIN prompt asks for a **digits-only pad** instead of the full grid: 1–9, 0, backspace and Enter in
four rows, so a controller cannot put a letter into a field that only takes numbers. It is the same
window and the same keys — only the layout and the hint line change.

L3, the left stick's click, opens the keyboard from anywhere and closes it again — the same toggle
Ctrl+Alt+K is.

Ctrl, Alt and Win are keys on the bottom row: switch one on, then a letter or digit, and the
combination is sent as a shortcut (Ctrl+C, Alt+Tab, Win+E) rather than typed. Shift's symbol is
printed in the corner of each key that has one. While the keyboard is open the controller pointer is
paused, so the sticks move only the keyboard and the selection.

## Settings

The gear button, top right, opens a two-pane settings sheet over the launcher: sections on the
left, their controls on the right — **Input**, **Theme**, **Wi-Fi**, **Bluetooth**, **Audio**,
**Display**, **Power**, **Profiles**, **Devices**, **Credentials**, **Advanced** and **About**. **Input** shows
what pad is connected, holds the controller pointer switch and speed and the keyboard shortcut, the
pointer's size (32, 48 or 64px), its ring motion (turn, turn slowly, still) and whether the text and
link cursors are replaced too, remembers the lightbar colour and player dots for each controller (the
colour is a preset grid or red, green and blue sliders), and configures each DualSense trigger's
effect; **Theme** sets the UI font, accent colour and how much
the launcher dims the desktop behind it; **Wi-Fi**, **Bluetooth** and **Audio** are the bar's quick
controls with the room to spread out; **Display** chooses the screen NetShell lives on and holds the
brightness slider; **Power** shows the battery, the power plans and the power actions; **Devices**
is NetShell Connect — the phone app's download, this computer's pairing code and paired phones, and
the clipboard sent to one; **Credentials** is every API key the family uses (below) and the parental
PIN; **Advanced** is the games folder, the emulators folder, the drive pools, *Start with Windows*,
and profile export/import; **About** shows the version, the build number, an update check that can
install the newer build for you (NetShell closes and the setup starts it again), the log folder and
a diagnostics copy. The sheet opens on its section list; choosing a section with A or a
click moves focus to that section's controls on the right, and Back returns to the list. Back from
the list closes the sheet, as does hiding the launcher, and the tray's *Settings…* item opens it
directly. Audio, Wi-Fi and Bluetooth opened from the bar close the launcher when Back is pressed
from the list; opened from Settings or the tray they return to the grid. The theme is saved to
`settings.json` beside the other NetShell stores.

A controller can use the sheet on its own: the d-pad moves focus within the current level — the
section list, then the selected section's controls — A selects a section or presses the focused
control, and on a text field it opens the on-screen keyboard. Left/right change a picker or slider,
holding one repeats, B goes back one level (to the list, then out), and L1/R1 move between sections.
The PIN prompt opens with its field focused, ready for the on-screen keyboard (L3).

### Profiles and saves

NetShell keeps one **profile** per person. A profile has its own tiles, sites, settings, theme,
controller lights and triggers, parental lock, history, logs and game saves. Games, emulators,
BIOS files, API keys and the phone pairing stay shared by every profile on the PC.

**Settings → Profiles** lists the profiles with their colour and icon. It adds a profile (name,
colour and icon), edits one, switches to another and deletes one that is not active. The
**Ask which profile at start** switch turns the picker on or off. When it is on and two or more
profiles exist, a fullscreen picker asks **Who's playing?** before NetShell starts; the d-pad or
left stick moves, A or Enter chooses, and NetShell restarts into that profile. A click does the
same. Switching from Settings also restarts NetShell, and deleting asks first and removes that
profile's folder with its saves.

A new profile starts empty and gets the shared game library at once. The folder NetShell used
before profiles (`%APPDATA%\netshell`) stays the base: `profiles.json` holds the registry,
`profiles/<id>/` is each profile's folder, and the shared files stay beside them. On the first
run the old store files move into the first profile, **Main**, so nothing is lost.

Game saves follow the profile too. RetroArch gets two extra lines in its kiosk append config
(`savefile_directory` and `savestate_directory`) that point at `saves/retroarch` and
`saves/retroarch/states` in the active profile; old saves from RetroArch's own folders move into
Main's copy the first time Main starts a game. PCSX2, DuckStation, Dolphin and PPSSPP keep their
saves under Documents in fixed folders; NetShell replaces those folders with directory links to
this profile's `saves/` copy at every start (junctions on Windows, so no administrator rights are
needed). Existing save files are moved into the profile the first time a folder is linked, and
switching profile switches the links with no copy step, so memory cards and save states change
with the person. Saves written beside the ROM, as melonDS does, stay shared with the game file.
`netshell --profile=<id>` starts straight in a profile and skips the picker.

### API keys

**Settings → Credentials** is the only place a key is typed, and every NetShell program reads the
same file: `%APPDATA%\netshell\api.json`, owned by the core (`api-keys.js`) so the launcher, NetShell
Play and NetShell Store share one store instead of keeping a copy each. It holds an **IGDB** client
id and secret (box art for the Games tab), a **Real-Debrid** token, a **RetroAchievements** username
and web API key (Play hands the pair to an emulator's RetroAchievements core and reads the
trophies), and a **GitHub** token (Store uses it for release downloads when GitHub throttles the
anonymous ones). Only those services and fields are read or written, so a hand-edited file cannot
smuggle anything else in, and nothing in a repository or a release carries a key: they live in the
profile, never in the app's folder. The pane says as much under the fields: IGDB is the box art,
RetroAchievements the Play wiring, GitHub the Store's downloads.

The bar's quick controls are their own small popover: the speaker has a slider and mute, Wi-Fi has
the radio, scan list and password prompt, and Bluetooth has the radio and paired/nearby devices.
`Esc` closes the panel, the D-pad moves through it, A selects and B closes. Wi-Fi and Bluetooth
right-click menus offer the radio toggle, quick controls and full settings.

## How it is put together

```
electron/main.js      tray icon, the overlay window, IPC, power actions
electron/preload.js   contextBridge API exposed to the launcher page
electron/apps.js      the website store, built-in NetShell sites and launching, one window per address
electron/programs.js  the Apps store, icon extraction and launching
electron/netshell-programs.js  NetShell's own programs, shipped as permanent Apps tiles
netshell-play, netshell-store, netshell-downloads, netshell-escapes
                      sibling programs, each its own repository, started by the rail on NetShell's Electron
electron/gaming.js   the launchers the Gaming tab lists, and launching them
electron/bar.js       NetShell's own taskbar window and its window list
electron/confirm.js   the one-at-a-time "close this window?" question
electron/fullscreen.js  detection for a fullscreen window in front
electron/brave.js      foreground-process check for Brave-only page navigation
scripts/windows.ps1   long-lived helper: lists, focuses, maximises, minimises and closes windows
scripts/winkey.ps1    keyboard hook: bare Windows key to NetShell, Win+<key> to Windows
electron/leds.js      the saved lightbar colour and player dot pattern, per controller
electron/triggers.js  the saved DualSense adaptive-trigger presets, one per trigger
electron/settings.js  the saved UI font, accent colour and backdrop dimming
electron/profiles.js  the profile registry, first-run migration and the picker rule
electron/profile-saves.js  per-profile saves: RetroArch config lines and save folder links
electron/profiles-preload.js  the startup profile picker's small API
src/profiles          the startup "Who's playing?" profile picker window
electron/status.js     the compact quick-control window above the bar
electron/pointer.js   the controller-driven pointer, clicks, scroll and shortcuts
electron/keyboard.js  the on-screen keyboard window, its controller loop and its typing
electron/keyboard-preload.js  the keyboard page's small typing API
electron/sendinput.js the one SendInput wrapper: pointer movement, keys, Unicode text
vendor/netshell-core/src/keyboard  the on-screen keyboard page, shared with Play and later programs
electron/taskbar.js   hides Windows' bar while NetShell runs
electron/winkey.js    keeps the Windows key for NetShell
electron/gamepad.js   SDL3 controller reading and the ViGEmBus virtual Xbox pad
electron/pad-feed.js  the pad samples NetShell hands to other programs on a loopback socket
electron/pad-guard.js the launched PC games whose windows keep the virtual pad away
electron/retroarch.js the state save/load the panel sends RetroArch as one function key
electron/windows.js   the request/answer client for `scripts/windows.ps1`
electron/foreground.js  which window is in front, and putting one there
electron/cursor.js    NetShell's accent-dot pointer, handed to Windows
electron/cursor-format.js  the .ani and .cur bytes that pointer is built from
electron/api-keys.js  the family's API keys, read from the one store in the profile
src/desktop           the Apps/Web grid, search, clock, add/edit form, settings menu and power menu
src/bar               NetShell's taskbar strip and its window buttons
src/status            the compact audio, Wi-Fi and Bluetooth quick controls
src/fonts             NetShell's Roboto, Exo 2, Rajdhani and Orbitron fonts, Material Symbols and their licences
assets/tray.png       tray icon
vendor                SDL3.dll, libusb-1.0.dll, ViGEmClient.dll, hidapi.dll, GameControllerDB and licences
```

Windows can't enumerate other processes' windows from Node, so `scripts/windows.ps1` stays alive in
the background and answers one request per line, returning JSON. Before opening a site the launcher
asks it for windows, so an already-open site window can be focused instead.

Text uses **Exo 2** by default, with **Roboto**, **Rajdhani** and **Orbitron** available. Missing
characters fall back to Roboto. The fonts and the **Material Symbols** icons are kept in `src/fonts`
with their licences, so the launcher draws its own chrome without a network. Every site gets its icon fetched — `/favicon.ico` first, then whatever the page itself
declares (`<link rel="icon">`, `shortcut icon`, `apple-touch-icon`), then `/apple-touch-icon.png`,
`/favicon.png` and `/favicon.svg`, and only then Google's and DuckDuckGo's icon services — and kept
as a data URL in `favicon-cache.json`, so the tile and the site's window button both draw it
offline afterwards. A site with no icon to be had (one behind a verification page, say) gets its
initial on a grey tile rather than a blank one. Every icon in NetShell — tiles, bar buttons — is
drawn in black and white, whatever colours the artwork has.
Nothing waits for that fetch: the grid opens with whatever is cached and each tile fills itself in
when its icon arrives. Icons older than a week are fetched again in the background, so a site that
changes its icon catches up, and the old one stays up until the new one lands. A globe glyph stands
in only when nothing has been fetched yet.

## Limits

- The display choice covers the launcher, bar and panels. Windows' own taskbar is hidden on its
  primary display only; a second monitor's taskbar is left to Windows.
- The store still reads `entries` from `apps.json`; program entries written by older versions are
  ignored rather than shown.
- API keys are still plaintext in `%APPDATA%\netshell\api.json`. Encrypting that file here would
  break the sibling NetShell programs that read it through the vendored core, so it needs a
  coordinated core change rather than a launcher-only one.
- Releases are unsigned; Windows SmartScreen may ask before the installer runs. There is no
  certificate in the build, so no signature is invented for it.
- The bar claims no work area: maximised windows run underneath it, and nothing resizes when it
  hides or comes back. Windows' taskbar auto-hide is disabled while NetShell runs, then restored on
  quit, including after a crash that left its state marker behind.
- Programs are added through a file picker (`.exe`, `.lnk`, `.bat`, `.cmd`); the name field is
  optional and falls back to the file's own name. A Store/UWP app has to be reached through a
  shortcut; adding one by AppUserModelID is not wired up yet.
- A bar button for a window whose program has no readable path or icon shows the program's initial
  rather than nothing; it does not need to have been added to the Apps tab.
- The launcher shortcut is `Ctrl` + `Alt` + `Space`; if another program already owns it, the tray
  icon still works.
- Only one controller is forwarded at a time, and rumble is not passed back to it.
- RetroArch is wired to XInput, so it gets an Xbox pad: the physical controller's rumble, gyro and
touchpad do not reach it, and an adaptive-trigger effect it sets cannot reach a DualSense. Every
other emulator NetShell wires reads the real controller and keeps all of that.
- The pointer maps the sticks, triggers and shoulders; L1/R1 are the only per-button keyboard
  bindings, and they send `Alt` + `←`/`→` only while Brave is in front. The pointer is off while a
  fullscreen window is in front.
- The on-screen keyboard types into the focused window; an app running as administrator ignores it,
  as it ignores every unelevated program's input. It is controller-only and has no IME or accent
  composition.
- Site icons are cached in `favicon-cache.json` and refreshed once they are a week old; without a
  connection on a first run the globe stands in, and the next launch with a connection fills them in.
- Without the ViGEmBus driver the launcher still runs; it just logs that the controller bridge is
  off and leaves controllers to whatever else handles them.

## NetShell Connect without the shell

The phone server asks only two things of whatever runs it — a folder for its files and a clipboard —
so the shell and a plain terminal both host it. NetShell supplies Electron's; the entry at the top of
this repository supplies its own, reading and writing Windows' clipboard through PowerShell and
`clip.exe`, so nothing needs a window:

```
node netshell-connect.js                  serve the phone app on this network
node netshell-connect.js --data-dir DIR   keep its files somewhere else
```

It serves the same pages and WebSocket, pairs the same way, prints its address and pairing code and
stops with Ctrl+C. By default it keeps its paired phones in `%APPDATA%\NetShell Connect`; point `--data-dir`
at `%APPDATA%\netshell` and the phones already paired through the shell are paired here as well.
Port 8787 is fixed, so only one of them can be serving at a time.

## Repositories

Every NetShell program is its own repository, with its own history, tags and release. None of them
is a submodule and none is copied into another, so a checkout of this launcher needs nothing else
to run, and cloning the others beside it changes nothing here.

| Repository | What it is |
| --- | --- |
| `theskysanctum/NetShell` (this one) | The launcher: tray icon, overlay, bar, windows, controllers, on-screen keyboard |
| `theskysanctum/netshell-core` | The shared, dependency-free CommonJS core: platform table, core map, emulator detection and config writers |
| `theskysanctum/netshell-play` | The emulated library: a fullscreen pad frontend over the platform folders, with a Manage screen for the games and BIOS folders, the platform folders, emulators, BIOS and RetroAchievements wiring |
| `theskysanctum/netshell-store` | Installs emulators and tools from plain URLs (GitHub releases or pinned links) and wires them |
| `theskysanctum/netshell-downloads` | An aria2c queue for links, magnets and torrents, filing finished ROMs into the platform folders |

The core is the only thing programs share, and it travels by being **vendored**:
`netshell-core/tools/sync-to-app.sh <app>` copies it into the program at
`vendor/netshell-core`, writes `CORE_VERSION` (version plus a hash of the copied files) and
gives `--check` to report drift. That copy is committed with the program, so each repository
stands alone and no program ever waits on another at runtime. What that costs, and why a package
feed was rejected instead, is in `netshell-core/VENDORING.md`.

Two consequences worth knowing before adding a program:

- `netshell-*/` is ignored here, so working copies checked out inside this folder never become part
  of the launcher's history.
- A program's pinned core is whatever it vendored and committed — not "the newest" — so a fix
  reaches a program when that program is synced and released, and `--check` in its checks catches a
  copy that was hand-edited or drifted.

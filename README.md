# NetStar Launcher

The Windows version (formerly NetStar Shell) is a launcher for a whole Windows PC, built with Electron and plain web files. It sits in the
notification area, opens over the desktop, and puts your programs, sites, films, shops and games on
one screen. A controller or the keyboard and mouse both drive it.

NetStar Launcher also draws its own bar along the bottom edge, in place of the taskbar, and a phone can work
the computer through the NetStar Remote app.

This repository also holds the Android version of NetStar Launcher. See [ANDROID.md](ANDROID.md) for
the Android home screen app and its build steps.

## Run it

The Windows desktop app lives in the `windows/` folder:

```bash
cd windows
npm install
npm start
```

Each system has its own launcher: double-click `windows/NetStar.bat` on Windows, run
`linux/netstar.sh` on Linux, or double-click `mac/NetStar.command` on macOS. The Windows launcher
starts `windows/netstar.js`, which runs `npm install` first when the dependencies are missing, and
passes on `--windowed` for the small normal window. The `linux/` and `mac/` folders hold their
launchers and a note; those builds are separate and not made yet.

`npm run dev` opens the launcher in a small normal window, which is easier while working on it. It
starts hidden: the tray icon, the Windows key or `Ctrl` + `Alt` + `Space` brings it up.

**Brave Browser is required.** Every web app and every web site opens in a Brave app window, and
NetStar Launcher has no other browser to fall back on. Without Brave those tiles do not open, and a press
says Brave is missing. The Ninite bundle the installer runs is part of the install rather than an
extra, because it carries Brave, and `windows/requires.txt` marks Brave as the one required program.

The controller bridge needs the ViGEmBus 1.22.0 driver. It is a kernel driver, so NetStar Launcher does not
ship or install it. Without it the launcher still runs, and it logs that the bridge is off.

## Where it runs

NetStar Launcher is built for Windows 11 only, and it needs 8 GB of memory or more. This build runs
nowhere else, and it does not run on Windows 10. The parts that are Windows are the shell around
the screens: the bar in place of the taskbar, the tray icon, the power controls and the pad bridge.
The screens themselves are Electron and plain web files.

A **Linux version** is planned. It does not exist yet, so there is nothing to install for it and no
date to promise. Until then, this README and the site describe the Windows build only.

## The launcher

Six tabs sit beside the search box. Each tab has chips under it, and each chip shows one shelf.

| Tab | Chips | What the shelf holds |
| --- | --- | --- |
| **Applications** | Native, Web | Programs you add, and web applications you add. A category strip on the left files them. |
| **Extensions** | none | The programs and tools in your Extensions folder, one tile per folder. |
| **Games** | Stores, Titles, Adult | **Stores**: the launchers and shops NetStar Launcher knows, plus the browser games. **Titles**: the games on this PC — PC games you add, web games, and the whole emulated library, with the platforms down the left and a details column for the game under the pointer. |
| **Hubs** | Video, Music, Social, Cloud, Books, Adult | Sites, with a sorts drop-down. A site's cost shows as a badge on its plate: `$` paid, `?` free with a paid tier above it. |
| **Media** | none | The films in the media folders you choose. A plate plays its film in NetStar Launcher's own player. |
| **Shopping** | one chip per kind of shop | 105 shops in 17 kinds: marketplaces, electronics, computers, fashion, home, beauty, groceries, books, music, outdoors, hobbies, deals, gifts, weird, alternative, spiritual, occult. |

**Search** filters the shelf of the tab you are on. It does not read the other tabs.

**Two views.** The Windows 7 style menu is the default: a first screen of the six kinds, then a
panel with Kind, Category and, where the kind has them, Sort on the left and the entries on the
right. By default the controller chooses: with a pad attached NetStar Launcher draws the console home
screen instead, shelves of square plates with the section name at the top. The console view leaves
Applications and Shopping out, since neither is worth reaching from a sofa, and keeps Extensions at
the end of its row, beside Media: Games, Hubs, Media, Extensions. **Force view** in
Settings, then Advanced, holds the launcher in Desktop or Console instead, whatever is plugged in.

**The rail** beside the grid holds NetStar Launcher's own programs, one tile each, and only while that
program's folder is beside the launcher: **Store**, **Downloads** and **Escapes**. They
start on this launcher's Electron, so they need no install of their own.

**The Files button** (a folder glyph beside the gear) opens NetStar Launcher's file manager. **The power
button** opens Lock, Sleep, Sign out, Restart and Shut down, plus *Exit NetStar Launcher* unless kiosk mode
is on.

**The controller slots** sit in the top left corner of the launcher, in every shelf and at every
size: four places, each with its own charge. SDL reads the charge, so a wireless pad shows a
percentage and a cabled one shows a dash and a green pad glyph. A free place stays faint, and the
four are always drawn, so the strip holds still as pads come and go. Sizes follow the window, up to a
TV: a 1920 screen gets 30px numbers and 40px glyphs. The strip is read when the launcher opens and
then every 15 seconds. In the small menu style, where the header is the bottom bar, the strip rides
at that bar's left end.

**A low controller speaks up.** The main process reads the pads every 30 seconds, and a pad at 15,
10 or 5 percent raises one toast each time it reaches a level: *Controller battery low — DualSense
Wireless Controller: 15% left.* One level, one toast: the same 15 percent does not repeat. Charging,
full, on the cable or gone starts the levels over, so the next run down is called out again.

### Add and edit

The `+` button hides on Media and Shopping, and on the menu view it appears once a kind is open. It
offers the kind of thing the tab holds:

- **Applications**: Add a program… (a file picker), Add a web application…
- **Games**: Add a PC game…, Add a web game…
- **Hubs**: a website, with its section — Video, Music, Social, Cloud or Books — and the Adult kind
  where that is unlocked.

Hover a tile to edit it: name, address or program path, section and adult type, category (programs
and web applications, which are filed by it), platform, icon (Choose icon…, Default icon), box art
(Look up art, Find box art…), and for a PC game the **Hold NetStar Launcher's pad back** switch, which keeps
the virtual pad away while that game runs. A game has no category: the Titles shelf files games by
the platform they run on, so the add forms ask for the file or the address only.

### Adult section and the PIN

The Adult chips stay on Games and Hubs but their tiles are gone until the section is unlocked. The
PIN and the **Show the Adult section** switch live in **Settings → Family Management**: a 4 to 8
digit PIN, stored as a salted hash, with the wrong-try count and the wait kept beside it. Five wrong
tries are free; after that the wait grows. The unlock lasts while the launcher is in use.

Everything adult is held back while it is locked: the tiles, their names, their addresses, their
icons and their searches.

The block stays inside NetStar Launcher. An adult address cannot be filed under another kind: adding one,
or moving one out of Adult, is refused with a line that says why, and every adult tile, name,
address and icon is kept out of the shelves until the PIN is entered. Shipped community lists of
about 77,000 adult names and 6,800 gambling names are what an address is judged against, so a site
the catalog does not carry is still refused.

There is no proxy in front of the browsers. A page opened by hand in Brave is not held back by
NetStar Launcher: what the PIN keeps is the launcher's own shelves. A PC that ran an older build may still
have its proxy setting pointed at the old blocker; the launcher puts its own setting back at the
next start.

Behind the catalog's own hosts sit two community lists, as a just-in-case layer: Steven Black's
porn-only hosts file, about 77,000 names, and his gambling-only file, about 6,800 names. Both are
shipped as snapshots in `windows/electron/data/adult-community.txt` and `windows/electron/data/gambling-community.txt`
rather than downloaded at start. Gambling is held to the adult rule: a betting or casino site is
behind the PIN like the rest. Three general sites the lists catch — `theindex.moe`, `kawaiifu.com`
and `limetorrents.lol` — stay open, listed in `windows/electron/adult-community.js`.

Kiosk mode lives in **Settings → Advanced**. It only hides *Exit NetStar Launcher* from the power menu, and
turning it on asks for the PIN when one is set.

### What it carries

- **Hubs**: 330 sites NetStar Launcher ships, 1,122 from [FMHY](https://fmhy.net/), 177 from
  [The Index](https://theindex.moe/) and 62 from r/Piracy's
  [megathread](https://rentry.co/5sahc) — 1,691 sites, filed under the same shelves and sorts.
  248 of those sites sit behind the Adult chip, in 18 kinds, and the total counts them.
- **Games**: 12 launchers and stores (Steam, Heroic, RecompLauncher, Epic Games, GOG Galaxy,
  Ubisoft Connect, EA app, Amazon Games, itch.io, Flashpoint, Battle.net, Rockstar), 517 browser
  games (467 of them FMHY's, filed by genre), and 595 adult games — 57 shop rows, 28 hand-listed
  sites and 567 that Best Porn Games catalogues.
- **Shopping**: 105 shops.
- **Platforms**: 195 platforms and 61 cores in the shipped core, for the emulated library.

`npm run fmhy`, `npm run index`, `npm run megathread`, `npm run webgames` and `npm run adultgames`
read those pages again and rewrite their file in `windows/electron/`; each takes `--dry-run` to look first.
Each one then writes the new figures into this file and the site: the counts come from the lists, and
`npm run counts` does that step on its own after a list is edited by hand.
The checked-in list is what the launcher starts with. The Hubs list also reads a newer FMHY copy once
a day when one is available, and keeps the checked-in one as the floor.

## The bar

NetStar Launcher hides Explorer's taskbars on every display while it runs: the primary taskbar and
any secondary taskbars. The auto-hide trigger is turned off and every affected display's work area is
widened to the whole display, so the bar and the Start menu panel can use the full display. When the
launcher quits it puts the taskbars, their flags and the original work areas back, exactly as they
were. The state is saved in `taskbar-state.json` before anything is hidden, and a small watchdog
process restores it if the launcher is killed or crashes. A display that is unplugged, or loses its
taskbar, while the launcher runs is left out of the restore. The Windows key opens NetStar Launcher
instead of the Start menu; `Win` + a key such as `Win` + `E` still reaches Windows.

The bar holds, left to right: Back and Forward arrows, the launcher button (a glyph or your own
image), one button per window, then volume, battery, Wi-Fi, Bluetooth, notifications and the clock.

- A left click brings a window up; a second click puts it away.
- A right click asks first: a small dialog names the window and offers to close it or leave it.
  A close is a request, so the program can still offer to save.
- Windows of one program share a button, which shows how many there are. Web windows never share.
- Every button has a picture: the window's own icon, then the program's icon, then the program's
  initial on a grey plate.
- The strip updates in place, so a title change or a late icon does not make it blink.
- The bar claims no work area, so maximised windows run underneath it and nothing resizes when it
  hides or comes back.
- It steps aside while a fullscreen window is in front — a game, a video, `F11` — once the
  foreground has stayed fullscreen across a second check.
- The battery button shows the computer's charge and opens Settings → Power. A machine without a
  battery shows no battery button.
- The notifications button carries an unread badge; the cards stack in the top right, and the
  history panel lists what was missed.

## Quick controls

One small window above the bar, with a pane per thing: **Audio** (device list, volume, mute),
**Wi-Fi** (radio, scan, password), **Bluetooth** (radio, paired and nearby devices) and
**Notifications** (list, clear, detail, reply). `Esc` closes it, the d-pad moves through it, A
selects and B closes.

| Action | How |
| --- | --- |
| Audio | Click the speaker, or `Ctrl` + `Alt` + `Shift` + `V` |
| Wi-Fi | Click the Wi-Fi icon, or `Ctrl` + `Alt` + `Shift` + `W` |
| Bluetooth | Click the Bluetooth icon, or `Ctrl` + `Alt` + `Shift` + `B` |
| Scroll the volume | Scroll over the speaker |
| Mute | Right-click the speaker |
| Wi-Fi or Bluetooth menu | Right-click its icon |

## On-screen keyboard

A grid of keys in a dark panel, with the text typed so far above it. It types into whatever window
has focus and never takes focus itself, so it works system-wide. The launcher is put away when it
opens, so focus falls back to the app in front. Every key goes out through `SendInput`, so a keycap
types what it says whatever the keyboard layout.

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
| L3 | Open or close it from anywhere |

The bottom row carries Ctrl, Alt and Win: switch one on, then a letter or digit, and the combination
goes as a shortcut (Ctrl+C, Alt+Tab, Win+E) rather than being typed. A PIN prompt asks for a
digits-only pad instead, so a controller cannot put a letter into a number field.

## Controllers

Windows shows PlayStation and Switch pads as plain HID devices, while games read XInput, so NetStar Launcher
bridges the two: **SDL3** reads the pad and pushes its state into a **virtual Xbox 360 pad** made
through **ViGEmBus**.

- The SDL3 build is NetStar Launcher's own, compiled with the dynamic **libusb** backend, so it sees wired
  Switch 1 and Switch 2 pads. Joy-Cons are combined into one pad.
- A pad is picked up whenever it appears. One on a cable is preferred over one on Bluetooth. Only one
  pad is forwarded at a time, and rumble is not sent back.
- A different pad takes over from the first, and the virtual pad goes away with the pad it was made
  for.

**The desktop mapping** is NetStar Launcher's own, and it replaces JoyXoff:

- The left stick moves the pointer; the south face button holds the left mouse button and the east
  face the right (X and Circle on a DualSense, A and B on an Xbox pad).
- The right stick scrolls, up and down or side to side, and the wheel spins up as the stick is held.
- The DualShock and DualSense touchpad drags the pointer and clicks like a laptop trackpad.
- L1 and R1 step the launcher's tabs, and send `Alt` + `←`/`→` while Brave is in front.
- L2 and R2 step the chips under the tabs, and the Adult sorts below them.
- The pointer has a radial stick deadzone and a response curve. A fullscreen window in front switches
  it off, and a held button is let go first.

**Settings is mouse and keyboard only.** The controller works it as a pointer and a keyboard: the
left stick moves the cursor, the face buttons click, and L3 opens the on-screen keyboard to type into
the field you clicked. No button of the pad walks the sheet.

**Stepping aside.** NetStar Launcher unplugs the virtual pad and pauses the pointer while a program that
reads the pad itself has a window open: the emulators NetStar Launcher starts itself, PCSX2, DuckStation, melonDS, MAME,
Dolphin, RPCS3, shadPS4, Cemu, Vita3K, xbased, Xenia, Ruffle, Azahar, PPSSPP, Supermodel and Visual
Pinball. A PC game launched from the launcher can ask for the same guard with **Hold NetStar Launcher's pad
back**. The real pad stays open to NetStar Launcher, and the saved lights are written again after the program
paints its own.

**RetroArch is the other way round:** its config gets `input_joypad_driver = "xinput"`, so it plays
from the virtual Xbox pad. Its window therefore keeps the pad plugged in. The launch also passes
`netstar-retroarch.cfg` with no OSD, no menu combo and no pad save-state hotkeys, so a resting thumb
cannot overwrite a save. Saving and loading are the launcher panel's rows, sent as one function key.

**Lights and triggers.** The launcher owns the pad's lights: player 1 is a single centre dot, and the
lightbar colour and dot pattern are written as the DualSense's own output report. Each pad keeps its
own values in `leds.json`, keyed by vendor, product and serial. DualSense triggers get a mode and a
strength each, saved in `triggers.json`: Off, Rigid, Pulse and Full click. Both are set when the pad
connects, and both are edited in Settings → Input.

**Sharing the pad.** `windows/electron/pad-feed.js` serves a sample at 30 Hz on a loopback socket, so a
sibling program joins instead of opening the pad itself. The port and a one-off token sit in
`%APPDATA%\netstar-shell\pad-feed.json` while the launcher runs.

## Settings

The gear button opens the sheet: sections on the left, their controls on the right. Back returns to
the section list, and Back from the list closes the sheet.

| Section | Holds |
| --- | --- |
| **Input** | The connected pad, lightbar colour and player dots, Reset controller lights, the pointer's switch, size, ring motion, text and link cursors, speed, deadzone, curve, scroll and spin-up, the keyboard note, and the DualSense trigger effects. |
| **Theme** | Font (Exo 2, Roboto, Rajdhani, Orbitron), start button glyph or image, 128 theme colours (16 families of 8 tones), backdrop opacity, backdrop picture and blur. |
| **Wi-Fi** | Adapter, radio, scan, disconnect, network list, password prompt. |
| **Bluetooth** | Radio, Find devices, device list. |
| **Audio** | Output and input devices, volume, mute. |
| **Display** | NetStar Launcher display, monitor list, brightness. |
| **Power** | Battery, power plans, power actions. |
| **Profiles** | The profiles on this PC, Add a profile, Ask which profile at start. |
| **Devices** | NetStar Remote: the app's QR and address, the pairing QR, the app build with Check now, the pairing code with New code, paired phones with rename and Remove all phones, Ping the phone. |
| **Family Management** | The Adult section switch (only with a PIN) and the PIN. |
| **API** | Every key the family's programs read from one file (below). |
| **Emulation** | Games folder, emulators folder, drive pools, BIOS folder, RetroAchievements, the emulator each platform opens in. |
| **Advanced** | Sounds, Force view, media folders, kiosk mode, Start with Windows, profile export and import. |
| **About** | Version, PC stats, the build and its update check, the log folder and a diagnostics copy, the shortcut list. |

The theme, the pointer values, the display and the two switches are saved in `settings.json` beside
the other NetStar Launcher stores.

### Profiles and saves

The launcher keeps one **profile** per person. A profile has its own tiles, sites, settings, theme,
controller lights and triggers, parental lock, history, logs and game saves. Games, emulators,
BIOS files, API keys and the phone pairing stay shared by every profile on the PC.

**Settings → Profiles** lists the profiles with their colour and icon. It adds a profile (name,
colour and icon), edits one, switches to another and deletes one that is not active. The
**Ask which profile at start** switch turns the picker on or off. When it is on and two or more
profiles exist, a fullscreen picker asks **Who's playing?** before the launcher starts; the d-pad or
left stick moves, A or Enter chooses, and the launcher restarts into that profile. A click does the
same. Switching from Settings also restarts the launcher, and deleting asks first and removes that
profile's folder with its saves.

A new profile starts empty and gets the shared game library at once. The folder the launcher used
before profiles (`%APPDATA%\netstar-shell`) stays the base: `profiles.json` holds the registry,
`profiles/<id>/` is each profile's folder, and the shared files stay beside them. On the first
run the old store files move into the first profile, **Main**, so nothing is lost.

Game saves follow the profile too. RetroArch gets two extra lines in its kiosk append config
(`savefile_directory` and `savestate_directory`) that point at `saves/retroarch` and
`saves/retroarch/states` in the active profile; old saves from RetroArch's own folders move into
Main's copy the first time Main starts a game. PCSX2, DuckStation, Dolphin and PPSSPP keep their
saves under Documents in fixed folders; the launcher replaces those folders with directory links to
this profile's `saves/` copy at every start (junctions on Windows, so no administrator rights are
needed). Existing save files are moved into the profile the first time a folder is linked, and
switching profile switches the links with no copy step, so memory cards and save states change
with the person. Saves written beside the ROM, as melonDS does, stay shared with the game file.
Starting the launcher with `--profile=<id>` goes straight to a profile and skips the picker.

### API keys

**Settings → API** is the only place a key is typed, and every program reads the same file:
`%APPDATA%\netstar-shell\api.json`, owned by the core. It holds IGDB (box art), Real-Debrid, GitHub (the
Store's release downloads), TMDB, TheTVDB, AniList, StashDB and ThePornDB. RetroAchievements has its
own fields in **Emulation**, because that is where it is wired. Only those fields are read or
written, so a hand-edited file cannot smuggle anything else in. The keys are plain text in the
profile; nothing in a repository or a release carries one.

## NetStar Remote

The phone app opens on **Navigation**, a remote for the media keys, the pause menu, the Start menu
and the arrows. The launcher's shelves are one button at its top, and the trackpad and the keyboard
are two buttons on its pad. Each opens its own screen, and the arrow in the header comes back to
Navigation.

- **Joining.** A phone on the same Wi-Fi joins by itself: the app scans for NetStar Launcher on the
  network, opens the remote, and the computer adds the phone to its device list. There is no code
  to type and no connect screen. The computer still keeps the six-digit code for older app builds,
  and paired phones live in `netstar-remote.json`.
- **Finding the computer.** The phone sends a UDP probe on port 8786 — `NETSTAR-REMOTE/1` — and
  the shell answers with its name and port. No secret is in the answer. The app opens the first
  computer that answers, prefers the one it used last, and scans again if it cannot be reached.
- **What the phone shows.** Navigation is the screen the app opens on. **Shelves**, at its top,
  walks the launcher's own steps: the top levels in its tab order — Applications, Extensions, Games, Hubs, Media, Shopping —
  then the sorts of the one picked (Native and Web under Applications, Stores and Titles under Games),
  then the tiles, each with the count of everything under the level (every sort, not one). The tiles
  screen draws a row of groups that holds the top of the screen while the tiles scroll, and names the
  group in view beside the title: Titles draws its platforms, This PC and Web Games first and the
  emulated ones after, Applications draws the categories its programs and web apps are filed under,
  Hubs draws the sections of the kind in view, and Shopping draws the kinds of shop. The search field
  narrows the sort across every group, one list by name. A tap starts a tile.
  **Mouse** is the trackpad, with its left click, right click and scroll. **Keyboard** is the text field, the held keys, the key grid, and
  the clipboard at its foot: **Paste from computer** puts the computer's clipboard in the field, and
  **Copy to computer** writes the field back as   the computer's clipboard. The arrow between those two
  buttons asks for the phone's keyboard again once it has been put away. Navigation sends the keyboard's
  own media keys — play/pause, stop, previous and next — so the player in front answers them, and
  shows what is playing at the bottom of Navigation, under the key row — the picture the player
  offers, album art or the frame of a film, with the title, the artist and the app under it. Below the pad sit five keys in a U shape, the
  outer pair highest and the middle lowest: the red round Mouse key at the left end opens the
  trackpad, then the green round pause key opens the launcher's pause card, the launcher button in
  the middle shows or hides the launcher, the yellow round Windows key sends Ctrl+Esc to open the
  Windows Start menu, because a bare Windows key belongs to NetStar Launcher's own launcher, and the blue
  round Keyboard key at the right end opens the keyboard. Under them sit two round keys: the
  left one wears a back arrow and sends Esc, which goes back in the desktop view, and the right
  one wears a bookshelf and opens the shelves.
  The cross pad walks with the arrows and **OK**, which sends Enter.
  The **Mouse** and **Keyboard** keys at the two ends of the foot row open those screens, and the
  arrow in the header comes back to Navigation. **Android apps**, beside Shelves, lists every app on the phone with an
  icon, from the NetStar Remote Android app — a browser says that the list lives there — and a tap
  opens the app.   **Settings**, the gear at the top right corner,
  shows the computer, its address, the phone's name and the state of the link. **Search for
  computers** scans the Wi-Fi again and lists every computer that answers, so a tap picks another.
  A film started from the phone's Media shelf plays in NetStar Launcher's own player, and Navigation shows its
  title and a picture of the frame, taken again while the film plays. Windows' media session does not
  offer a film from that player by itself, so NetStar Launcher reports the film to the phone and draws the
  picture itself.
- **What it launches.** Programs, games, films, emulated titles and sites. It refuses Applications
  and Shopping while the computer is in the console view, and says so.
- **The theme.** The phone wears the computer's own theme, read from `/theme.json`.
- **Getting the app.** The shell serves the APK at `http://<address>:8787/netstar-remote.apk` and
  refreshes its copy from the newest `netstar-remote` release; the Devices pane shows the build it
  holds. The page works in any browser on the same network, so the app is a convenience, not a
  requirement.

The server runs on port 8787. It serves the page, the app's files, the theme, the WebSocket and a
`/notify` endpoint the Android listener posts to.

### NetStar Remote without the shell

The phone server needs only a folder for its files, so a plain terminal can host it:

```bash
node netstar-remote.js                  # serve the phone app on this network
node netstar-remote.js --data-dir DIR   # keep its files somewhere else
```

It prints its address and pairing code and stops with Ctrl+C. By default it keeps paired phones in
`%APPDATA%\NetStar Remote`. Point `--data-dir` at `%APPDATA%\netstar-shell` to share the shell's
pairings.

## Extensions

An extension is a folder under `%APPDATA%\NetStar Shell\Extensions\<id>\`, written by you, kept out of
this repository. The folder holds an `extension.json`:

```json
{
  "name": "Hello",
  "description": "Answers a name with a greeting",
  "version": "1.0.0",
  "kind": "python",
  "entry": "main.py",
  "glyph": "extension"
}
```

The folder name is the id: lower case letters, digits, a dash or underscore. Each folder draws one
tile on the **Extensions** tab, in the row of tabs beside Applications, in both the desktop and the
menu view. A click on the tile starts it.

**kind `python`** runs `entry` with the Python on this PC, as a process of its own. The launcher
reads nothing back from it: its tile is the way to start it.

```python
print('Hello from an extension.')
```

**kind `app`** is an Electron app folder of your own, with its own `package.json`. Its tile starts
it on this launcher's Electron, the same way the rail starts NetStar Launcher's own programs.

A NetStar Launcher program folder is an extension too: `netstar-store` and the like carry their own
`extension.json`, so their tile comes from the folder they are checked out in rather than from a list
in this repository. A folder in the Extensions folder wins over a checkout of the same name.

No extension code is loaded in the launcher. A folder without a readable `extension.json`, or
without the file its kind needs, is skipped, so a half-made extension leaves no broken tile behind.
`windows/examples/hello-extension` is a copy of the smallest one: copy it into the Extensions folder to see
it on the Extensions tab.

## How it is put together

```
windows/electron/main.js        tray icon, windows, IPC, power actions, the release seams
windows/electron/preload.js     the API the launcher page sees
windows/electron/apps.js        the site store, built-in sites and launching, one window per address
windows/electron/programs.js    the Apps store, icon extraction and launching
windows/electron/extensions.js  the extension folders, and starting what they hold
windows/electron/netstar-programs.js  the Store, Downloads and Escapes tiles
windows/electron/gaming.js      the launchers and browser games, and launching them
windows/electron/games.js       PC and web games added by hand, box art, the pad guard
windows/electron/emulation.js   the emulated library the Titles shelf shows
windows/electron/media.js       the films the Media shelf shows
windows/electron/player.js      NetStar Launcher's own film player
windows/electron/files.js       NetStar Launcher's file manager
windows/electron/bar.js         the bar window and its window list
windows/electron/taskbar.js     hides Explorer's taskbars on every display, the watchdog and the restore
windows/electron/site-icons.js  the site logo folder, served to the page through netstar-icon://
windows/electron/status.js      the quick controls above the bar
windows/electron/toast.js       notification cards and the history
windows/electron/confirm.js     the one-at-a-time "close this window?" question
windows/electron/fullscreen.js  the fullscreen test the bar and pointer share
windows/electron/brave.js       the Brave-only page navigation
windows/electron/keyboard.js    the on-screen keyboard window, its loop and its typing
windows/electron/sendinput.js   the one SendInput wrapper
windows/electron/pointer.js     the controller-driven pointer, clicks, scroll and shortcuts
windows/electron/gamepad.js     SDL3 reading and the ViGEmBus virtual pad
windows/electron/pad-feed.js    pad samples for sibling programs, on a loopback socket
windows/electron/pad-guard.js   the launched games whose windows keep the pad away
windows/electron/retroarch.js   the RetroArch save and load keys
windows/electron/leds.js        the saved lightbar colour and dots, per pad
windows/electron/triggers.js    the saved DualSense trigger presets, per trigger
windows/electron/cursor.js      the accent-dot pointer NetStar Launcher hands to Windows
windows/electron/settings.js    the saved theme, pointer and switch values
windows/electron/parental.js    the PIN, the wrong-try count and the wait
windows/electron/profiles.js    the profile registry, first-run migration and the picker rule
windows/electron/profile-saves.js  per-profile saves: RetroArch config lines and save folder links
windows/electron/profiles-preload.js  the startup profile picker's small API
windows/electron/api-keys.js    the family's API keys, from the one store
windows/electron/netstar-remote.js  the phone server, pairing, discovery and the APK cache
windows/electron/phone-library.js     the shelves the phone draws
windows/scripts/windows.ps1     the helper that lists, focuses, maximises and closes windows
windows/scripts/winkey.ps1      the keyboard hook: bare Windows key to NetStar Launcher
windows/src/desktop             the launcher page and its settings sheet
windows/src/bar                 the bar strip and its window buttons
windows/src/status              the quick controls
windows/src/player              the film player
windows/src/profiles            the startup "Who's playing?" profile picker window
windows/src/netstar-remote    the page the phone shows
windows/src/fonts               the fonts, Material Symbols and their licences
windows/vendor                  SDL3, libusb, ViGEmClient, hidapi, GameControllerDB and licences
```

Windows cannot list another process's windows from Node, so `windows/scripts/windows.ps1` stays alive in the
background and answers one JSON request per line.

Text uses **Exo 2** by default, with **Roboto**, **Rajdhani** and **Orbitron** available. Every site's
icon is fetched once and kept as a data URL in `favicon-cache.json`, or comes from the full-size logo
files in the profile's `site-icons` folder. The launcher page loads a logo through the local
`netstar-icon://` route, so the site list carries short URLs instead of megabytes of base64, and the
logo files are read only when a tile asks for one; an icon older than a week is fetched again in the
background.

## Limits

- The bar claims no work area: maximised windows run underneath it.
- The API keys are plain text in `%APPDATA%\netstar-shell\api.json`.
- Releases are unsigned, so SmartScreen may ask before the installer runs.
- Programs are added through a file picker (`.exe`, `.lnk`, `.bat`, `.cmd`). A Store app has to be
  reached through a shortcut.
- Only one controller is forwarded at a time, and rumble does not come back.
- RetroArch gets an Xbox pad: the real pad's rumble, gyro and touchpad do not reach it.
- The on-screen keyboard types into the focused window; an app running as administrator ignores it.
  It has no IME.
- Without ViGEmBus the launcher runs and logs that the bridge is off.

## Releases and branches

`stable` is the branch that publishes, and it takes a pull request with the `installer` check green.
Every commit on `stable` builds the installer and puts it on the releases page as `build-<run>`, so
the download there is always the current launcher. `nightly` and `staging` build it too, to prove it
still compiles, and publish nothing. Only the newest three builds are kept, and a merged pull request
deletes its branch.

The phone app follows the same shape, smaller: `stable` is its only branch, the `apk` check guards
it, and a commit there publishes `build-<run>` with `netstar-remote.apk` attached.

The Android launcher builds on every push and pull request. A tag that starts with `android-`
(for example `android-1.1.0-rc30`) publishes the APKs as a GitHub prerelease. The launcher site has a
download page at <https://theskysanctum.com/netstar-launcher/download/> with direct Windows and
Android buttons and snapshots from the app's HTML pages. The current Android release candidate is
`android-1.1.0-rc30`; rc19 and later builds are signed with release keys kept outside the repository
(see [ANDROID.md](ANDROID.md)). An old debug-signed build such as rc12 must be uninstalled once
before installing rc20 or later; after that, newer builds install over older ones and keep the saved
home apps. On Android, NetStar Settings and missing NetStar menu items open Obtainium with the
right app import link; Obtainium checks for updates, downloads the APK and installs it. The Android app can also send phone notifications to NetStar
Launcher on Windows; Settings → Send to Windows connects to the computer over the same local
network pairing NetStar Remote uses; if the Wi-Fi search finds no computer, the computer's address
can be typed in the same settings. While paired, the phone keeps a live link to the computer so
Settings → Devices on Windows shows it as connected, and replies typed there arrive on the phone
as notifications.

## Repositories

| Repository | What it is |
| --- | --- |
| `theskysanctum/netstar-launcher` (this one) | The launcher: tray icon, launcher page, bar, controllers, keyboard, phone server |
| `theskysanctum/netstar-core` | The shared, dependency-free core: platforms, cores, emulator detection and config writers |
| `theskysanctum/netstar-remote` | The Android app that hosts the phone page |
| `theskysanctum/netstar-store` | Installs emulators and tools from plain URLs and wires them |
| `theskysanctum/netstar-downloads` | An aria2c queue for links, magnets and torrents |
| `theskysanctum/netstar-escapes` | Animated desktop wallpapers |

The core travels by being **vendored**: `netstar-core/tools/sync-to-app.sh <app>` copies it into the
program at `windows/vendor/netstar-core`, writes `CORE_VERSION` and gives `--check` to report drift. Each
repository stands alone, so no program waits on another at runtime.

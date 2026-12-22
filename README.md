# NetStar Launcher

NetStar Launcher is a launcher for a whole PC, built with Wails v3 and plain web files. It sits in
the notification area, opens over the desktop, and puts your programs, sites, shops and games on one
screen. A controller or the keyboard and mouse both drive it.

The Go shell under `cmd/netstar-launcher` runs on Windows, Linux and macOS and embeds the shared page
from `src/`. A phone can work the computer through the NetStar Remote app. The old Electron build was
removed after the Wails port; features that are not ported yet are listed below.

This repository also holds the Android version of NetStar Launcher. See [ANDROID.md](ANDROID.md) for
the Android home screen app and its build steps.

## Build and run

Go 1.26 or newer is needed. Build and run the launcher with:

```bash
export GOFLAGS=-mod=mod
go build -tags production -o bin/netstar-launcher.exe ./cmd/netstar-launcher
./bin/netstar-launcher.exe
```

The shell shows the launcher page in one Wails v3 window. In Desktop view the window is the Windows 7
Start menu panel: a frameless panel at the bottom left of the work area, with a margin of desktop
around it. The console view, the Settings sheet and the PIN prompt fill the display. The window has
a tray icon, the `Ctrl` + `Alt` + `Space` hotkey, single-instance handling, and a close button that
hides it. `--windowed` opens a normal window instead for development and the runtime checks;
`--quit` asks a running launcher to stop.

`GOFLAGS=-mod=mod` is needed because the repository's `vendor/` folder holds the controller DLLs and
shared web files, not Go modules. See the Linux and macOS sections below for packaged builds, and
`.github/workflows/installer.yml` for the release build of every package.

### Windows build, installer and updates

`.github/workflows/windows.yml` runs on `windows-latest` for pushes and pull requests. It stamps the
build number with `node scripts/build-info.js`, runs `gofmt`, `go vet ./...` and all Go tests, builds
`bin/netstar-launcher.exe` with `-tags production`, compiles the Inno Setup installer with
`installer/netstar-launcher-wails.iss` to `dist/NetStar-Launcher-Wails-Setup-0.1.0.exe`, optionally
signs the launcher and installer, and runs `scripts/verify-windows-runtime.ps1`. The script starts the
launcher with `--windowed`, waits for `netstar page: page shown`, checks that no bridge call or page
error was logged, stops it with `--quit` and checks that `pad-feed.json` is gone. The installer,
launcher and logs are uploaded as workflow artifacts. The installer lays down `netstar-launcher.exe`
and the `vendor/` controller DLLs and uses the same AppId as the older installer, so an upgrade
replaces that install. The same Windows build is the `installer` job in
`.github/workflows/installer.yml`, which builds all three platforms on pushes to `stable`, `nightly`
and `staging` and publishes the packages on `stable`.

`build-info.json` is embedded by `embed.go` and shown in Settings → About with the commit prefix. CI
stamps `build-<run>`, the commit and the run number before compiling; a local checkout keeps the
development stamp (`dev`, number 0) and About says "Development checkout". A stamp can be made by
hand before a local build with `GITHUB_RUN_NUMBER=123 GITHUB_SHA=<sha> node scripts/build-info.js`;
restore the checked-in development stamp afterwards.

Settings → About → Check for updates reads the newest `build-<n>` release from the GitHub API
(`internal/core/update`). On Windows the check picks only `NetStar-Launcher-Wails-Setup-*.exe`, so a
release with no Wails setup asset offers the download page instead of installing another package.
Install downloads the
setup into the temp `netstar-update` folder with a 300 MiB limit, checks the byte count, the `MZ`
header and GitHub's SHA-256 digest when the asset has one, then starts a hidden PowerShell helper
through `wscript.exe`. The launcher quits only after the helper logs `helper started`. The helper
waits for the launcher to exit, runs the setup with `/SILENT /SUPPRESSMSGBOXES /CLOSEAPPLICATIONS
/NORESTART` and elevation, checks that the new `netstar-launcher.exe` stays up, and starts the old
copy again if the setup fails or was refused. Its log is `%TEMP%\netstar-update\update.log`. Linux
and macOS do not install updates in place: the check names the newer build and the page offers its
download page button, which opens the link in the default browser through `OpenExternal` (`http` and
`https` only).

Signing and notarization are secret-driven and optional; without the secrets the workflows say so
and upload unsigned artifacts:

| Platform | Workflow secret or variable | Effect |
| --- | --- | --- |
| Windows | `WINDOWS_CERTIFICATE_BASE64`, `WINDOWS_CERTIFICATE_PASSWORD`, optional variable `WINDOWS_TIMESTAMP_URL` | `scripts/sign-windows.ps1` signs the launcher and installer with SHA-256 and checks the signature |
| Linux | `LINUX_GPG_PRIVATE_KEY` | `scripts/sign-linux-packages.sh` always writes `SHA256SUMS`; with the key it adds and verifies `.asc` signatures for both packages and the checksum file |
| macOS | `MACOS_CERTIFICATE_BASE64`, `MACOS_CERTIFICATE_PASSWORD`, `MACOS_KEYCHAIN_PASSWORD`, `MACOS_APP_SIGN_IDENTITY`, `MACOS_NOTARY_APPLE_ID`, `MACOS_NOTARY_TEAM_ID`, `MACOS_NOTARY_PASSWORD` | `scripts/sign-macos.sh` signs the app with hardened runtime, notarizes the app archive and DMG, staples and validates both, and replaces the artifact zip and DMG |

If `MACOS_CERTIFICATE_BASE64` is set, all the other macOS values are required and the step fails when
one is missing. Real-hardware checks that hosted runners cannot do are listed in
[docs/real-device-checks.md](docs/real-device-checks.md).

### Linux build and packages

The Linux build uses GTK4 and WebKitGTK 6.0. It is made for Ubuntu 24.04 or newer, Debian 13 or newer,
and Fedora 40 or newer. Install the build tools and the Wails v3 CLI:

```bash
# Ubuntu 24.04
sudo apt-get install -y build-essential pkg-config libgtk-4-dev libwebkitgtk-6.0-dev
# Fedora
sudo dnf install -y gcc pkgconf-pkg-config gtk4-devel webkitgtk6.0-devel

go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0
export PATH="$(go env GOPATH)/bin:$PATH"
export GOFLAGS=-mod=mod
WAILS_EXP_USE_WAKE=1 wails3 build --targets linux/amd64 --formats deb,rpm
```

This writes `bin/netstar-launcher_0.1.0_amd64.deb` and `bin/netstar-launcher-0.1.0.amd64.rpm`.
Install one with:

```bash
sudo apt-get install -y ./bin/netstar-launcher_0.1.0_amd64.deb
# or
sudo dnf install -y ./bin/netstar-launcher-0.1.0.amd64.rpm
```

Both packages install `/usr/local/bin/netstar-launcher`, the desktop entry
`/usr/share/applications/netstar-launcher.desktop` and the 128 px icon. The `.deb` package depends on
`libgtk-4-1` and `libwebkitgtk-6.0-4`; the `.rpm` package depends on `gtk4` and `webkitgtk6.0`.

`.github/workflows/linux.yml` runs on pushes and pull requests. On Ubuntu 24.04 and Fedora 45 it runs
`gofmt`, `go vet ./...`, all Go tests, builds both packages, checks their files and dependencies,
installs the package, and starts the installed launcher under Xvfb. `scripts/verify-linux-runtime.sh`
checks that the page loads (`netstar page: page shown`), that no page bridge call fails and that no page
error is logged, saves a screenshot, and checks that `--quit` stops the launcher. `scripts/sign-linux-packages.sh`
writes `SHA256SUMS` and adds GPG signatures when `LINUX_GPG_PRIVATE_KEY` is set. The packages, logs,
checksums and screenshot are uploaded as workflow artifacts. On `stable`,
`.github/workflows/installer.yml` also builds both packages and publishes them with the Windows setup
and macOS app in the `build-<run>` release.

In the headless CI test only, `WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1` turns off WebKit's sandbox
because the runner and container cannot start it. A normal desktop install keeps the sandbox on.

A legacy GTK3 build for older systems (Ubuntu 22.04, Debian 12, RHEL 9) is not built. That stays an
open decision. The Linux workflow builds `linux/amd64` only; the `linux/arm64` target in `wails.yaml`
is not built or tested yet.

### macOS build and app bundle

The macOS build targets macOS 12 or newer and makes one universal app for Apple Silicon and Intel.
WebKit comes with macOS, so the only build needs are Go 1.26 or newer, the Xcode Command Line Tools
and the Wails v3 CLI. Build and package it with:

```bash
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0
export PATH="$(go env GOPATH)/bin:$PATH"
export GOFLAGS=-mod=mod
WAILS_EXP_USE_WAKE=1 wails3 build --targets darwin/universal --formats dmg
```

This writes `bin/netstar-launcher.dmg`, which holds the universal `netstar-launcher.app` bundle. Open
the DMG and drag NetStar Launcher to Applications, or unzip the `netstar-launcher.app.zip` archive
from CI. Wails also leaves the assembled bundle at
`.wails/build/default/darwin-universal/artifacts/netstar-launcher.app`. The app keeps its profile in
`~/Library/Application Support/netstar-shell`. Programs, stores and emulators are found in
`/Applications`, `~/Applications` and Homebrew's bin folders; `.app` bundles can be picked in the
programs and games dialogs and start through `open -na`.

The workflow signs and notarizes the app and DMG when the macOS signing secrets are set (see the
Windows section table); without them the artifacts are unsigned. On an unsigned build, Gatekeeper
blocks the first launch of the app on another Mac until you allow it in System Settings, Privacy &
Security, Open Anyway. A normal desktop install keeps macOS's protections on.

`.github/workflows/macos.yml` runs on pushes and pull requests. On `macos-15` (Apple Silicon) it runs
`gofmt`, `go vet ./...`, all Go tests, builds the universal DMG, mounts it and copies out the `.app`,
checks the Info.plist (identifier `com.netstar.launcher`, executable `netstar-launcher`, minimum
macOS 12.0), checks both architectures with `lipo`, signs and notarizes the app and DMG when the
secrets are set, and runs `scripts/verify-macos-runtime.sh`. That
script starts the app bundle's executable with `--windowed`, waits for the page log
(`netstar page: page shown`), checks for no bridge or page errors, tries a screenshot and checks
that `--quit` stops the launcher. The Intel job on `macos-15-intel` downloads the artifact, checks
the zip and mounts the DMG, copies the app out, checks both architectures again and runs the same
launch check on x86_64. The DMG, app zip, logs and any screenshot are uploaded as workflow
artifacts. On `stable`, `.github/workflows/installer.yml` builds and publishes the same DMG and app
zip in the `build-<run>` release. This is verified on GitHub-hosted macOS runners only, not on a real
Mac yet.

The Go core (`internal/core`) owns the shared settings, API keys, launcher place, recents, parental
PIN, gaming folders, sites and web apps, programs, extensions, games and web games, emulation library,
the Media Center library and film player, the file manager, and the NetStar Remote phone server.
The pad layer lives in `internal/pad` (bridge, lights, triggers,
pointer mapping, pad guard, ownership state machine and loopback feed); OS window probes and input
injectors live in `internal/platform`. The page calls these through `src/wails-bridge.js`. Stores keep
their existing file names and locations in `%APPDATA%\netstar-shell`, `~/.config/netstar-shell` and
`~/Library/Application Support/netstar-shell`.

The Wails build also restores the pre-migration settings and profile tools (Start button image,
background picture, profile export/import, diagnostics, log folder and the tray Settings item),
game cover lookup (ArcadeItalia, DLsite and IGDB, with the manual cover picker), Windows icon
extraction for programs, PC games and gaming launchers, the live FMHY refresh into
`fmhy-sites.json`, favicon fetching and the published site-logo bundle (`site-icons.zip`, a
`site-icons` release asset), now-playing from other apps' Windows media sessions, low-battery
toasts and phone notification cards. It also restores the notifications history panel and the
quick controls panels (Audio, Wi-Fi, Bluetooth, Notifications), the Guide-button pause card with
now-playing media keys and volume keys, the on-screen keyboard overlay, and Windows taskbar
hiding: while the Wails shell runs in its normal mode on Windows, Explorer's taskbars are hidden,
the work area of every display with a hidden taskbar spans the whole display, the Start-menu panel
sits on the bottom edge of the display, and the taskbars and work areas are restored on quit or
crash.

Not ported yet: the old Electron bar's window list, its window-manager helper and AppBar
registration, and `app` extensions and NetStar Launcher's own Store/Downloads/Escapes program
tiles (they depend on the old Electron `app` APIs, so the Wails shell refuses to start them with a
clear error). The guide pause card's Exit game, Save state and Load state rows use Windows window
helpers; other systems report them as unavailable.

### System controls

Settings system controls are ported in `internal/system` and wired through the Go Shell service and
`src/wails-bridge.js`: autostart, Wi-Fi, Bluetooth, audio, displays, brightness, power plans,
battery, power actions and the About statistics. `platform.Capabilities` adds one flag per feature
plus a plain reason for each false flag. The page reads the report at start-up and hides the tab,
pane or field that needs a missing feature. The file manager and the Media Center library, player
and folder settings are enabled on every platform.

- **Windows:** all features are enabled and use the OS directly. Autostart writes the per-user
  `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` entry. Audio uses Core Audio COM
  (`IMMDeviceEnumerator`, `IAudioEndpointVolume`, `IPolicyConfig`). Wi-Fi uses the WLAN API for the
  radio state and scan trigger, with netsh for profiles, network lists and connect/forget. Bluetooth
  uses the classic `bthprops.cpl` device API and the Media Radio Manager COM object. Displays use
  `EnumDisplayDevicesW`, `EnumDisplaySettingsW` and `ChangeDisplaySettingsExW`. Brightness uses the
  WMI `WmiMonitorBrightness` classes (the pane says when the panel exposes no control). Battery and
  power plans use `GetSystemPowerStatus` and `powercfg`; power actions use Windows' own commands.
  The About pane reads system memory with `GlobalMemoryStatusEx` and the graphics card with one
  cached PowerShell query.
- **Linux:** each feature needs the desktop tool that provides it. Autostart writes an XDG desktop
  entry in `~/.config/autostart`. Audio needs `pactl` (PipeWire-Pulse or PulseAudio), Wi-Fi needs a
  running NetworkManager (`nmcli`), Bluetooth needs BlueZ (`bluetoothctl`) with a controller, power
  plans need `powerprofilesctl`, display modes and the primary display need an X11 session with
  `xrandr`, brightness needs `brightnessctl` or a readable `/sys/class/backlight` device, and power
  actions need systemd (`systemctl`, `loginctl`). Battery comes from `/sys/class/power_supply` and
  About statistics from `/proc` and `/sys/class/drm`. Missing tools or hardware hide the matching
  tab or field with a reason. The launcher display selector uses the Wails screen list, so it also
  works on Wayland; monitor mode changes are hidden there.
- **macOS:** autostart writes a LaunchAgent in `~/Library/LaunchAgents`. Audio uses osascript volume
  settings with one system output and one system input (individual device switching is not
  available). Wi-Fi uses `networksetup` and hides the scan list and Disconnect, which macOS does not
  provide to apps. Display modes use CoreGraphics `CGDisplayCopyAllDisplayModes` and
  `CGDisplaySetDisplayMode`; changing the primary display and brightness are hidden because macOS
  does not provide them without extra tools. Battery comes from `pmset`, power actions use System
  Events, and About statistics use `sysctl` and `vm_stat`. Bluetooth and power plans are hidden with
  reasons in this build.

The launcher display selector works in the Wails shell: the saved `displayId` moves the window to
that screen and emits `shell:display-changed`. NetStar Remote listens on port 8787; if another
launcher already holds that port, the shell logs it and the Devices pane shows the error. The catalog
JSON under `internal/core/*/data` is the checked-in source of truth for the shipped catalogs.

**Brave Browser is required.** Every web app and every web site opens in a Brave app window, and
NetStar Launcher has no other browser to fall back on. Without Brave those tiles do not open, and a
press says Brave is missing. Install Brave Browser separately; the Wails installer does not bundle it.

The controller bridge needs the ViGEmBus 1.22.0 driver. It is a kernel driver, so NetStar Launcher does not
ship or install it. Without it the launcher still runs, and it logs that the bridge is off.

### Controllers, pointer and input

The pad layer is split between `internal/pad` and `internal/platform`:

- **Windows:** SDL3, hidapi and ViGEmClient load from `vendor/` (the repository, beside the binary, or
  `NETSTAR_VENDOR`). The SDL3 to ViGEm virtual Xbox 360 pad bridge, per-controller lights and trigger
  presets, pointer mapping, game guard and loopback feed work as described below. ViGEmBus is
  still needed for the virtual pad; without it the shell logs that the bridge is off and the rest
  keeps working.
- **Linux (X11):** the pointer mapping, phone mouse/keyboard gestures and typing use XTest from
  `libX11.so.6` and `libXtst.so.6`. Typing sends ASCII keys and reports an error for other characters.
  Foreground and fullscreen checks read `_NET_ACTIVE_WINDOW`, `_NET_WM_PID` and
  `_NET_WM_STATE_FULLSCREEN` through Xlib. SDL3 is only used when the system has `libSDL3.so.0`;
  there is no Linux virtual pad yet, so games read the real controller directly and RetroArch is
  pointed at the real controller's own index.
- **Linux (Wayland):** this is the limited session. Pointer injection, phone input gestures and the
  foreground window watch are off, and `Capabilities` reports the reason; the session type is read
  from `XDG_SESSION_TYPE` and `WAYLAND_DISPLAY`. The owner watch still reads `/proc`, so open emulators
  and guarded games still keep the pad and pointer out of the way by process name. Wayland has no
  virtual pad either.
- **macOS:** mouse, scrolling, keys and Unicode typing go through CoreGraphics event taps
  (`CGEventPost`). The Accessibility permission is requested on the first injected input, never at
  start-up, and a refusal is reported as a warning. Foreground, fullscreen and owner checks use
  `CGWindowListCopyWindowInfo` and `ps`. SDL3 is used from Homebrew when installed; macOS has no
  virtual pad, because that would need a DriverKit extension and entitlement, so `virtual-pad` is
  false with a reason and games use the real controller directly.

On every OS the owner state machine runs at 700 ms: emulators and guarded PC games keep the pointer
mapping quiet, a game that reads the controller itself also unplugs the virtual pad, RetroArch keeps
it, and a failed window probe holds the previous answer instead of flickering the pad back. The game
guard is stored in `pad-guard.json`; shortcut resolution for `.lnk` targets is Windows-only. The loopback
feed publishes the same sample on ports 45123-45130 and writes `pad-feed.json` in the profile folder.
Phone `pad.set` feeds the Windows virtual pad and returns a clear error elsewhere; `launcher.toggle`
works everywhere.

The on-screen keyboard overlay and the guide pause card are wired into the Wails shell. A PIN field
or Settings asks for the on-screen keyboard. The Guide button is never sent to the virtual pad; it
opens the pause card and still emits `shell:guide`. Hardware keyboards and phone typing still work. A
controller that drops past 15, 10 or 5 percent raises a low-battery toast; the controller header also
reads charge through `ControllerBattery`.

## Where it runs

The Wails shell builds for Windows, Linux and macOS from one Go code base. Windows is built for
Windows 11 with 8 GB of memory or more. Linux packages target Ubuntu 24.04+ and Fedora 40+ with GTK4
and WebKitGTK 6.0. macOS 12+ gets one universal app for Apple Silicon and Intel. The launcher site's
download page links the Windows setup, Linux `.deb`/`.rpm`, macOS DMG/app zip and Android APK from the
newest `build-<n>` release. On Windows the Wails shell hides Explorer's main taskbar while it runs
and restores it on exit or crash, with the Start-menu panel on the bottom edge of the display. The
old full bar's window list is not ported; the quick controls panels, notifications history panel,
guide pause card and on-screen keyboard are restored in the Wails shell.

## The launcher

Tabs sit beside the search box. The Wails build shows six: Applications, Extensions, Games, Hubs,
Media and Shopping. Each tab has chips under it, and each chip shows one shelf.

| Tab | Chips | What the shelf holds |
| --- | --- | --- |
| **Applications** | Native, Web | Programs you add, and web applications you add. A category strip on the left files them. |
| **Extensions** | none | The programs and tools in your Extensions folder, one tile per folder. |
| **Games** | Stores, Titles, Adult | **Stores**: the launchers and shops NetStar Launcher knows, plus the browser games. **Titles**: the games on this PC — PC games you add, web games, and the whole emulated library, with the platforms down the left and a details column for the game under the pointer. |
| **Hubs** | Video, Music, Social, Cloud, Books, Adult | Sites, with a sorts drop-down. A site's cost shows as a badge on its plate: `$` paid, `?` free with a paid tier above it. |
| **Media** | none | Films and episodes in the media folders picked in Settings, up to three folders deep and 5 MB or larger. A tile plays the film in NetStar Launcher's own full-screen player. Playback uses the system webview, so MP4 and WebM play everywhere while MKV, AVI and WMV need codecs the webview has; the player says plainly when a file cannot be played. |
| **Shopping** | one chip per kind of shop | 105 shops in 17 kinds: marketplaces, electronics, computers, fashion, home, beauty, groceries, books, music, outdoors, hobbies, deals, gifts, weird, alternative, spiritual, occult. |

**Search** filters the shelf of the tab you are on. It does not read the other tabs.

**Two views.** The Windows 7 style menu is the default: a first screen of the kinds, then a
panel with Kind, Category and, where the kind has them, Sort on the left and the entries on the
right. Its window is the Start menu panel at the bottom left of the screen; the console view fills
the display. By default the controller chooses: with a pad attached NetStar Launcher draws the console home
screen instead, shelves of square plates with the section name at the top. The console view leaves
Applications and Shopping out, since neither is worth reaching from a sofa, and keeps Extensions at
the end of its row, beside Hubs: Games, Hubs, Extensions.
**Force view** in Settings, then Advanced, holds the launcher in Desktop or Console instead, whatever
is plugged in.

**The rail** beside the grid holds NetStar Launcher's own programs, one tile each, and only while that
program's folder is beside the launcher: **Store**, **Downloads** and **Escapes**. These programs need
the old Electron runtime, so the Wails build refuses to start them and reports the reason.

**The Files button** (a folder glyph beside the gear) opens NetStar Launcher's own file manager. Its
window has two panes, each starting at This PC with the home folders and drives, and opens files in
the app that owns them. Enter or a double click opens, Backspace goes up, Alt+Left goes back, F2
renames, Delete moves the item to the OS trash, Ctrl+C and Ctrl+V copy and paste, and Escape closes a
card, the menu, or else the window and brings the launcher back. **The power button** opens Lock,
Sleep, Sign out, Restart and Shut down, plus *Exit NetStar Launcher* unless kiosk mode is on.

**The controller slots** sit in the top left corner of the launcher, in every shelf and at every
size: four places, each with its own charge. SDL reads the charge, so a wireless pad shows a
percentage and a cabled one shows a dash and a green pad glyph. A free place stays faint, and the
four are always drawn, so the strip holds still as pads come and go. Sizes follow the window, up to a
TV: a 1920 screen gets 30px numbers and 40px glyphs. The strip is read when the launcher opens and
then every 15 seconds. In the small menu style, where the header is the bottom bar, the strip rides
at that bar's left end.

**Low controller battery.** A wireless pad that drops past 15, 10 or 5 percent raises a toast in the
top-right corner. Charging, a full charge or removing the pad starts its levels over.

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
shipped inside `internal/core/sites/data/catalog.json` rather than downloaded at start. Gambling is
held to the adult rule: a betting or casino site is behind the PIN like the rest. Three general sites
the lists catch — `theindex.moe`, `kawaiifu.com` and `limetorrents.lol` — stay open, listed as
exceptions in the site catalog code.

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

The shipped counts come from these lists. The checked-in catalog JSON under `internal/core/*/data`
is what the launcher starts with. The old Node harvest and count scripts were removed with the
Electron build; the launcher now refreshes the Hubs shelves itself from FMHY's markdown once a day,
keeps the result in `fmhy-sites.json`, and falls back to the checked-in catalog when a read fails
or returns too few sites.

## The bar and Windows taskbar

**Windows taskbar hiding is implemented in the Wails build.** While the launcher runs in its
normal mode on Windows (not `--windowed`), it hides Explorer's taskbars (`Shell_TrayWnd` and any
`Shell_SecondaryTrayWnd` on secondary displays), turns off the taskbar's auto-hide trigger and
widens the work area of every display whose taskbar is hidden to the whole display. The default
Start-menu panel sits on the bottom edge of the display, where the taskbar was, and stays there
while the taskbar remains hidden, including after an Explorer restart.

The original work areas, taskbar windows and AppBar flags are saved in `taskbar-state.json` in the
profile folder before the taskbar is hidden. A small watchdog process, the same executable started
with hidden arguments, waits on the launcher and restores that state if the launcher is killed or
crashes. Normal quit, `--quit`, sign-out and shutdown restore it through Wails' shutdown hooks; a
stale state file left by an earlier run is restored at the next start. Linux, macOS and
`--windowed` leave the desktop taskbar or panel alone. Taskbars on secondary displays are hidden
too, and their work areas are restored on exit. When the taskbar auto-hide setting was on before
the launcher started, it is turned back on when the launcher exits.

**The full bar is not ported.** The window list, its window-manager helper and AppBar registration
belong to the old Electron build. Toast cards, the notifications history panel, the quick controls
panels, the guide pause card and the on-screen keyboard are restored in the Wails build (see
below). The rest of this section describes the old Electron bar.

The old Electron bar holds, left to right: Back and Forward arrows, the launcher button (a glyph or
your own image), one button per window, then volume, battery, Wi-Fi, Bluetooth, notifications and
the clock.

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

One small quick controls window, with a pane per thing: **Audio** (device list, volume, mute),
**Wi-Fi** (radio, scan, password), **Bluetooth** (radio, paired and nearby devices) and
**Notifications** (history list, clear, detail, reply). `Esc` closes it, the d-pad moves through
it, A selects and B closes. Open a panel from the tray **Quick controls** menu or a shortcut; the
same shortcut closes it when it is open.

| Panel | How |
| --- | --- |
| Audio | Tray **Quick controls** → **Audio**, or `Ctrl` + `Alt` + `Shift` + `V` |
| Wi-Fi | Tray **Quick controls** → **Wi-Fi**, or `Ctrl` + `Alt` + `Shift` + `W` |
| Bluetooth | Tray **Quick controls** → **Bluetooth**, or `Ctrl` + `Alt` + `Shift` + `B` |
| Notifications | Tray **Quick controls** → **Notifications**, or `Ctrl` + `Alt` + `Shift` + `N` |

## On-screen keyboard

A grid of keys in a dark panel, with the text typed so far above it. The Wails shell serves it in a
see-through, click-through window that never takes focus itself, so it types into whatever window
has focus and works system-wide. Open it with L3 on the controller, `Ctrl` + `Alt` + `K`, or when a
PIN field or Settings asks for it. Every key goes out through the OS input injector (`SendInput` on
Windows), so a keycap types what it says whatever the keyboard layout.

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
| L3, or `Ctrl` + `Alt` + `K` | Open or close it from anywhere |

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
left stick moves the cursor and the face buttons click. L3 opens the on-screen keyboard overlay for
text fields. No button of the pad walks the sheet.

**Stepping aside.** NetStar Launcher unplugs the virtual pad and pauses the pointer while a program that
reads the pad itself has a window open: the emulators NetStar Launcher starts itself, PCSX2, DuckStation, melonDS, MAME,
Dolphin, RPCS3, shadPS4, Cemu, Vita3K, xemu, Xenia, Ruffle, Azahar, PPSSPP, Supermodel and Visual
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

**Sharing the pad.** `internal/pad` serves a sample at 30 Hz on a loopback socket, so a sibling
program joins instead of opening the pad itself. The port and a one-off token sit in
`%APPDATA%\netstar-shell\pad-feed.json` (or the matching profile folder on Linux and macOS) while the
launcher runs.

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
| **Devices** | NetStar Remote: the app's QR and address, the pairing QR, the app build with Check now, the pairing code with New code, paired phones with rename and Remove all phones, Ping the phone. |
| **Family Management** | The Adult section switch (only with a PIN) and the PIN. |
| **API** | Every key the family's programs read from one file (below). |
| **Emulation** | Games folder, emulators folder, drive pools, BIOS folder, RetroAchievements, the emulator each platform opens in. |
| **Advanced** | Sounds, Force view, media folders, kiosk mode, Start with Windows, profile export and import. |
| **About** | Version, PC stats, the build and its update check, the log folder and a diagnostics copy, the shortcut list. |

The theme, the pointer values, the display and the two switches are saved in `settings.json` beside
the other NetStar Launcher stores.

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
  shows a film started in NetStar Launcher's own player at the bottom of Navigation, under the key
  row: its title, its status and a picture of the frame, taken again while the film plays. Other
  apps' media sessions are not read by the Wails build yet. Below the pad sit five keys in a U shape, the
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
  A film started from the phone's Media shelf plays in NetStar Launcher's own player, and Navigation
  shows its title and a picture of the frame, taken again while the film plays.
- **What it launches.** Programs, games, films, emulated titles and sites. It refuses Applications
  and Shopping while the computer is in the console view, and says so.
- **The theme.** The phone wears the computer's own theme, read from `/theme.json`.
- **Getting the app.** The shell serves the APK at `http://<address>:8787/netstar-remote.apk` and
  refreshes its copy from the newest `netstar-remote` release; the Devices pane shows the build it
  holds. The page works in any browser on the same network, so the app is a convenience, not a
  requirement.

The server runs on port 8787. It serves the page, the app's files, the theme, the WebSocket and a
`/notify` endpoint the Android listener posts to.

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

**kind `app`** was an Electron app folder of your own, with its own `package.json`. The Wails shell
has no Electron runtime, so an `app` extension cannot start; the launcher reports that reason.

A NetStar Launcher program folder is an extension too: `netstar-rgsx` and the like carry their own
`extension.json`, so their tile comes from the folder they are checked out in rather than from a list
in this repository. They need the old Electron runtime too, so the Wails build refuses to start them
with the same clear error. A folder in the Extensions folder wins over a checkout of the same name.

No extension code is loaded in the launcher. A folder without a readable `extension.json`, or
without the file its kind needs, is skipped, so a half-made extension leaves no broken tile behind.
`examples/hello-extension` is a copy of the smallest one: copy it into the Extensions folder to see
it on the Extensions tab.

## How it is put together

```
cmd/netstar-launcher/   Wails shell: window, tray icon, hotkey and update install
embed.go                embeds src/, the theme, tray icon and build stamp
internal/core/          Go services: settings, API keys, sites, programs, extensions,
                        games, web games, emulation, file manager, NetStar Remote,
                        updates and the Shell bridge
internal/core/*/data/   shipped catalog JSON (sites, games, platforms, cores)
internal/pad/           pad bridge, lights, triggers, pointer mapping, guard and loopback feed
internal/platform/      OS window probes, input injection, opening links and capabilities
internal/system/        system controls: autostart, audio, Wi-Fi, Bluetooth, display, power
src/desktop/            the launcher page and its settings sheet
src/files/              the file manager page
src/wails-runtime.js    shared Wails runtime helpers for the launcher, player and files pages
src/wails-bridge.js     the page's API to the Go Shell
src/netstar-remote/     the page the phone shows
src/fonts/              the fonts, Material Symbols and their licences
assets/, vendor/        icons, theme files, controller DLLs and their licences
scripts/                build-info, signing, verification and Android build helpers
installer/netstar-launcher-wails.iss  Windows installer
docs/                   launcher site, download page and manual checklists
```

The Wails shell serves the notification card page (`src/toast/`), the quick controls panels
(`src/status/`), the guide pause card (`src/menu/`) and the on-screen keyboard (`src/keyboard/`,
which wraps the shared keyboard files in `vendor/netstar-core/src/keyboard/`). The old Electron bar
page source stays in `src/` for reference only; the Wails shell has no backend for it. Text uses
**Exo 2** by default, with **Roboto**, **Rajdhani** and **Orbitron** available. Every site's icon is
fetched once and kept as a data URL in `favicon-cache.json`, so tiles draw it offline; an icon older
than a week is fetched again in the background. The shipped site-logo bundle is published as the
`site-icons.zip` asset of the `site-icons` release, and the launcher downloads it into the
profile's `site-icons` folder.

## Limits

- The Wails build hides Explorer's taskbars on every Windows display while the launcher runs and
  restores the taskbars and work areas on quit, sign-out, shutdown, kill or crash. The old Electron
  bar's window list, window-manager helper and AppBar registration are not ported; quick controls,
  the notifications history panel, the guide pause card and the on-screen keyboard are restored in
  the Wails shell.
- App extensions and NetStar program tiles need the old Electron runtime, so the Wails build
  refuses to start them and reports why.
- The guide pause card's Exit game, Save state and Load state rows use Windows window helpers; other
  systems report them as unavailable.
- The API keys are plain text in `%APPDATA%\netstar-shell\api.json` (or the matching profile
  folder on Linux and macOS).
- Hosted builds are unsigned unless the signing secrets are set; without them SmartScreen or
  Gatekeeper may ask before the installer or app runs.
- Programs are added through a file picker (`.exe`, `.lnk`, `.bat`, `.cmd`; `.app` bundles on
  macOS). A Store app has to be reached through a shortcut.
- Only one controller is forwarded at a time, and rumble does not come back.
- RetroArch gets an Xbox pad: the real pad's rumble, gyro and touchpad do not reach it.
- The virtual pad is Windows-only; Linux and macOS use the real controller directly.
- Without ViGEmBus the launcher runs and logs that the bridge is off.

## Releases and branches

`stable` is the branch that publishes, and it takes a pull request with the `installer` check green.
Every commit on `stable` runs `.github/workflows/installer.yml`, which builds the Windows setup, the
Linux `.deb`/`.rpm` packages and the macOS universal DMG and app zip, and publishes them on the
releases page as `build-<run>`. `nightly` and `staging` build the same packages and publish nothing.
Only the newest three builds are kept, and a merged pull request deletes its branch. The `installer`
check is the Windows job of that workflow; the Linux and macOS jobs must pass before a release is
published.

The phone app follows the same shape, smaller: `stable` is its only branch, the `apk` check guards
it, and a commit there publishes `build-<run>` with `netstar-remote.apk` attached.

The Android launcher builds on every push and pull request. A tag that starts with `android-`
(for example `android-1.0.0-rc23`) publishes the APK as a GitHub prerelease. The launcher site has a
download page at <https://theskysanctum.com/netstar-launcher/download/> with direct Windows, Linux,
macOS and Android buttons, and snapshots from the app's HTML pages. Settings → About links to the
launcher site and opens it in the default browser. Android builds are signed with release keys kept
outside the repository (see [ANDROID.md](ANDROID.md)); uninstall an old debug-signed test build such
as rc12 once before installing rc20 or later, then release-signed builds update in place while the
keys stay the same. The Android app can also send phone notifications to
NetStar Launcher on Windows; Settings → Send to Windows connects to the computer over the same local
network pairing NetStar Remote uses; if the Wi-Fi search finds no computer, the computer's address
can be typed in the same settings. While paired, the phone keeps a live link to the computer so
Settings → Devices on Windows shows it as connected, and replies typed there arrive on the phone as
notifications.

## Repositories

| Repository | What it is |
| --- | --- |
| `theskysanctum/netstar-launcher` (this one) | The launcher: tray icon, launcher page, controllers and phone server |
| `theskysanctum/netstar-core` | The shared, dependency-free core: platforms, cores, emulator detection and config writers |
| `theskysanctum/netstar-remote` | The Android app that hosts the phone page |
| `theskysanctum/netstar-store` | Installs emulators and tools from plain URLs and wires them |
| `theskysanctum/netstar-downloads` | An aria2c queue for links, magnets and torrents |
| `theskysanctum/netstar-rgsx` | The RGSX catalogue of platforms and games |
| `theskysanctum/netstar-escapes` | Animated desktop wallpapers |

The core travels by being **vendored**: `netstar-core/tools/sync-to-app.sh <app>` copies it into the
program at `vendor/netstar-core`, writes `CORE_VERSION` and gives `--check` to report drift. Each
repository stands alone, so no program waits on another at runtime.

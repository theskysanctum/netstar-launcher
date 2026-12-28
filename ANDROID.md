# NetStar Launcher for Android

This Android app is part of the NetStar Launcher repository. The Windows version is described in
[README.md](README.md).

A simple Android home screen for the NetStar family. The whole screen is one local WebView page
(HTML, CSS and JavaScript packed in the APK); Java only hosts the WebView and provides a small
bridge to Android. Layout, colours and dialogs live in `android/assets`, so changes to the look
need no native Android XML.

It keeps NetStar Adapt, NetStar Remote, Escapes, Games and RGSX as separate apps. A NetStar banner
sits at the top; tap it to open a short menu with Adapter (NetStar Adapt), Escapes, Games (NetStar
Games), RGSX (NetStar RGSX) and Remote (NetStar Remote), plus any future extension app that declares
the NetStar extension API.
Below the banner are only the apps you add yourself. There is no app drawer, and NetStar extension
packages (and apps that an extension reports as hidden, such as Android games added in NetStar
Games) stay out of the home list and the Add apps picker. Extension apps do not declare a normal
launcher entry, so the stock Android app drawer does not show them either; they open from the
NetStar banner menu, the same way Mihon keeps its extensions out of the app drawer.

## What it does

- **Works as the home screen.** It declares the `HOME` role, so Android can use it in place of the
  stock launcher.
- **No Recent apps card.** NetStar Launcher starts as a home task from every entry, so Android's
  Recent apps view never shows it: not as the home screen, and not when opened from its icon while
  it is not the default home app. Apps, browser links, App info and notification settings that it
  opens get their own cards.
- **NetStar menu and extensions.** Tap the NetStar banner at the top to open a menu in alphabetical
  order: Adapter, Escapes, Games, RGSX, Remote, plus any installed app that declares the extension
  API (`com.netstar.action.EXTENSION`). Adapter opens NetStar Adapt, Escapes opens the NetStar
  Escapes Android app (`com.netstar.escapes`), Games opens NetStar Games (`com.netstar.games`), RGSX
  opens NetStar RGSX (`com.netstar.rgsx`), and Remote opens NetStar Remote. If a known app is not
  installed, tapping it opens the latest release APK download in the phone's browser; open the
  downloaded file to install it (the first time, allow installs for the browser). Known NetStar entries always show the
  launcher's glyph tiles (plug, photo, gamepad, download arrow and bolt), and their colour follows
  the theme colour; other extensions show their real icon. The modal has no X button, and its
  **Close** button closes it. The launcher does not copy their screens, status checks or pairing
  logic; each app stays separate and handles its own work.
  - NetStar Adapt: <https://github.com/theskysanctum/netstar-adapt>
  - NetStar Remote (repository `netstar-connect`): <https://github.com/theskysanctum/netstar-remote>
  - Escapes (Android app `netstar-escapes-android`): <https://github.com/theskysanctum/netstar-escapes-android/releases/latest>
  - NetStar Games: built in this repository (`android/games`), attached to the same releases as
    `NetStarGames.apk`
  - NetStar RGSX: built in this repository (`android/rgsx`), attached to the same releases as
    `NetStarRGSX.apk`
- **Extension API and hidden apps.** An extension app declares one entry activity with action
  `com.netstar.action.EXTENSION`, category `DEFAULT`, and metadata for id, title, optional hidden
  apps authority and optional update repository/asset. It does not declare
  `ACTION_MAIN`/`CATEGORY_LAUNCHER`, so it stays out of the stock app drawer. The launcher finds
  extensions with a package query, shows them in the menu, and hides all extension packages from
  Home and Add apps. An
  extension can also expose a ContentProvider (protected by the signature permission
  `com.netstar.launcher.permission.READ_EXTENSION_DATA`) that returns launchable component keys to
  hide. The launcher shows the last saved hidden set on start, and reads the provider off the main
  thread once per resume and on package changes. NetStar Games uses this to
  report Android games added to its list, so adding one removes it from Home automatically; removing
  it from Games makes it available in Add apps again (it does not pin itself back to Home).
  NetStar Games, NetStar RGSX, NetStar Adapt, NetStar Escapes and NetStar Remote declare the
  extension action and no launcher entry, so they stay out of the stock app drawer and open from
  the NetStar menu. The built-in entries remain for older installed versions that do not declare
  the extension action.
- **NetStar Games.** A separate extension app (`com.netstar.games`, `NetStarGames.apk`) with its
  own icon, Settings and WebView page. It has no launcher entry in the stock app drawer; open it
  from the NetStar banner menu. Its colours follow the theme colour chosen in NetStar Launcher. The first screen lists platforms: Android first, then ROM
  platforms found, each with a game count. Tap a platform to see its games as a list with the title
  on the left and box art on the right, like the home app rows. Back returns to the platform list,
  then leaves Games. No details panel, achievements or search in this version.
  - **Android games.** Tap **Add Android games** to tick installed game apps (the system game
    flag, the GAME category or Android's game app category). If a game is not in the list, tap
    **Show all apps** to pick any installed app. Tap a row to open it; long-press for Remove from
    games, App info and Uninstall (user apps only). Ticked apps live in Games' own `game_apps`
    preference.
  - **ROM folders.** Default sources are internal storage `/storage/emulated/0/roms/<slug>/` and
    `/storage/emulated/0/<slug>/`, where `<slug>` is a RetroArch/Batocera platform slug from
    `vendor/netstar-core/data/platforms.json` (copied to Games assets), for example `nes`, `snes`,
    `gb`, `gba`, `megadrive`, `n64`, `nds`, `psx`, `psp`, `gamecube`, `wii`, `mame`. The platform
    table supplies the display name and the allowed file extensions. Games asks for Android's
    All files access permission to read those folders; without it Android games still work. Extra
    folders can be added with the system folder picker; inside them, slug-named folders use the
    slug and other folders guess the platform from the extension table. The game list is cached
    separately from apps.json and rescanned when folders change, when Refresh now is tapped, or
    when the app resumes after a storage change.
  - **Emulators.** Games Settings has a drop-down per ROM platform: Ask Android (Open with), or an
    installed emulator from RetroArch, PPSSPP, Dolphin or DuckStation. A chosen emulator gets an
    ACTION_VIEW intent with the ROM and a temporary read grant; if none is chosen or it is missing,
    Android's Open with chooser opens. RetroArch gets its content activity: a real path for internal
    storage or a document link for extra/SD folders, with no core name (it uses its installed
    cores). No core checks or downloads and no bios setup.
  - **Box art (IGDB, optional).** With no keys, everything works with letter tiles or app icons
    and a small "Add IGDB keys for box art" hint. Games Settings stores the Twitch Client ID and
    Client Secret as plain text; with keys, one background worker looks up titles by platform,
    downloads covers once and caches them in the app's files. Bad keys show a message and stop the
    worker; **Look up box art** retries. Games checks the worker's progress only while it runs; with
    no keys it does no background polling.
- **NetStar RGSX.** A separate extension app (`com.netstar.rgsx`, `NetStarRGSX.apk`) that opens
  from the NetStar banner menu and follows the theme colour. It reads an RGSX catalogue folder
  chosen on the phone, in the same layout as the Windows `netstar-rgsx` app: one JSON file per
  platform (`snes.json`, `megadrive.json`), an optional `platforms.json` for names and order,
  optional `artwork/<id>.png` pictures, and platform files either in the catalogue root or under
  `games/`. Nothing is looked up on the web. The first screen lists platforms with artwork or a
  letter tile and a filter box. Tap a platform to see its games as a list with a filter; long
  catalogues show the first 300 matches. A row with a direct `http(s)` file link has a
  **Download** button. The file goes to `/storage/emulated/0/roms/<platform folder>/`, the
  default folder NetStar Games reads; allow All files access in Settings first. Up to two
  downloads run at once, with progress in each row and in a **Downloads** panel on the platform
  list, plus **Cancel** and **Clear**. A partial download stays as a `.part` file and resumes on
  the next **Download**; a finished row shows **Downloaded**. Torrent, magnet and hoster links
  (1fichier and similar) are listed with a badge and marked **Not supported** in this version.
  Downloads stop when you leave the app; there is no background service. Settings holds **App
  update**, the **Catalogue** folder actions (choose, reload, remove) and the ROM folder file
  access.
- **Escapes wallpaper behind home.** While the NetStar Escapes live wallpaper is set as the phone
  wallpaper, the home window turns transparent and the banner, app rows and dialogs sit on it as
  dark glass panels. With any other wallpaper the launcher stays dark and opaque.
- **Home apps.** Tap **Add apps** to open a checklist of the phone's launchable apps. Tick the apps
  you want and tap **Done**. They appear in a list below the banner, with the app icon on the right.
  - Tap an app to open it.
  - Long-press an app (hold about half a second) for **Remove from home**, **App info**, and
    **Uninstall** (user-installed apps only; Android asks you to confirm the uninstall).
  - Pinned apps are saved on the phone. If an app is removed from the phone, its row disappears
    from the home screen on the next refresh.
- **Theme colour.** Open Settings and pick one of NetStar's 128 theme colours (16 colour families,
  each in 8 tones) in the **Theme colour** section. One colour sets the accent and a deeper
  secondary; the shades, glows and gradients come from that colour, and the backdrop stays black.
  The choice is saved on the phone and is also read by NetStar extension apps (NetStar Games,
  RGSX, Escapes, Remote and Adapt apply it on start and resume) through the launcher's settings
  provider.
- **Settings (full screen).** Tap the gear in the top right to open Settings as a full-screen window
  with its own top bar (Back on the left, "Settings" beside it). Back closes Settings first. Turn on
  **Allow notifications** to let NetStar show notifications pushed to it, and tap **Send test
  notification** to check. Android 13 and newer asks for notification permission the first time.
- **Updates.** Settings starts with an **Updates** section listing NetStar Launcher, NetStar Games
  and every installed extension or known NetStar app, with installed and available versions.
  **Check for updates** asks GitHub Releases for each app's repository (results are cached for ten
  minutes). **Update** uses the check result and opens the APK download in the phone's browser
  without downloading the APK into the app cache again; the check deletes its temporary APK and
  leftover cached update files are removed. Open the downloaded file in the browser or Downloads
  to install it (the first time, allow installs for the browser). **Update all** opens one download at a time;
  install it, then tap **Update all** again for the next one. The apps do not declare Android's
  install permission, so Google Play Protect does not block them as apps that can install other
  apps. Each app also has its own updater: NetStar Games Settings has **App update** for Games
  itself, NetStar RGSX Settings has **App update** for RGSX, and extensions can declare their own
  repository/asset metadata. Adapter, Escapes and Remote use their existing GitHub repositories.
  An old Adapter install with the legacy
  `com.example.usbnetworkadapter` package is shown as a package change instead of a check
  failure, with an **Uninstall old** action; install the new Adapter release from the NetStar menu
  after uninstalling it.
- **Send phone notifications to Windows.** Settings has a **Send to Windows** section. Turn on
  **Allow notification access** so Android lets NetStar read this phone's notifications. Then tap
  **Search for computers**, choose the NetStar Launcher computer on the same Wi-Fi, and the phone
  joins it by itself with no code to type, the same automatic pairing NetStar Remote uses. If the
  search finds no computer, type the address shown on Windows in **Settings → Devices** (for
  example `192.168.4.24`) and tap **Connect to this address**. Tap
  **Send test notification to Windows** to check the link. **Forget this computer** removes the
  pairing. While the phone is paired and access is on, each phone notification goes to NetStar
  Launcher on Windows as a notification card, even when this app is in the background or closed.
  NetStar does not forward its own notifications or ongoing ones (music, calls). The phone also
  keeps a live link open to the paired computer in a quiet foreground service, so Settings →
  Devices on Windows shows the phone as **Connected**. A reply typed to a phone notification on
  Windows then arrives on the phone as a notification.
- **Cached app list.** The app list is built once, saved on the phone and kept in memory. The
  saved list carries a fingerprint of the phone's launchable apps and is used only when it still
  matches, so an app installed while the launcher was closed appears at the next start. Returning
  Home reuses the list without rebuilding rows; the list refreshes after an app is installed,
  removed or replaced. Icons are made only for the apps on the home screen, so the home apps
  appear quickly.
- **Clock and date** at the top. Back closes the keyboard first, then an open dialog. On the home
  screen Back stays put; when the launcher was opened as a normal app, Back returns to the screen
  before it.

## Limits and workarounds

- **Android 8 or newer.** The APKs refuse older phones.
- **Install outside Google Play.** Updates and missing NetStar apps open their APK download in the phone's browser. Allow Install unknown apps for the browser or file manager, then open the downloaded APK. Play Protect may ask to scan an APK it has not seen before; tap Scan app and continue. The NetStar apps do not declare Android's install permission, so Play Protect does not show "Harmful app blocked" for them. Old debug-signed test builds such as rc12 cannot update in place to rc19 or later: uninstall the old app once, then install the new APK. Uninstalling removes its saved home apps and settings. From rc19 onward the APKs use release keys, so newer release-signed builds install over older ones and keep saved home apps while the keys stay the same.
- **Default home app.** Pick NetStar Launcher as the default home app in Android settings. If the phone maker has autostart or background activity controls, allow them for NetStar Launcher.
- **Hidden NetStar apps.** Games, RGSX, Escapes, Remote and Adapt have no icon in the stock Android app drawer. Open them from the NetStar banner menu. NetStar Games and NetStar RGSX are separate APKs on the same GitHub release. Other apps appear on Home only after you add them with Add apps.
- **Notifications and the PC link.** Allow notification access in NetStar Launcher Settings, and allow notification permission on Android 13 or newer. Phone and computer must be on the same Wi-Fi. If the search finds no computer, type its address. If the network blocks device-to-device links, use a phone hotspot. Allow background activity so the live link stays connected.
- **Theme colour and wallpaper.** The transparent home screen needs the NetStar Escapes live wallpaper. The launcher has 128 preset theme colours and does not read colours from the phone wallpaper. Games, RGSX, Escapes, Remote and Adapt follow the selected colour when they start or resume.
- **Games and ROM folders.** NetStar Games needs All files access to read ROM folders and an installed emulator for each system. Pick an emulator for a platform in Games Settings. IGDB box art needs a Twitch Client ID and Client Secret; without keys, Games shows letter tiles and app icons.
- **RGSX catalogue and downloads.** NetStar RGSX needs a catalogue folder chosen with Android's folder picker and All files access to write into `/storage/emulated/0/roms/`. It downloads direct `http(s)` links only: torrent, magnet and hoster rows are listed but marked **Not supported**. Downloads stop when you leave the app; the partial `.part` file stays in the ROM folder and resumes on the next **Download**. The catalogue must use the same JSON layout as the Windows `netstar-rgsx` app; the app carries no catalogue, no game links and no BIOS files.

## Install

Build the APK and install it on an Android 8 (API 26) or newer phone:

```sh
adb install -r android/NetStarLauncher.apk
```

Then press Home and choose **NetStar Launcher** as the default home app (Settings → Apps → Default
apps → Home app on most phones). Install NetStar Games and NetStar RGSX too:

```sh
adb install -r android/NetStarGames.apk
adb install -r android/NetStarRGSX.apk
```

NetStar Remote, NetStar Adapt and NetStar Escapes are optional installs. Each known NetStar menu
item opens the app when it is installed, or downloads its latest release and opens the Android
install prompt when it is not. NetStar Games is the reference extension app and implements the
full extension contract below.

## Run on Windows (one step)

Open PowerShell in the project folder and run:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-windows.ps1
```

The script downloads JDK 17 and the Android SDK into `%LOCALAPPDATA%\NetStarLauncher`, installs
`platform-tools`, `platforms;android-34`, `build-tools;34.0.0`, the emulator and an Android 14
x86_64 system image, builds the APK, creates an Android virtual device, opens a normal emulator
window, installs the launcher, unlocks it, sets NetStar Launcher as the emulator's home app and
opens it. Run it again to rebuild and reopen the emulator. The first run needs an internet
connection and about 1.8 GB of disk space. The emulator needs CPU virtualization; if no hypervisor
is found, the script tries to install Google's AEHD driver and Windows asks for administrator
permission.

## Releases

The current release candidate is `android-1.0.0-rc28` (version name `1.0.0-rc28`; NetStar Games is
at version name `1.0.4-rc6`, NetStar RGSX at version name `1.0.0-rc3`). Pushing a tag that starts
with `android-` runs the Android APK workflow and publishes a GitHub prerelease with
`NetStarLauncher.apk`, `NetStarGames.apk` and `NetStarRGSX.apk` attached. The download page at
<https://theskysanctum.com/netstar-launcher/download/> links to the launcher APK directly. NetStar
Launcher, NetStar Games and NetStar RGSX keep separate manifest versions. rc19, rc20 and later
builds use the release signing keys; see Build below for the one-time uninstall needed from old
debug-signed test builds such as rc12.

## Build

The project has no Gradle and no third-party libraries. It needs JDK 17 and the Android SDK with
`platforms;android-34` and `build-tools;34.0.0`:

```sh
export JAVA_HOME=/path/to/jdk-17
export ANDROID_HOME=/path/to/android-sdk
bash scripts/build-android.sh
```

The script uses `aapt2`, `javac`, `d8`, `zipalign` and `apksigner`, and writes
`android/NetStarLauncher.apk`, `android/NetStarGames.apk` and `android/NetStarRGSX.apk` into
separate build folders. `aapt2 link -A` packs each app's WebView assets into its APK. The shared
sources in `android/shared` (extension contract and updater) are compiled into all three
apps. NetStar Launcher and NetStar Games are signed with release keys kept outside the repository.
Local builds read `NETSTAR_LAUNCHER_KEYSTORE`, `NETSTAR_LAUNCHER_KEYSTORE_PASSWORD`,
`NETSTAR_LAUNCHER_KEY_ALIAS`, `NETSTAR_LAUNCHER_KEY_PASSWORD` and the matching `NETSTAR_GAMES_*`
values. NetStar RGSX reads matching `NETSTAR_RGSX_*` values when set; without them it uses the
NetStar Games Android key, so the two existing signing sets build all three apps. CI reads the
same values from GitHub Secrets. A build stops when a signing value is missing; it never falls
back to a debug key.

The committed `android/debug.keystore` was only used for old debug-signed test builds such as rc12
and was removed in rc19. Android rejects an in-place update when the signing key changes: rc12
cannot update in place to rc20. Uninstall NetStar Launcher and NetStar Games (if installed) once,
then install the rc20 APKs; uninstalling removes their saved home apps and settings. rc19, rc20 and
later builds use the release keys, so rc19 to rc20 and later release-signed updates install in
place and keep saved home apps while the keys stay the same.

The GitHub Actions workflow (`.github/workflows/android-apk.yml`) runs the same build on every push
and pull request and uploads the APKs as the `netstar-launcher`, `netstar-games` and `netstar-rgsx` artifacts.

## Project layout

- `android/assets/index.html` — the WebView page: NetStar banner, header, home apps list, modal root.
- `android/assets/netstar.png` — the NetStar banner picture.
- `android/assets/style.css` — all layout and styling. Colours use CSS variables set by the theme.
- `android/assets/theme.js` — the 128 palette colours and colour maths.
- `android/assets/ui.js` — rendering, NetStar menu, Add apps picker, theme picker, Settings, long-press menu.
- `android/assets/data.js` — Android bridge calls, cached data, clock and startup.
- `android/src/com/netstar/launcher/MainActivity.java` — WebView host and JavaScript bridge:
  cached app list with icons, pinned list storage, palette storage, tile launches, app info,
  uninstall, notification permission and test notification.
- `android/src/com/netstar/launcher/HomeSettingsProvider.java` — read-only settings provider that
  shares the selected theme colour with NetStar extension apps.
- `android/src/com/netstar/launcher/Notifications.java` — notification channel and posting.
- `android/src/com/netstar/launcher/NotificationReceiver.java` — accepts pushed notifications.
- `android/src/com/netstar/launcher/Discovery.java` — the UDP probe on port 8786 that finds NetStar
  Launcher computers on the same Wi-Fi, the same probe NetStar Remote sends.
- `android/src/com/netstar/launcher/LinkSocket.java` — the small WebSocket client used by the
  one-shot pairing check and by the live link: upgrade, masked text frames, ping and pong, JSON
  messages.
- `android/src/com/netstar/launcher/PairingClient.java` — joins a computer over its WebSocket at
  `/ws`: `hello` with the saved token, or the server's automatic join when there is no token yet.
- `android/src/com/netstar/launcher/LinkService.java` — the quiet foreground service that keeps the
  WebSocket open while paired. It sends `hello` (or `auto` when there is no token), answers
  `expired` by joining again, heartbeats with a ping, reconnects on a drop or a network change, and
  posts a reply from Windows as a local notification.
- `android/src/com/netstar/launcher/RemoteLink.java` — stores the computer address, pairing token
  and name in the `relay` preferences; posts notifications and the Settings test to `/notify`.
- `android/src/com/netstar/launcher/NotificationRelay.java` — the notification listener service
  that forwards each phone notification to the paired computer in the background.
- `android/AndroidManifest.xml` — `HOME` role, launcher entry, package visibility for the
  NetStar apps, local notification permission, internet permission for the local link to Windows,
  the notification listener service, the foreground link service (`connectedDevice`), the
  settings provider for extension theme colour, and the permission that opens the system uninstall
  screen.
- `android/res/xml/network_security_config.xml` — allows plain HTTP to the paired LAN computer.
- `android/src/com/netstar/launcher/ExtensionCatalog.java` — extension discovery, built-in NetStar
  menu entries, hidden-apps provider reads, update targets and extension icons.
- `android/shared/com/netstar/extension/ExtensionContract.java` — shared extension/update metadata
  constants and provider method names.
- `android/shared/com/netstar/common/Updater.java` — shared GitHub Releases checker, APK download,
  package/version verification and the browser download link; caches results for ten minutes.
- `android/games/` — NetStar Games app: manifest and icon resources, `src/com/netstar/games`
  (`MainActivity`, `GameBridge`, `GameCatalog`, `GameLauncher`, `GameMetadata`, `HiddenAppsProvider`,
  `RomFileProvider`), and WebView assets (UI, copied platform table, styles/theme).
- `android/rgsx/` — NetStar RGSX app: manifest and icon resources, `src/com/netstar/rgsx`
  (`MainActivity`, `RgsxBridge`, `RgsxCatalog`, `RgsxDownloader`), and WebView assets (UI, styles and
  theme).
- `android/res/` — app icon, dark window style and colours. No native screen layouts.
- `scripts/build-android.sh` — SDK-only build script for the three APKs.
- `scripts/setup-windows.ps1` — one-step Windows setup: installs JDK, Android SDK and emulator,
  builds the APK and opens the launcher in an emulator window.

## Integration notes

- The launcher uses package `com.netstar.launcher`; NetStar Games uses `com.netstar.games`; NetStar RGSX uses `com.netstar.rgsx`.
  - **Extension contract.** An extension app declares one exported activity with an intent filter
  for `com.netstar.action.EXTENSION` / `CATEGORY_DEFAULT` and this metadata on the activity. It
  does not declare `ACTION_MAIN` / `CATEGORY_LAUNCHER`, so the stock Android app drawer does not
  show it (the same approach Mihon uses for its extensions):

  ```xml
  <meta-data android:name="com.netstar.extension.ID" android:value="games" />
  <meta-data android:name="com.netstar.extension.TITLE" android:value="Games" />
  <meta-data android:name="com.netstar.extension.HIDDEN_APPS_AUTHORITY"
      android:value="com.netstar.games.hidden" />
  <meta-data android:name="com.netstar.extension.UPDATE_REPO"
      android:value="theskysanctum/netstar-launcher" />
  <meta-data android:name="com.netstar.extension.UPDATE_ASSET"
      android:value="NetStarGames.apk" />
  ```

  `TITLE` falls back to the app label. `HIDDEN_APPS_AUTHORITY`, `UPDATE_REPO` and `UPDATE_ASSET`
  are optional. The launcher queries the action, merges with its built-in entries for Adapter,
  Escapes, Games, RGSX and Remote, sorts by title, and shows the app's real icon when installed.
  NetStar RGSX, NetStar Adapt, NetStar Escapes and NetStar Remote use the same extension entry
  with no launcher entry. Older installed versions that still declare a launcher entry are still
  found by the built-in fallback.
- **Shared theme colour.** The launcher exposes its selected colour through
  `ContentResolver.call("content://com.netstar.launcher.settings", "get_palette", null, null)`,
  protected by the normal permission `com.netstar.launcher.permission.READ_PALETTE` (declare
  `<uses-permission android:name="com.netstar.launcher.permission.READ_PALETTE" />`). The result
  bundle holds the lower-case hex string under `palette` (`""` when unset). NetStar Games, RGSX,
  Escapes, Remote and Adapt read it on start and resume and apply it to their pages; extensions
  can read the same provider using the constants in `ExtensionContract`. The launcher writes its
  `palette` preference in `home` when a swatch is tapped in Settings.
- **Hidden apps provider.** An extension that wants to hide launchable apps exposes a provider
  with `android:readPermission="com.netstar.launcher.permission.READ_EXTENSION_DATA"` (signature
  permission declared by the launcher).
  The launcher calls `ContentResolver.call("content://<authority>", "list_hidden_apps", null, null)`
  and reads the string list under the bundle key `keys`. Returned items are launchable component keys
  (`package/activity`). NetStar Games returns its `game_apps` preference this way.
- **Updates and installs.** Each app's target is `{id,title,package,repo,asset}` (known apps
  include targets even when missing). `Updater.checkAll` reads
  `https://api.github.com/repos/<repo>/releases?per_page=10` (newest non-draft release with the
  matching `.apk` asset, or the first `.apk`), downloads it to `cacheDir/updates` only for the
  check, reads package name and version code with `PackageManager.getPackageArchiveInfo`, deletes
  the temporary file, and reports an update only when the package matches and the version code is
  newer. A target can include `replacement` (the new
  package name); when the release APK uses that package, the result status is `replace` with a
  manual-uninstall message, and the UI does not count it as a failed check. Installing reuses the
  fresh check result and opens its `assetUrl` in the phone's browser without downloading the APK
  into the app cache again. Leftover cached update files are removed at check and install time. The apps hold no
  `REQUEST_INSTALL_PACKAGES` permission and have no APK provider, so Google Play Protect does not
  block them as apps that can install other apps; the per-app "Install unknown apps" setting for
  the browser or file manager is needed to install the downloaded file. When the target package is
  not installed, `Updater.install` checks the latest release and opens the download link instead of
  requiring an older installed version; the menu uses this when a missing extension is tapped.
  Results are cached in `updates_cache.json` for ten minutes. `Updater` also reads an optional
  `updater_api_base` preference for local release-stub tests.
- **Games data.** ROM files in internal storage are read directly with All files access
  (`MANAGE_EXTERNAL_STORAGE` on Android 11+, `READ_EXTERNAL_STORAGE` up to Android 10); extra folders
  use persisted document-tree permissions. Internal ROM links go through `RomFileProvider`
  (`com.netstar.games.roms`) so emulators get a content URI with a read grant. IGDB lookups use
  `https://id.twitch.tv/oauth2/token`, `https://api.igdb.com/v4/{platforms,games}` and
  `https://images.igdb.com/igdb/image/upload/t_cover_big/<image_id>.jpg`; optional
  `igdb_base_url`, `igdb_token_url` and `igdb_image_base` preferences exist for local stub tests.
- **RGSX data.** NetStar RGSX stores the chosen catalogue folder tree URI in its `rgsx`
  preferences (`catalogue_uri`) with a persisted read grant; platform artwork is cached in
  `filesDir/artwork`. Catalogue files are read through `DocumentsContract` only; downloads go to
  `/storage/emulated/0/roms/<folder>/` with `HttpURLConnection`, a `.part` file and a `Range`
  resume request, and at most two run at once.
- NetStar Remote is queried as `com.netstar.remote`; NetStar Adapt is queried as
  `com.netstar.adapt` and also `com.example.usbnetworkadapter`, the package name its published
  Phone2Net APK still uses; NetStar Escapes is queried as `com.netstar.escapes`.
- When the current live wallpaper belongs to `com.netstar.escapes`, the launcher makes its
  window transparent so the wallpaper shows behind the glass panels (`show-wallpaper` class on
  the page). It checks again every time Home is shown.
- The launcher opens each extension app through its `com.netstar.action.EXTENSION` activity (or
  the built-in activity for older installed versions). It does not read another app's
  storage. The WebView loads only files from the APK's assets; web links open in the phone's
  browser. The internet permission is used only on the local Wi-Fi, to search for NetStar Launcher
  on Windows (UDP 8786), pair with it (WebSocket `/ws`) and post notifications (`/notify`). Plain
  HTTP is allowed only for that local link, through `network_security_config.xml`. The pairing
  token stays in the app's `relay` preferences and is sent only to that computer.
- Pinned home apps and the theme colour are stored in the launcher's own preferences (`home`),
  with the colour also readable by NetStar extensions through `HomeSettingsProvider`.
- Phone notification forwarding is off until the user allows notification access and pairs with a
  computer in Settings. `NotificationRelay` then posts each notification to the computer's
  `http://<computer>:8787/notify` with the token. The computer's phone server is the same one NetStar
  Remote uses, so Settings → Devices on Windows lists this phone and shows its last notification.
  While paired, `LinkService` keeps a WebSocket at `http://<computer>:8787/ws` open, so the same
  Devices list shows the phone as connected (`reachable: true`). A reply from Windows arrives on
  that socket as `{t:'reply', title, text}` and `LinkService` posts it as a local notification.
- The WebView bridge is exposed as `window.NetStar`. Methods: `getApps`, `getAppsVersion`,
  `getPinned`, `setPinned`, `getPalette`, `setPalette`, `isInstalled`, `isEscapesWallpaperActive`,
  `is24Hour`, `openTile`, `launchApp`, `appInfo`, `uninstall`, `toast`, `notificationsEnabled`,
  `requestNotificationPermission`, `openNotificationSettings`, `sendTestNotification`,
  `relayStatus`, `findComputers`, `connectComputer`, `forgetComputer`,
  `relayNotificationsEnabled`, `openRelayNotificationSettings`, `sendTestRelay`, `getAppIcon`,
  `getExtensions`, `openExtension`, `checkUpdates`, `installUpdate`.
- The NetStar Games WebView bridge (`window.NetStar`) methods:   `getPalette`, `getPlatforms`, `getGames`,
  `getGamesVersion`, `getGameArt`, `getGameIcon`, `getAndroidGameChoices`, `getGameApps`,
  `setGameApps`, `launchGame`, `appInfo`, `uninstall`, `toast`, `hasStorageAccess`,
  `requestStorageAccess`, `getRomFolders`, `addRomFolder`, `removeRomFolder`, `refreshGames`,
  `getEmulatorSettings`, `setPlatformEmulator`, `getIgdbSettings`, `saveIgdbSettings`,
  `getArtStatus`, `startArtLookup`, `openUrl`, `checkSelfUpdate`, `installSelfUpdate`.
- The NetStar RGSX WebView bridge (`window.NetStar`) methods: `getPalette`, `getCatalogue`,
  `getPlatformArt`, `getGames`, `chooseCatalogue`, `reloadCatalogue`, `removeCatalogue`, `download`,
  `getDownloads`, `cancelDownload`, `clearDownload`, `hasStorageAccess`, `requestStorageAccess`,
  `toast`, `openUrl`, `checkSelfUpdate`, `installSelfUpdate`.
- Push a notification from adb or another NetStar app (the notification appears only after the
  user allows notifications in Settings):

  ```sh
  adb shell am broadcast -n com.netstar.launcher/.NotificationReceiver \
    -a com.netstar.launcher.PUSH_NOTIFICATION --es title NetStar Remote --es text "Connected to your computer"
  ```

  From another app, send the `com.netstar.launcher.PUSH_NOTIFICATION` intent with
  `setPackage("com.netstar.launcher")` and the string extras `title` and `text` (or `message`).

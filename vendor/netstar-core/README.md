# NetStar Core

The shared capability behind the NetStar apps, vendored into each Electron app as one folder.
Plain CommonJS, no dependencies, no build step; every app copies it in and nothing talks to
anything at runtime.

The platform table and core map were generated from NetStar Shell's predecessor project at commit
`8163e9df1ca49e5da77eaee534a0b350e3828feb`, which is archived and therefore a fixed,
known-good snapshot. Attribution and the upstream MIT notice are in
[CREDITS.md](CREDITS.md) and [LICENSE-UPSTREAM.txt](LICENSE-UPSTREAM.txt).

## The contract

Three rules make "independent apps, intertwined capability" work:

1. **No shared runtime.** No daemon, no IPC, no "install the core first". Each app is one
   self-contained build with its own state. The one file they do share is `api.json` in the profile
   (`src/api-keys.js`): the API keys typed into the shell's Settings → Credentials. It is read as
   facts, never used to coordinate — an app that has never seen it behaves exactly as before — and it
   is the deliberate exception to "one state per app", because a key typed once has to reach every
   program that spends it.
2. **Facts come from Windows, not from a sibling app.** Two apps that need to know which emulators
   are installed both detect them from disk/registry using this code. They reach the same answer
   without ever reading each other.
3. **The shared surface is third-party config files plus the folder convention**
   (`<ROM root>/<slug>`, `<BIOS root>/<Emulator>`). Those are contracts with emulators, not between
   your programs, so several apps may write them without coordinating — provided every writer is
   idempotent (write only when the value differs).

## What is in here

```
VERSION                       core version, x.y.z — bump on any behaviour change
package.json                  name/main for `require('./vendor/netstar-core')`; no dependencies
data/platforms.json           195 platforms: slug, name, category, extensions
data/cores.json               61 platform → RetroArch core mappings
data/baseline/slugs.json      append-only slug baseline + sha256
data/schema/*.schema.json     JSON Schema for both data files
src/platforms.js              table reader, romFolder, ensureSlugFoldersExist, extension lookup
src/retroarch-cores.js        core filename lookup (name + _libretro.dll)
src/emulator-config.js        exe + argument template ({rom} substitution)
src/library.js                ROM folder walk, launcher resolution, guarded launch
src/metadata.js               box art and year: ArcadeItalia for arcade, IGDB for the rest
src/emulator-registry.js      per-app "which emulator for which platform" store
src/config-file.js            flat/INI/TOML upsert: idempotent, keeps line endings, creates dirs
src/emulator-wiring.js        detection + BIOS folders, RetroArch system_directory and XInput/kiosk
                              wiring, RetroAchievements
src/api-keys.js               the family's API keys: one file in the profile, known services only
src/index.js                  the one entry point: platforms, wiring, library, apiKeys and the rest
src/keyboard/index.html       the shared on-screen key grid: the page, its styles and its logic
src/keyboard/keyboard.css     the grid's own theme, tinted by the host's accent
src/keyboard/keyboard.js      selection, shift, caps and modifiers, handed to the host to type
src/theme/theme.css           the shell's theme: fonts, greys, accent, fills and the backdrop
src/theme/theme.js            the one theme applier: palette, secondary, dim, font and shades
src/theme/fonts/              Exo 2, Roboto, Rajdhani, Orbitron and Inter, with licences
tools/verify-core.mjs         shape checks + the append-only slug contract
tools/selftest.js             exercises the modules against the real data
tools/sync-to-app.sh          vendors this folder into an app, or checks for drift
```

`data/` is the actual contract; the modules are one reader for it. An app that only needs the
list can read the JSON directly — useful in an Electron renderer, where a `require` of the
module is less convenient.

Not yet in here (lands with the apps that need it, in this order): the Steam/Epic/GOG
scanners, then the aria2/Real-Debrid clients.

### Which emulators the wiring knows about

`src/emulator-wiring.js` also carries the launch configuration each recognized emulator gets, so a
standalone starts on the TV instead of in a window: `-fullscreen "{rom}"` for PCSX2, `-b -e "{rom}"
-C Dolphin.Display.Fullscreen=True` for Dolphin, `-nowindow "{rom}"` for MAME, `-f "{rom}"` for
melonDS, and the same for the rest of the detected set (PPSSPP, RPCS3, Cemu, xbased, Xenia, shadPS4, Azahar,
Vita3K, Supermodel, Ruffle, Visual Pinball). `wiring.launchTemplate(exePath, current)` returns the known template while the configured one is still the untouched
default, and the user's own template once they have changed it — the same rule GridShell's platform
rows used. DuckStation and RetroArch are left on the plain ROM path: both already open full screen
from their own config, and RetroArch's template is core-driven.

RetroArch is also wired to **XInput** rather than to the physical pad: `input_joypad_driver =
"xinput"` in its `retroarch.cfg`, so a RetroArch session plays from the shell's virtual Xbox pad and
a PS1 or N64 core gets the same ordinary pad an XInput game would. Beside it the wiring writes
`netstar-retroarch.cfg`, a kiosk fragment the launch points at with `--appendconfig` — no OSD or
notifications, no menu combo, no pad hotkeys, F2/F4 for save and load — so RetroArch's own config is
left alone and the fragment is rewritten whenever the wiring runs.

`src/emulator-wiring.js` detects thirty-one emulators in the usual install roots and Steam libraries
(pass `overrides` for anything installed elsewhere): RetroArch, PCSX2, DuckStation, melonDS, MAME
and Dolphin, plus RPCS3, shadPS4, Cemu, Vita3K, xbased, Xenia, Ruffle, Azahar, PPSSPP, Supermodel and
Visual Pinball.
BIOS wiring covers RetroArch (`system_directory`), PCSX2 (`[Folders] Bios`), DuckStation
(`[BIOS] SearchDirectory`), melonDS (`DS.BIOS9Path`/`BIOS7Path`/`FirmwarePath`) and MAME
(`rompath`). RetroAchievements covers RetroArch, Dolphin and PCSX2, with PCSX2's token going into
`secrets.ini` rather than `PCSX2.ini`. Dolphin, Xenia, Cemu, Azahar, Vita3K, RPCS3, Supermodel and
xbased are deliberately untouched: they need no BIOS, or their exact config key is not confirmed, and
a guessed key fails silently.

## Using it from an app

Run once, from this folder:

```bash
tools/sync-to-app.sh /c/path/to/app            # copies into vendor/netstar-core + writes CORE_VERSION
tools/sync-to-app.sh /c/path/to/app --check    # exits 1 if the app's copy differs
```

Then, in Electron's main process (or a plain Node script):

```js
const core = require('./vendor/netstar-core')

core.platforms.ensureSlugFoldersExist(romRoot)        // <romRoot>/<slug> for all 195
core.platforms.romFolder(romRoot, 'psx')              // guarded against unknown slugs
core.platforms.findByExtension('.chd')                // platforms that can use a CHD
core.retroArchCores.getCoreFileName('snes')           // 'snes9x_libretro.dll', or null

const registry = core.EmulatorRegistry.load(path.join(appData, 'emulators.json'))
registry.set('psx', duckStationExe)                   // rejects slugs not in the table
registry.save(path.join(appData, 'emulators.json'))

const found = core.wiring.detectEmulators()           // installed emulators, from disk
core.wiring.wireBios(found[0], { biosRoot, romsRoot }) // [{ file, changed }] - no-op when already set
core.wiring.applyAchievements({ username, token, emulators: found })

// The library behind a ROM grid: pass the app's own ROM root and registry, get one list back.
const library = core.library.scan({ romsRoot, registry })  // platforms with games, each with a launcher
const one = core.library.scan({ romsRoot }).platforms[0]
core.library.launch({ romsRoot, slug: one.slug, romPath: one.games[0].path, registry })
core.library.buildCommand(one.launcher, one.games[0].path)  // { emulatorPath, args }, without spawning
```

Every call is synchronous and uses `node:` built-ins only, so it works unchanged in the main
process, in a preload script and in tests. There is no transpile, bundle or install step — the
vendored folder is the source.

Each app keeps its registry at its own path under its own app-data folder. Never a shared file.

### The on-screen key grid

`src/keyboard/` is one page any program can show: the launcher's keyboard window
(`electron/keyboard.js`) is its only host today. The grid is shared; the door is each program's,
because who owns the pad and where a key goes differ per program — the launcher types system-wide
through SendInput, and a page that types into its own fields would keep its own door.

The page only knows `window.keyboard`, which the host's preload exposes:

```js
type(text)  key(vk)  combo(vk, modifiers)  close()
prefs() → { accent }  onAction(action)  onHint(nintendo)  onMode('text' | 'pin')
```

It sends `accept`, `up`, `down`, `left`, `right`, `backspace`, `space`, `shift` and `reset` as
actions, never keyboard events. A PIN field asks for the digits pad through `onMode('pin')`, and that
pad is the keypad Windows 11 shows at sign-in with a controller plugged in: a digit on every button,
no key to walk to, and the host sends `type:<digit>` for a button and `enter` for the submit. The
window is created `focusable: false` and shown inactive, so it
never takes focus: the host's own window keeps it, and its focused field receives what the grid
types. The page is drawn in the shell's own theme — `src/theme/` holds `theme.css`, `theme.js` and the
fonts — and reads its own width as the scale, so the grid looks the same in either program: the host
passes the prefs it saved, palette, secondary, dim and font, through `prefs()` and the theme applies
them exactly as it does for every shell page.

The theme moved in here beside the grid for the same reason: a window drawn in it can live in this
folder and be shown by any program. `src/keyboard/` and `src/theme/` are the core's page assets, not
modules — nothing in `src/index.js` requires them, and the shell's pages and the grid load them by
path.

### Where art and years come from

`src/metadata.js` is the one module that goes to the network, so every call is awaited:

```js
const art = await core.metadata.lookup({ game, platform, igdb: { clientId, clientSecret } })
const many = await core.metadata.enrich({ games, platform, igdb, max: 24 })  // a few at a time
```

A platform in the `Arcade` category is looked up by romset name in ArcadeItalia
(`adb.arcadeitalia.net/service_scraper.php?ajax=query_mame`), which needs no key and returns a title
snapshot, year, maker and genre. Everything else goes to IGDB, which needs a Twitch application's
client id and secret for a `client_credentials` token; without them, `lookup` returns null and the
app draws its own placeholder. Nothing is cached to disk here — an app caches where it wants.

## Versioning rules

- `VERSION` is the core version and is mirrored in `package.json` and both data files; the
  verifier fails if they disagree.
- **Adding** a platform or core mapping is a minor bump and is backward compatible.
- **Renaming or removing a slug is forbidden** — it silently moves a user's ROM folder. The
  verifier fails on any slug that disappears from `data/baseline/slugs.json`.
- After regenerating the data, the baseline must be updated *in the same commit*; that is what
  makes an accidental removal a build failure instead of a support ticket.

## Verifying

```bash
node tools/verify-core.mjs    # data shape, envelope, baseline contract
node tools/selftest.js        # the modules themselves, against the real data
```

`verify-core` checks the JSON; `selftest` checks behaviour (folder creation, slug guards, core
names, argument templates, registry round trip, tampered-table rejection). Run both before
tagging, and `--check` in each app's CI after a sync.

### The API keys

`src/api-keys.js` is the one store several programs read: `%APPDATA%\netstar-shell\api.json`, with a
service and its fields per known name (`igdb`, `realdebrid`, `retroachievements`, `github`). Only
those services and fields survive a read or a write, so a hand-edited file cannot smuggle anything
else in, and the file is never committed or shipped.

```js
const keys = core.apiKeys.get({ appDataDir })     // every service, '' for the fields not filled in
core.apiKeys.set({ igdb: { clientId, clientSecret } }, { appDataDir })
core.apiKeys.filePath({ appDataDir })             // …/netstar-shell/api.json
```

Pass the app's own `appDataDir` (Electron's `app.getPath('appData')`) so every program resolves the
same profile; an app that omits it gets the platform default for `appData`.

## Changing the data

`data/platforms.json` and `data/cores.json` are the table now: the C# program they were first copied
from is gone, so a new platform or a corrected extension is an edit of those two files by hand.

`npm run verify` checks the shape, the version and the baseline, and `npm test` exercises the modules
against the data. The baseline is append-only, so a removed slug fails the verify step: the table can
grow and be corrected, never shrink.

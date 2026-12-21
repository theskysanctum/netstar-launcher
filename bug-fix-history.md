# NetStar bug-fix history

This file records the bugs fixed across the NetStar repositories. Use it as a
reference when the Wails rewrite meets a familiar problem. Each line gives the
fix commit, the symptom, the cause and fix, and the rule the rewrite must keep.

Scope: all commits in the 16 local repositories (`netstar-launcher` at the root
plus `netstar-adapt`, `netstar-core`, `netstar-downloads`, `netstar-escapes`,
`netstar-escapes-android`, `netstar-extensions`, `netstar-hub`,
`netstar-launcher`, `netstar-netcare`, `netstar-play`, `netstar-remote`,
`netstar-rgsx`, `netstar-roms`, `netstar-setup`, `netstar-store`). Commits whose
messages use keep, stop, never, handle or avoid are included when they changed
behavior, not only commits whose message says "fix".

How to read an entry: **Symptom** is what went wrong. **Cause and fix** is why it
went wrong and what the commit changed. **Rule** is what the Wails rewrite must
do. Dates are the commit dates.

---

## Window and focus

| Date | Commit | Repo | Symptom | Cause and fix | Rule |
| --- | --- | --- | --- | --- | --- |
| 2026-11-28 | `8d9f1db` | root | Launcher was focused in the browser sense but not the Windows foreground window, so typing and keys went elsewhere. | Made the launcher the real foreground window. | A window that takes keys must be the true OS foreground window, not only focused in the web view. |
| 2026-11-28 | `c8ebe77` | root | NetStar's own windows and the wallpaper were treated as fullscreen apps, so the shell stepped aside for itself. | Excluded own processes from the fullscreen check. | Window checks must exclude the app's own windows and desktop surfaces. |
| 2026-11-28 | `38961f5` | root | The bar's strip showed through and darkened the launcher's scrim. | Left the reserved strip out of the scrim. | Fixed system bars and overlays must not overlap each other. |
| 2026-11-29 | `817013c` | root | A window that was up but not fullscreen was left down; a put-away window was brought up. | Corrected the state check for putting a window back. | Restore only windows that should be restored; check state before acting. |
| 2026-11-29 | `8a70bc2` | root | The notification list lost its focus position. | Kept the list and focus where they were. | Do not reset focus when a panel refreshes. |
| 2026-11-29 | `a882578` | root | The window watch reacted to dialogs owned by another window. | Kept the watch out of other windows' dialogs. | Scope window events to the owning window. |
| 2026-11-29 | `af5f921` | root | Overlay windows appeared in the corner instead of where they belong. | Placed overlays at the correct position. | Position overlays from the real parent window, not the screen origin. |
| 2026-11-30 | `4c92b23` | root | Panel was behind the game even after asking for focus. | Brought the panel to the front instead of only requesting focus. | To show a panel above another app, raise it; focus alone is not enough. |
| 2026-11-30 | `60b90cc` | root | Focus handoff between launcher, panel and game took different paths and left the wrong window in front. | Made foreground handoff go through one path in both directions. | Keep one foreground transfer function with an explicit owner. |
| 2026-11-30 | `5634451` | root | The game did not get focus back when the panel closed. | Returned focus to the game on panel close. | Always return focus to the previous owner when a panel closes. |
| 2026-11-30 | `688b929` | root | "A pad owner is in front" was true for the frontend window too, so the launcher stepped aside for itself. | Meant the frontend's own window by that phrase and excluded it. | Compare the foreground owner against the app's own window handles. |
| 2026-11-30 | `de3032d` | root | The frontend behind the panel kept taking the pad. | Told the frontend to stop reading the pad while a panel is up. | One input owner at a time; background surfaces must not read input. |
| 2026-11-30 | `6292fb1` | root | Play kept reading the pad while the launcher's panel was up. | Notified Play that the panel is open. | Broadcast an explicit "panel open" state to sibling readers. |
| 2026-11-30 | `d6db624` | root | Game did not receive its input back after the panel closed (duplicate of the focus handback on the panel branch). | Handed the game its focus back when the panel closes. | Closing any overlay restores the previous input owner. |
| 2026-11-30 | `7bfdcad` | root | The popup menu closed on the same button press that opened it. | Ignored the opening press until release. | Swallow the press that opens a menu; act on the next press. |
| 2026-11-30 | `0f6a2fe` | root | Exit game skipped confirmation; state rows were missing. | Added state rows and sent Exit game through dialogs. | Destructive game actions always go through a dialog. |
| 2026-11-30 | `2670b44` | root | The popup menu did not use the shell theme. | Applied the theme to the popup menu. | Every surface, including native popups, reads the shared theme. |
| 2026-11-29 | `d62197e` | root | The desktop's right-click menu appeared while the bar ran. | Removed it when the bar takes over the desktop. | Do not leave OS default menus active in shell mode. |
| 2026-11-29 | `c548ddf` | root | Launcher could be left in a bad state through logoff, shutdown or sleep. | Made it safe through those session events. | Handle session end and restore OS changes before exit. |
| 2026-11-30 | `28aa201` | root | The window helper queued requests and a click rebuilt the bar every time. | Answered queued requests at once and stopped rebuilding on click. | Do not rebuild UI on every event; answer helper calls promptly and in order. |
| 2026-11-30 | `a1a2308` | root | A click on the bar undid its own minimize. | Separated the click from the minimize state. | Guard against events caused by your own state change. |
| 2026-12-11 | `7b7944f` | root | The bar strip bounced when shown. | Set the bar frame right before showing it. | Measure and place a window before it becomes visible. |
| 2026-12-03 | `0f425aa` | root | The bar stayed away after a game ended. | Put the bar back on the bottom edge when a game ends. | Restore the shell state when a fullscreen game exits. |
| 2026-12-11 | `885d1da` | root | The launcher waited to change view after the controller disconnected. | Dropped back to the desktop as soon as the controller left. | React to controller disconnect immediately. |
| 2026-12-03 | `09d986c` | root | The Guide button press leaked into the virtual pad. | Kept the Guide press out of the virtual pad. | Reserve system buttons for the shell; never forward them to the virtual pad. |
| 2026-12-11 | `b89c390` | root | Power and Add menus opened below the bottom bar and looked dead. | Opened them upward in that layout. | Check menu space and flip the menu direction near a screen edge. |
| 2026-12-10 | `93ab021` | root | Focus moved outside the pause card's list. | Kept the focused row inside the list. | Focus must stay inside a modal list. |
| 2026-12-11 | `a0f05a0` | root | Cursor races and guide card sizing were untested. | Kept the card at TV scale and added a cursor-race test. | Put timing-sensitive input rules behind tests. |
| 2026-11-29 | `0ee6edc` | root | The on-screen keyboard closed the window it was opened from. | Fixed the focus-loss close path. | A helper window must never close its owner. |
| 2026-11-30 | `688b929` | root | Own frontend window mistaken for an external game. | See above. | See above. |
| 2026-12-11 | `bc067c0` | root | Tabs were cut off on a narrow window. | Wrapped the tabs and let Node 22 find tests. | Tabs wrap; do not clip on small widths. |

---

## Pad, pointer and keyboard

| Date | Commit | Repo | Symptom | Cause and fix | Rule |
| --- | --- | --- | --- | --- | --- |
| 2026-11-29 | `700ae44` | root | A pad lost its saved light colour when it reconnected. | Reapplied the saved colour on connect. | Per-pad state is keyed by pad identity and restored on connect. |
| 2026-11-29 | `c5dd1c1` | root | Same light-colour loss on reconnect (later branch copy). | Same as `700ae44`. | Same. |
| 2026-11-29 | `01c6270` | root | DualSense light changes sometimes did not take effect. | Released the LEDs before every change. | Clear the previous output report before writing a new LED state. |
| 2026-11-29 | `d9c1ec0` | root | DualSense light wrote to the wrong bytes. | Wrote at the offset the device reads. | Check the report layout against the real device, not a guess. |
| 2026-11-29 | `e492fb6` | root | Player dots and light colour fought in one report. | Sent player dots in their own output frame. | Keep separate HID features in separate frames. |
| 2026-11-29 | `dc2c76f` | root | Trigger presets did not engage. | Gave each trigger its own preset that activates. | Verify each effect on hardware; separate left and right state. |
| 2026-11-30 | `e38d065` | root | Re-lit colour did not reach the pad. | Wrote it straight to the pad. | Write state to the device when it changes. |
| 2026-11-30 | `4b3b459` | root | Saved lights were lost once a game opened and claimed the pad. | Wrote the saved lights again after the game opened. | Reapply device state after another owner takes and releases it. |
| 2026-11-30 | `7f44433` | root | Same saved-lights loss (later copy). | Same as `4b3b459`. | Same. |
| 2026-11-30 | `d30e2bb` | root | The virtual pad was unplugged from a game that plays through it. | Never took the pad from a game that uses it. | Pad ownership transitions are explicit; never steal from a forwarding game. |
| 2026-11-30 | `e2a7118` | root | Same bug on the final branch. | Same fix as `d30e2bb`. | Same. |
| 2026-11-30 | `2cfc284` | root | RetroArch lost the virtual pad because it is read through XInput. | Kept the virtual pad plugged in for RetroArch. | RetroArch always uses the virtual pad; do not detach it. |
| 2026-11-30 | `baf8dc1` | root | Same RetroArch pad bug on the final branch. | Same fix as `2cfc284`. | Same. |
| 2026-11-30 | `27c9941` | root | Controller bridge was assumed connected at startup. | Start unplugged and report where the pad landed. | Begin with no virtual pad; attach only when a real pad is forwarded. |
| 2026-11-30 | `c563cf1` | root | Same startup bridge bug on another branch. | Same fix as `27c9941`. | Same. |
| 2026-11-30 | `b320053` | root | The bridge's pad lookup could block or hang. | Asked port 1 for the pad and pinned it with a test. | Use bounded timeout probes; never block the shell on a device query. |
| 2026-11-30 | `b88bcbd` | root | Stick click went to the launcher while a game was in front. | Left stick click to the game in front. | System gestures must yield to a game in the foreground. |
| 2026-12-03 | `3d81986` | root | A deleted game still held its pad guard. | Released the guard on delete. | Deleting an entry releases every resource it held. |
| 2026-11-30 | `bfad354` | root | Pad guard stayed after a game stopped asking for it. | Dropped the saved guard when the switch was turned off. | Guard state follows the current setting, not only past saves. |
| 2026-11-30 | `64ee52c` | root | The launcher forgot which games ask for the pad guard. | Remembered guarded games. | Persist per-game guard requests. |
| 2026-11-29 | `9726c66` | root | The launcher pad stayed active for Play, emulators and guarded games. | Let it stand down for those. | Route all "game in front" cases through one pad-owner decision. |
| 2026-11-29 | `8cecdae` | root | Same pad stand-down bug (branch copy). | Same as `9726c66`. | Same. |
| 2026-12-11 | `b320053` | root | Test now covers the pad block. | Added regression test. | Keep a test for device query timeouts. |
| 2026-11-29 | `1c1414a` | root | Two pointers were drawn at once (OS and shell). | Left the pointer to Windows. | Only one cursor renderer may be active. |
| 2026-11-28 | `04bc09b` | root | Text cursor line did not align with the pointer dot. | Centered the line on the dot. | Align custom cursors on the same hotspot. |
| 2026-11-28 | `ddb611e` | root | Pointer dot rendered too small. | Filled the cursor image so it draws at 32px. | Test cursor images at real pixel sizes. |
| 2026-11-28 | `06151ef` | root | Dot breathe animation had wrong sizes. | Set the cycle between 32px and 22px. | Keep animation values in one place. |
| 2026-11-30 | `6d717c5` then reverted `fe67f99` | root | Hiding the pointer over games broke pointer behavior. | Reverted the change. | Do not hide the OS pointer globally; pause only the shell pointer. |
| 2026-12-11 | `85c4474` | root | On-screen keyboard was awkward on a controller. | Rebuilt it with predictive list, L2/R2 sizing, d-pad into list. | Keyboard navigation must cover every control and the suggestion list. |
| 2026-11-29 | `ed697c1`, `3b34c70` | root | Keyboard opened with Select+Y, hard to reach. | Moved it to L3. | Use a single, documented controller shortcut. |
| 2026-12-02 | `a0f05a0` | root | Cursor races in guide card. | Tested races and fixed. | Add a repeatable test for pointer timing. |
| 2026-11-29 | `1c09e86` | root | Pointer clicks and chips were mapped to wrong controller parts. | Face buttons click; triggers step chips. | Define controller mapping once and reuse it everywhere. |
| 2026-11-29 | `a5451e9` | root | Branch copy of the same mapping fix. | Same as `1c09e86`. | Same. |
| 2026-11-29 | `a0f05a0` | root | Guide card could twitch or clip. | Made it a couch surface with no twitch or clipping. | Test overlays at TV scale with controller input. |
| 2026-12-02 | `62681c5` | root | The guide card could not be reached without a controller. | Made it reachable by keyboard/mouse too. | Every controller surface has a mouse/keyboard path. |
| 2026-12-02 | `b70c4be` | root | Play opened with no controller. | Kept Play from opening without a controller. | Check input availability before opening a controller-only screen. |
| 2026-11-30 | `d9465fc` | root | Phone pairing was lost after the page was renamed. | Kept pairing when the page took the new name. | Pairing keys must survive renames; keep old IDs readable. |
| 2026-11-30 | `0f8f221` | root | Same pairing loss (branch copy). | Same as `d9465fc`. | Same. |

---

## Store, settings and migrations

| Date | Commit | Repo | Symptom | Cause and fix | Rule |
| --- | --- | --- | --- | --- | --- |
| 2026-12-16 | `b7a15a3` | root | Rename to NetStar Launcher could have lost the old profile. | Kept the old profile folder so existing settings still load. | Read old profile paths and keys on first run; never orphan saved data. |
| 2026-11-28 | `e16d8fa` | root | Downloads had its own copy of the games folder; changing it in one app did not update the family. | Reads and writes the shell's shared settings; old `romsRoot` carried over. | One shared settings file for all NetStar programs, with old-key migration. |
| 2026-11-28 | `b5ac80e` | root | Finished downloads always went to the games folder even when a drive pool existed; paths `C:/pool` and `C:\pool` compared unequal. | Picks the pool per job; compares resolved paths. | Use resolved absolute paths for comparisons; keep per-job destination. |
| 2026-11-28 | `acc74bf` | store | Store used its own install and games folders. | Uses the family's shared settings; old roots are carried over. | Same shared settings file; migrate old keys. |
| 2026-11-28 | `80e89cb` | roms | ROM library only knew its own folders. | Reads the shared games folder and all pools; starts a ROM against its own root. | Every program reads the same roots; remember which root a file came from. |
| 2026-11-28 | `e16d8fa` | downloads | First-run migration of `romsRoot`. | Carried saved root to shared file. | Migrations run once and are idempotent. |
| 2026-11-30 | `d0100fb` | root | API keys lived in separate stores. | Edit all family keys in one place. | One API key store makes cross-program access one code path. |
| 2026-11-30 | `2be3cca` | core | Same key split in the core. | One store for every program's API keys. | Same. |
| 2026-12-11 | `421b8f4` | root | A second copy of the site icon cache wasted about 46 MB. | Removed the copy; an unreadable cache is rebuilt. | Keep one cache; write whole files; rebuild corrupt caches. |
| 2026-11-29 | `43c?` (see `0f8f221`) | root | Phone pairing lost on page rename. | Kept old pairing entries readable. | Stable IDs across renames. |
| 2026-12-17 | `7c2137c` | root | Added apps were listed in insertion order. | Sort added apps and entries alphabetically in both launchers. | Sort lists consistently at read time. |
| 2026-11-30 | `0f8f221` | root | Pairing dropped after page rename. | Keep old entry. | Migration reader for stored IDs. |
| 2026-11-28 | see `main.js` comment | root | Old `netstar-shell` profile folder must remain. | Profile folder kept after rename. | Same. |

---

## Phone server and network

| Date | Commit | Repo | Symptom | Cause and fix | Rule |
| --- | --- | --- | --- | --- | --- |
| 2026-11-29 | `f4ac0ba` | root | One phone message could freeze the shell; computer-only mode was unexplained. | Handled messages with isolation and said plainly when the server serves only this computer. | Network work runs off the UI thread with timeouts; report the real bind address. |
| 2026-11-28 | `e2dc7a9` | root | QR pairing code kept pointing at an old LAN address after a lease change or network switch. | Re-read the LAN address every 15 seconds and redraw the code. | Refresh displayed network addresses on a timer; never cache them forever. |
| 2026-11-28 | `0a109c7` | root | Phones that cannot scan a QR had no way to type the download address. | Show the download address under the QR with a Copy button. | Every QR has a readable text fallback. |
| 2026-11-28 | `54c52aa` | root | QR pointed at a local APK that was never built. | Download wrapper from its own repo's newest release. | Point at a real published asset; verify it exists. |
| 2026-11-28 | `12ac061` | root | Borderless fullscreen games were disturbed by the watch. | Left fullscreen games alone from the window watch. | Window watch must ignore fullscreen apps. |
| 2026-11-30 | `af6b8e7` | root | NetConnect page only worked inside the shell. | Let it run without the shell. | Keep the server standalone-capable with the same file roots. |
| 2026-12-12 | `22745df` | root | Phone had to be told the computer's address. | Added UDP discovery so the phone finds it. | Discovery is best-effort; typed address remains as fallback. |
| 2026-11-28 | `12ac061` | root | Fullscreen games and pairing. | See above. | See above. |
| 2026-11-11 | `7dc39f7` | netcare | Back and Home buttons acted wrongly when SkyCare was the home app. | Fixed the Android home-app handling. | Handle the home-app role explicitly. |
| 2026-11-10 | `6e80696` | netcare | Apps card under More was broken; app list retried in a loop. | Fixed card and stopped infinite retry. | Retry with a limit and backoff; show failure. |
| 2026-11-28 | `0b9eea1` | remote | Phone notifications stopped when the activity was closed or reclaimed. | Moved relay to a background listener. | Do not depend on a WebView staying alive for background work. |

---

## Updates and signing

| Date | Commit | Repo | Symptom | Cause and fix | Rule |
| --- | --- | --- | --- | --- | --- |
| 2026-12-09 | `8ec2504` | root | Update helper showed a console window. | Started the helper with no window on screen. | Update helpers run hidden. |
| 2026-12-09 | `51e4b90` | root | A missing helper could stop the launcher. | Kept the launcher running when the helper is missing. | Never quit until the helper is confirmed up. |
| 2026-12-09 | `b70994a` | root | Update helper died when the launcher exited. | Started it detached so it survives the launcher close. | The installer process must outlive the app it replaces. |
| 2026-12-18 | `e874677` | root | Updater could not handle a change of Android signing key. | Detects a different signer and tells the user to uninstall and reinstall. | Check signer identity before offering an update; explain a key change in plain words. |
| 2026-12-18 | `45a0a4d` | root | Wallpaper ghosting on Android. | Fixed the ghosting path and released rc16. | Test overlays and wallpapers on real Android before release. |
| 2026-12-18 | `39e1c3e`, `c30304b` | root | Android builds were debug-signed / signing not enforced. | Release key required for every build; no debug fallback. | No debug-sign fallback anywhere; fail loudly when signing material is missing. |
| 2026-12-18 | `f656f09` | escapes-android | Debug fallback could sign Escapes. | Release key required for every build. | Same. |
| 2026-12-18 | `55de210` | adapt | Adapt allowed debug signing. | Release signing required for every build task. | Same. |
| 2026-12-18 | `ef59d23` | remote | Remote needed a release-signed build. | Signed with release key. | Same. |
| 2026-12-11 | `4df4de2` | root | Installer only built on some branches. | Build on nightly/staging too; only stable publishes. | Branch checks compile without publishing. |
| 2026-12-11 | `42d0944` | root | Installer watched the old branch after rename. | Watch `stable`. | Branch names live in one place. |
| 2026-11-28 | `60b4267` | root | Releases piled up and a sibling token fallback was unneeded. | Only newest three build releases kept; removed fallback. | Keep a bounded number of update artifacts; no unnecessary tokens. |
| 2026-11-28 | `c42cbfc` | root | PRs had a required check that never ran. | Run installer build on PRs too, publish only from main. | Required checks must run on every event that gates them. |
| 2026-11-28 | `7e9cd2b` | root | Workflow Node 20 warnings. | Moved actions to Node 24 releases. | Keep CI runtimes current. |
| 2026-12-09 | `bc067c0` | root | Node 22 could not find tests. | Fixed test discovery. | Pin test commands so CI matches local. |
| 2026-12-17 | `2837f70` | root | Legacy Adapter package could not update. | Handled legacy package update path. | Support old package IDs during a migration window. |
| 2026-12-17 | `38a7efa` | root | Launcher opened only one Adapt package name. | Opens either package name. | Keep an alias list for renamed packages. |
| 2026-12-17 | `e428ad4` | root | Saved Android app list could list removed apps. | Checks saved list against phone packages. | Validate saved references on load. |
| 2026-11-11 | `7dc39f7` | netcare | Back/Home broken as home app. | See phone section. | Same. |
| 2026-11-11 | `76770e4` | netcare | Release build missed Cordova plugin Gradle files. | Use `cap sync` before build. | Clean builds must run sync steps. |
| 2026-11-11 | `6fbdcf9` | netcare | CI could not read Capacitor config. | Added TypeScript dev dependency. | Declare every tool CI needs. |

---

## Layout, theme and UI

| Date | Commit | Repo | Symptom | Cause and fix | Rule |
| --- | --- | --- | --- | --- | --- |
| 2026-12-12 | `e41cfe6` | root | Launcher could open on the Adult shelf. | Never open on Adult. | Start on a safe shelf; lock is enforced at startup. |
| 2026-12-10 | `2c07618` | root | Launcher opened on Adult when locked and PIN card stayed after hide. | Opens on Entertainment when Adult is locked; closes PIN card on hide. | Locked shelf is skipped on open and dialogs close with the launcher. |
| 2026-12-12 | `7c126b7` | root | Start 7 menu opened a kind on the Adult chip. | Opens the kind on its first safe chip. | Default selections skip locked content. |
| 2026-12-12 | `a7e42a6` | root | PIN pad buttons lacked digits. | Gave every button a digit. | Every button has a visible label. |
| 2026-12-12 | `bff47fc` | root | A menu row's mark spilled out of the row. | Kept the mark inside. | Test long labels and marks inside fixed-height rows. |
| 2026-12-12 | `04243a6`, `4f888be` | root | Edit and remove pads sat outside the row or in the wrong corner. | Fitted them inside the row in one corner. | Actions belong inside their card bounds. |
| 2026-12-12 | `30420b9` | root | Wi-Fi and Bluetooth switches broke as pills. | Kept them as pills. | Shared control styles come from one component. |
| 2026-12-12 | `c97ddb7`, `b60eeb6`, `d148975` | root | Search well overlapped the controller strip or system keys; results lacked spacing. | Placed it clear of fixed strips with room below. | Reserve fixed headers in layout; never overlap controls. |
| 2026-12-12 | `fa6b353`, `e5e0cf6`, `41dbdd9` | root | Controller strip and system keys drifted; strip too small on TV. | Top-aligned and sized for TV. | Use one header grid; scale type with UI scale. |
| 2026-12-12 | `b76ae9a` | root | Section name showed during console search. | Hid it during search. | Hide headings that do not apply to results. |
| 2026-12-12 | `0140f09` | root | Search result name was missing under the pressed plate. | Put the name at the bottom. | Focused item shows its label. |
| 2026-12-11 | `76347b0` | root | Row title stopped sliding while pointer moved. | Kept it sliding. | Hover state must follow pointer within a row. |
| 2026-12-10 | `b25b800` | root | Console shelves were not a clean 6 by 4 grid. | Drew named six by four grid. | Fixed grid with visible section name. |
| 2026-12-11 | `3ee496b` | root | Old Grid/List view styles were left behind. | Removed dead rules and labels. | Delete retired view code with the view. |
| 2026-12-03 | `035f0f9` | root | Start 7 menu kept a kind when the launcher returned. | Reset to its five kinds on return. | Reset transient navigation on re-open. |
| 2026-12-10 | `069ee03` | root | Recent row appeared in Retro view. | Removed it there. | Per-view rows follow the view rules. |
| 2026-11-29 | `3e11b12` | root | Theme picker was too tall (16 rows). | Fit it to eight rows. | Large lists scroll within fixed bounds. |
| 2026-12-02 | `9713f8b` | root | Motion ran with reduced-motion setting. | Held highlight still when reduced motion is on. | Respect reduced motion everywhere. |
| 2026-11-29 | `6a7d2c0`, `453abc5` | root | MUBI mark failed to load as an image. | Replaced with a black square and white mark. | Always have a drawn fallback; verify every bundled logo loads. |
| 2026-11-29 | `57820d4` | root | EA icon was a stretched bitmap. | Drew EA tile from a vector. | Use vectors for logos where possible. |
| 2026-11-29 | `ad281b2` | root | Ubisoft mark was dark on dark tile. | Made it white. | Check logo contrast on the tile background. |
| 2026-11-27 | `582154a` | root | Built-in Web sites were not alphabetical. | Sorted them A to Z. | Sort built-in lists at build or load. |
| 2026-11-30 | `b89c390` | root | Menus opened off-screen. | Flipped direction near edge. | See window section. |
| 2026-12-13 | `b008922`, `91845eb` | root | Site icons were blurry or cached at low quality. | High-resolution icon folder; reject icons too small to draw. | Fetch sharp icons once; keep fallbacks. |
| 2026-12-11 | `421b8f4` | root | Duplicate icon cache wasted space. | Removed extra copy. | One cache writer. |
| 2026-12-11 | `a26ca8d` then reverted `7e9ba06` | root | Forcing 32px icons changed source data. | Reverted; draw at CSS size from original art. | Store originals; size in the view. |
| 2026-12-13 | `20c4bfe` | root | Adult shelf depended on the proxy path. | Kept Adult shelf by list rather than proxy. | UI visibility must not depend on a system integration. |
| 2026-12-12 | `9a8a30b`, `60498d5` | root, core | Docs and core still named the retired NetShell Play. | Removed stale names. | No dead feature names in docs or code. |
| 2026-11-30 | `2015d8f` | root | Installer text described a removed chip. | Removed the text. | Keep installer copy in step with UI. |
| 2026-12-12 | `429c469` | escapes | Windows drew a hairline around dark windows. | Fixed the border drawing. | Dark borderless windows need a clean edge on Windows. |
| 2026-11-10 | `455fd6f` | netcare | Text size change jumped the scroll. | Kept scroll position steady. | Re-anchor scroll position on layout changes. |
| 2026-11-10 | `fb56e2b` | netcare | Add buttons were squeezed. | Fixed sizing and paginated inventory. | Test long labels in flex rows. |
| 2026-12-15 | `0f5933b` | launcher-old | "Remove from home" pinned update failed. | Fixed removal update path. | Removing an item updates its saved list once. |
| 2026-12-15 | `53e3284` | launcher-old | Tile icons did not follow theme colour. | Applied the accent to tile icons. | Theme applies to every icon surface. |
| 2026-12-15 | `f74e792` | launcher-old | Theme rewrite dropped exact HTML/theme files. | Restored them. | Keep the source of truth in git; avoid generated drift. |
| 2026-12-15 | `871c9e0` | launcher-old | Corrupt zip downloads stayed broken. | Verify downloads and retry corrupt zips. | Check downloaded archives before use; retry once, then report. |
| 2026-12-15 | `45eecd9`, `a015425` | launcher-old | WebView assets missing from Windows setup. | Packed them in the build. | Verify assets exist in the packaged output. |
| 2026-11-30 | `a0f05a0` | root | Guide card twitch/clipping. | See pad section. | Same. |
| 2026-12-11 | `3d01ea1` | root | Escapes panel could open by itself. | Opens the panel only from its tile. | A sibling program's UI opens only on explicit user action. |

---

## Media and audio

| Date | Commit | Repo | Symptom | Cause and fix | Rule |
| --- | --- | --- | --- | --- | --- |
| 2026-12-12 | `abe3044` | escapes | Wallpaper audio stopped hearing the PC after the panel closed. | Kept the audio meter listening after close. | Audio listeners must outlive their settings panel. |
| 2026-12-12 | `1b18f68` | escapes | Audio meter did not start on first Enable audio press. | Started the meter on that press. | Start capture on the first user enable. |
| 2026-12-12 | `38da24f` | escapes | Changing wallpaper settings lost its pictures. | Kept the pictures when settings change. | Do not clear the active asset when settings change. |
| 2026-12-12 | `2477f38` | escapes | Missing wallpaper failed silently. | Says what is missing when a wallpaper cannot be shown. | Show the real reason when media cannot load. |
| 2026-12-12 | `59e7ce4` | escapes | Some drawn scenes looked weak. | Sharpened and fixed weak scenes. | Test visual scenes on target displays. |
| 2026-12-15 | `d80855f` | escapes-android | Video started before the player was ready. | Start video only after MediaPlayer is prepared. | Wait for the media callback before starting playback. |
| 2026-12-15 | `8960bad` | escapes-android | WebView kept running while the app was paused. | Pause/resume WebView with the activity. | Tie WebView and media lifecycles to the activity. |
| 2026-11-30 | `ba6d307` | core | Keyboard/media keys were duplicated in callers. | Moved media keys and key grid into the core. | Shared key handling lives in one module. |
| 2026-12-12 | `ecfd42b` | escapes | 35 wallpapers did not react to sound; 18 did not show what is playing. | Wired the sound lists and now-playing data. | Keep feature lists derived from one catalog. |
| 2026-12-12 | `7370bfb` | escapes | Sound lists could drift from the catalog. | Tagged catalog and kept lists in step. | Generate dependent lists from the catalog. |

---

## Wi-Fi, Bluetooth, display and power

| Date | Commit | Repo | Symptom | Cause and fix | Rule |
| --- | --- | --- | --- | --- | --- |
| 2026-11-28 | `17b82db` | root | Bluetooth radio switch did not work. | Read device radio states correctly (0 on, 1 software-off, 2/3/6 hardware-off); stopped treating the classic handle as proof of hardware; awaited status after switch. | Model OS radio states exactly and await state confirmation. |
| 2026-11-29 | `30420b9` | root | Wi-Fi/Bluetooth switches broke visually. | Kept pill styles. | Shared switch component. |
| 2026-12-13 | `8ce9b12` | root | Bar strip was not reserved in the work area. | Reserved the strip while the bar is up. | Reserve space before placing windows. |
| 2026-11-28 | `38961f5` | root | Bar strip darkened scrim. | Excluded strip from scrim. | Same header reservation rule. |
| 2026-12-13 | `ea03792` | root | Site/README claimed wrong system requirements. | Stated Windows 11 only and 8 GB memory. | Keep requirements honest and in step with code. |
| 2026-11-28 | `291953b` | root | Launcher background could go fully black, losing tile contrast. | Limited dim range 60–90%. | Clamp visual settings to a usable range. |
| 2026-11-29 | `c548ddf` | root | Shell unsafe on logoff/shutdown/sleep. | Handled session events. | Restore OS state on session end. |
| 2026-11-28 | `c8ebe77` | root | Wallpaper counted as fullscreen app. | Excluded wallpaper and own windows. | Exclude desktop surfaces from fullscreen check. |
| 2026-11-30 | `f4ac0ba` | root | Phone message froze shell; binding on loopback only was unexplained. | Isolated network work and explained local-only bind. | Bound and report where a server actually listens. |
| 2026-11-28 | `817013c` | root | Window restore state wrong. | See window section. | Same. |
| 2026-11-29 | `16bce70`, `027e787` | root | Scanned games' edit dialog showed fields they cannot change. | Left only what can be changed. | Disable fields that do not apply instead of showing them active. |

---

## Adult, PIN and proxy

| Date | Commit | Repo | Symptom | Cause and fix | Rule |
| --- | --- | --- | --- | --- | --- |
| 2026-12-12 | `1276303` | root | Adult hosts were reachable in Brave without PIN. | Brave proxy opened and closed by PIN. | Filtering that depends on OS proxy must fail closed and be explained. |
| 2026-12-12 | `2cd792d` | root | Gambling could be opened without PIN. | Held gambling behind PIN with community list. | Every blocked category uses one lock path. |
| 2026-12-12 | `20c4bfe` | root | Adult shelf visibility depended on proxy state. | Kept shelf rule separate from proxy. | UI rules must not depend on a system integration. |
| 2026-12-12 | `e41cfe6`, `2c07618` | root | Launcher could open on Adult when locked. | Start on a safe shelf; close PIN card on hide. | Lock is checked at open and at render. |
| 2026-12-12 | `0b8ad8b`, `6a2c908` | root | Dead adult/site entries stayed in lists. | Dropped entries that answer nowhere and fixed counts. | Validate catalog entries and derive counts. |
| 2026-11-28 | `ba981e4` | root | Parental switch label was unclear. | Renamed to match what it does. | Label reflects the action. |
| 2026-11-28 | `8a70bc2` | root | Notification list lost focus. | See window section. | Same. |

---

## Programs, emulators and files

| Date | Commit | Repo | Symptom | Cause and fix | Rule |
| --- | --- | --- | --- | --- | --- |
| 2026-11-30 | `928285e` | core | NES started on the wrong emulator. | Start NES on Nestopia. | Platform defaults come from one table with a test. |
| 2026-11-30 | `61f8020` | core | MAME, Xenia and RPCS3 used drivers that cannot see a DualSense. | Moved them to drivers that can. | Test controller visibility with the real pad type. |
| 2026-11-30 | `c14ea35` | core | RetroArch used its shipped XInput driver incorrectly. | Wired RetroArch to XInput through the virtual pad. | RetroArch always uses the virtual Xbox pad. |
| 2026-11-30 | `2fcdf30` | core | Select+Start was bound inside kiosk and clashed. | Left Select+Start to the launcher menu. | One owner for each controller shortcut. |
| 2026-11-30 | `b76cfe6` | core | Launch did not return the emulator PID. | Returned the PID from a launch. | Track every launched process by PID. |
| 2026-11-30 | `9635916`, `82b2d83` | core | RPCS3 named the wrong pad; Cemu lacked its SDL profile. | Write the connected pad's name; give Cemu its profile. | Pass the real connected device identity into config writers. |
| 2026-11-29 | `7307853` | play | Shelf moved under the pad and was hard to read at ten feet. | Made it readable and stopped movement. | Fix focus while nav repeats; size for TV. |
| 2026-11-29 | `1f77bab` | play | Selection jumped through the whole list. | Moves between rows, not through list. | Define 2D focus movement for shelves. |
| 2026-11-30 | `b700a49` | play | Back on the shelf closed Play. | Back no longer exits from shelf. | Back goes up one level, never exits the app from root unless documented. |
| 2026-11-30 | `44067a7` | play | Several ways to exit Play. | Only start menu Exit leaves. | One documented exit action. |
| 2026-11-30 | `97133f6` | play | Frontend did not return to fullscreen after a session. | Restored fullscreen when session ends. | Restore fullscreen state after a game closes. |
| 2026-11-30 | `49a94bc` | play | Frontend stayed active while a game ran. | Steps frontend aside while game runs. | Explicit active/stepped-aside state for game sessions. |
| 2026-11-29 | `c62fd5e` | play | koffi shipped though only needed for SDL fallback. | Load koffi only when needed. | Lazy-load native libraries; do not require them for normal path. |
| 2026-11-29 | `e920712` | play | Core names did not match Batocera buildbot names. | Matched names. | Keep core name mapping in one table. |
| 2026-11-29 | `277?` | root | See `e920712`. | Same. | Same. |
| 2026-11-28 | `32565c5` | downloads | Failed/paused transfers gave poor errors; queue state wrong. | Retries twice, explains in words, reads aria2 waiting list, shows aria2 error text. | Show the backend's real error; retry with a limit. |
| 2026-11-28 | `bebfb05` | downloads | Auto-routed jobs lost their platform slug and showed "http". | Stores the slug on the job. | Record routing result on the job at creation. |
| 2026-11-28 | `e9a058b` | downloads | Fresh copy had no aria2c; job folder could not change. | Ship aria2c; allow folder change before start. | Check required helper binaries at startup; verify their presence. |
| 2026-11-28 | `b5ac80e` | downloads | Finished files ignored the selected pool. | Files to chosen pool, falls back to games folder. | Keep destination on job; re-check pool exists when filing. |
| 2026-11-27 | `daa399d` | downloads | Refused add reported "Added to the queue". | Show job error. | Never report success after a failed add. |
| 2026-11-27 | `8a8abc6` | downloads | Unrestrict failure still queued job. | Fail job when unrestricting fails. | Stop the job when a required step fails. |
| 2026-11-29 | `cd0f63c` | downloads | Downloads still filed ROMs after role change. | Stopped filing ROMs. | Remove behavior with its feature. |
| 2026-11-29 | `3aba070` | store | Removing a program left its app data. | Takes app data with it. | Uninstall removes program plus app data. |
| 2026-11-30 | `3297b56` | store | Installers needing rights failed. | Runs installers that need rights with the right path. | Request elevation only where required and explain it. |
| 2026-11-29 | `64179b4` | store | RetroArch cores had to be installed separately. | Install cores with RetroArch. | Group dependent install steps with their owner program. |
| 2026-11-30 | `562c2e6` | store | GitHub token came from its own store. | Reads token from family API store. | Shared key store. |
| 2026-11-28 | `acc74bf` | store | Store used its own roots. | Shared settings with migration. | Same as store/settings section. |
| 2026-12-12 | `1bf3aef` | rgsx | Torrent row used wrong file and left files after cancel. | Keep row to its file; clean up on cancel. | Own each job's temp files and clean them on cancel. |
| 2026-12-12 | `fe087b6` | rgsx | Failed rows unexplained; `.part` files leaked; no retry. | Show error, hide `.part`, allow retry. | Clean partial files; explain failure; allow retry. |
| 2026-12-12 | `985e5af` | rgsx | Magnet cancels left the follow-up job. | Follow magnet to real download and cancel both jobs. | Cancel cancels the whole job chain. |
| 2026-12-12 | `cf307ce`, `a28511f` | rgsx | Torrent with no peers looked like a hang. | Warn when no peer answers. | Detect stalled transfers and say so. |
| 2026-12-12 | `978970a` | rgsx | Catalogue could be read over the web. | Read from local folder only. | Read local catalogue; do not silently fall back to web. |
| 2026-11-29 | `3ad3813` | rgsx | Opening a platform did not show its games. | Replaced grid with games. | Navigation state is explicit per level. |
| 2026-12-12 | `d50faf4` | extensions | ISO job failed with real xorriso on Windows. | Fixed argument/path handling. | Test external tools with their real binaries. |
| 2026-12-12 | `6e571db` | extensions | Drive root with and without trailing separator did not match. | Normalized root match. | Normalize paths before comparing. |
| 2026-12-12 | `168a29b`, `66a0939` | extensions | DolphinTool not fetched / RVZ job missing. | Added fetch and RVZ job. | Fetch tool on demand and verify. |
| 2026-11-29 | `1ccd109` | roms | Window disappeared with no message. | Says where the window went. | Explain every window transition. |
| 2026-11-29 | `2b80420` | setup | Same window message fix. | Same. | Same. |
| 2026-11-28 | `80e89cb` | roms | ROM start used wrong root. | Starts against its source root. | Keep root with each scanned file. |
| 2026-11-28 | `e16d8fa` | root | See store/settings. | Same. | Same. |
| 2026-11-29 | `7986912` | root | Play tile vanished when its checkout was gone. | Kept tile when checkout is gone. | Missing program shows a clear state, not a vanished row. |
| 2026-11-29 | `c971485` | root | Uninstalled programs disappeared from the rail. | Kept them as faded tiles until installed. | Distinguish "not installed" from "does not exist". |
| 2026-11-29 | `7035757` | root | Rail did not see newly installed programs. | Re-read rail when launcher returns to front. | Refresh external state on focus/return. |
| 2026-11-29 | `b44dde2` | root | Rail hung from a guessed offset. | Measured header offset. | Measure layout; never guess offsets. |
| 2026-11-29 | `de52d87` | root | Rail clipped its last tile. | Divide band instead of clipping. | Fit all items; do not clip actions. |
| 2026-11-28 | `bb549d6` | root | Rail went off screen when header changed. | Kept rail on screen. | Test resize with panels open. |
| 2026-11-27 | `68fe381` | root | Own windows lacked names/glyphs on bar. | Named by spawned process. | Track child processes to attribute windows. |
| 2026-12-11 | `885d1da` | root | Controller disconnect left wrong view. | See window section. | Same. |

---

## Android apps

| Date | Commit | Repo | Symptom | Cause and fix | Rule |
| --- | --- | --- | --- | --- | --- |
| 2026-12-18 | `45a0a4d` | root | Wallpaper ghosting on the phone. | Fixed ghosting bug. | Test wallpapers on device. |
| 2026-12-18 | `e874677` | root | Update failed after signing key change. | Detect signer mismatch and explain reinstall. | Verify signer before update; explain mismatch. |
| 2026-12-18 | `2837f70` | root | Legacy Adapter package update failed. | Handled legacy package. | Keep alias table. |
| 2026-12-17 | `38a7efa` | root | Menu opened only one Adapt package. | Opens either package. | Keep alias table. |
| 2026-12-17 | `e428ad4` | root | Saved app list could hold removed apps. | Validates saved list against installed packages. | Validate saved references on load. |
| 2026-12-17 | `253304a` | root | Android home apps were slow; Back went to wrong screen. | Sped up app load and fixed Back. | Cache app data; Back goes up one level. |
| 2026-12-17 | `7c2137c` | root | Added apps sorted by insertion. | Alphabetical sort. | Sort lists at read. |
| 2026-12-17 | `639f44d` | root | Test signing key committed; signing inconsistent. | Fixed one test key, then release keys required. | No test keys in release pipeline. |
| 2026-12-17 | `39ada14` | root | Phone could not connect to typed computer address. | Added typed address fallback. | Discovery has manual fallback. |
| 2026-12-17 | `b6a2656` | root | Live link dropped. | Kept live link to Windows. | Keep link alive with reconnect/backoff. |
| 2026-12-17 | `e9bd6e7` | root | Phone notifications not sent to Windows. | Added relay. | Background tasks survive activity close. |
| 2026-12-18 | `55de210` | adapt | Debug signing allowed. | Release signing required. | No debug fallback. |
| 2026-12-18 | `f656f09` | escapes-android | Debug fallback possible. | Release key required. | Same. |
| 2026-12-18 | `ef59d23` | remote | Needed release-signed build. | Signed release. | Same. |
| 2026-12-17 | `2863df3` | adapt | Theme colour differed from launcher. | Follow launcher theme. | Read shared theme. |
| 2026-12-17 | `94c39dc` | escapes-android | Same theme mismatch. | Follow launcher theme. | Same. |
| 2026-12-17 | `8e87211` | root | NetStar apps used different theme. | Follow launcher theme colour. | Same. |
| 2026-12-16 | `b74c2ae` | root | Theme colour picker hidden in launcher settings. | Moved into Settings. | Put theme controls where other settings live. |
| 2026-11-28 | `0b9eea1` | remote | Background notifications stopped when activity died. | Background relay listener. | Same as above. |
| 2026-11-28 | `7632768` | remote | Extra branches allowed unsupported builds. | Stable only. | One release branch for single-channel app. |
| 2026-12-15 | `d80855f`, `8960bad` | escapes-android | Video/WebView lifecycle bugs. | Wait for prepared; pause/resume with activity. | Respect media and WebView lifecycle. |
| 2026-11-11 | `7dc39f7` | netcare | Back/Home broken as home app. | Fixed. | Test home-app role. |
| 2026-11-10 | `6e80696` | netcare | Apps card broken; loop retry. | Fixed card and retry loop. | Bounded retry. |
| 2026-11-11 | `360c5b5` | netcare | Apps not alphabetical. | Always sort alphabetically. | Sort consistently. |
| 2026-11-11 | `547dec8` | netcare | Download link pointed at old release. | Points at latest signed release. | Download links resolve to latest signed asset. |
| 2026-12-16 | `6048187` | netcare | SkyCare renamed to NetCare. | Renamed and listed under NetStar. | Keep old name aliases during renames. |

---

## Quick reference for the Wails rewrite

1. **Focus and pad have one owner.** Use a named state machine for foreground
   window and pad owner. Never take the pad from a game that expects it. Return
   focus to the previous owner when a panel closes. Exclude your own windows
   from fullscreen and pad-owner checks.
2. **OS calls lie in edge cases.** Read the real docs for radio states, paths,
   and APIs. Normalize paths. Await state changes. Bound every device or
   network query with a timeout.
3. **State lives in one file per concern.** Shared settings and API keys across
   NetStar programs, atomic writes, and migration readers for old names.
4. **Errors say what happened.** Show the real backend message, not a generic
   success or "HTTP 400". Retry a small number of times, then explain.
5. **Updates are careful.** Hidden helper that survives app close, verified
   file, old copy kept on failure, signer/package change explained.
6. **Layout measures.** No guessed offsets. Check TV and small sizes. Keep
   actions inside cards. Respect reduced motion.
7. **Devices are explicit.** Per-pad state keyed by identity; reapply after a
   game releases the pad; release LEDs before writing new ones; keep the
   virtual pad for RetroArch.
8. **Every platform feature can be unavailable.** Return available/reason, hide
   the control, and tell the user why in plain words.

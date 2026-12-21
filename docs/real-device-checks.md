# Real-device checks

GitHub-hosted runners cover the page load, bridge calls, package layout and
`--quit` handshake for Windows, Linux (Ubuntu 24.04 and Fedora 45 under Xvfb)
and macOS (universal app on Apple Silicon and Intel). They cannot cover real
hardware, drivers, a signed installer, Gatekeeper, SmartScreen, a package
manager install from the release page, or a real controller. Those stay manual
checks on real machines.

Run the checks below on each OS after a build or release candidate. Settings →
About should show the build number and the Website link should open the
launcher site in the default browser. Each system pane follows the capability
report, so a missing tool or device hides its pane or field with a reason
instead of failing.

## Windows 11 x64

Use a normal 64-bit Windows 11 PC with at least 8 GB of memory.

- [ ] Install `NetStar-Launcher-Wails-Setup-<version>.exe`. Accept the UAC
      prompt. Check the Start menu and desktop shortcuts open the Wails launcher
      (`netstar-launcher.exe`).
- [ ] Start the launcher, open Settings → About and check the build number and
      the Website link (default browser opens, not the launcher window).
- [ ] Check for updates:
  - With a `build-<n>` release that has a newer
    `NetStar-Launcher-Wails-Setup-*.exe`, the install button downloads the
    setup, shows download progress, closes the launcher, shows the UAC prompt,
    installs silently and starts the new build. Read
    `%TEMP%\netstar-update\update.log` if it fails.
  - Answer the UAC prompt with No: the old launcher starts again and stays
    usable.
  - With a `build-<n>` release that lacks `NetStar-Launcher-Wails-Setup-*.exe`,
    the launcher offers the download page and does not install another package.
- [ ] Close button hides to the tray; tray icon and `Ctrl` + `Alt` + `Space`
      show it again; `--quit` stops it and removes `pad-feed.json` from
      `%APPDATA%\netstar-shell`.
- [ ] Wi-Fi: radio status, scan, connect, disconnect and forget on a real
      adapter.
- [ ] Bluetooth: radio toggle, pair and unpair with a real device.
- [ ] Audio: output and input devices, volume, mute and default device.
- [ ] Displays: list both monitors, move the launcher, change mode and primary
      display, change brightness on a laptop panel.
- [ ] Power: plans, battery percentage, Lock, Sleep, Sign out, Restart, Shut down.
- [ ] About statistics: memory, GPU and uptime update while the pane is open.
- [ ] Autostart toggle survives a sign-out or restart.
- [ ] Controller: real USB/Bluetooth pad through SDL3 and ViGEmBus (when
      installed); pointer, lights and trigger presets; the game guard keeps the
      pad away from a guarded game.
- [ ] SmartScreen with the signed installer shows the publisher name; without
      signing secrets it shows the unsigned warning. Confirm which build you
      tested.

## Linux (Ubuntu 24.04+ and Fedora 40+)

Use a real desktop session first (X11 or Wayland) and then, if possible, a
headless X11 session.

- [ ] Install the `.deb` with `sudo apt-get install ./netstar-launcher_*.deb`
      or the `.rpm` with `sudo dnf install ./netstar-launcher-*.rpm`. Check the
      launcher starts from the desktop menu and `desktop-file-validate`
      accepts the entry.
- [ ] Check for updates in Settings → About. The check names the newer build
      and offers the download page; opening it starts the default browser.
      Automatic installation is Windows-only; install the new package with the
      package manager.
- [ ] Window/tray/global hotkey behavior under the desktop's tray support.
- [ ] Autostart entry in `~/.config/autostart` starts the launcher after a
      sign-out.
- [ ] Audio with `pactl` (PipeWire-Pulse or PulseAudio): outputs, inputs,
      volume, mute, default device.
- [ ] Wi-Fi with NetworkManager (`nmcli`): status, scan, connect, disconnect,
      forget.
- [ ] Bluetooth with BlueZ (`bluetoothctl`): status, discovery, pair, unpair,
      radio toggle.
- [ ] Display modes and primary display on X11 (`xrandr`); brightness with
      `brightnessctl` or a readable `/sys/class/backlight` device; power plans
      with `powerprofilesctl`; battery from `/sys/class/power_supply`; power
      actions through `systemctl`/`loginctl`.
- [ ] On Wayland confirm the launcher display selector still lists screens and
      monitor mode changes are hidden with the reason.
- [ ] Real controller: SDL3 loads when `libSDL3.so.0` is installed; pointer and
      keyboard injection need X11 (Wayland and virtual pad are documented
      limits).
- [ ] Package signature check when `LINUX_GPG_PRIVATE_KEY` is configured:
      `sha256sum -c SHA256SUMS` and `gpg --verify <package>.asc <package>`.

## macOS 12+ (Apple Silicon and Intel)

Use a Mac signed in to a normal desktop session.

- [ ] Open the DMG and drag the app to Applications. With signing secrets set,
      check `codesign --verify --deep --strict` and `spctl --assess` on the
      installed app and confirm Gatekeeper opens it from Downloads without the
      "unidentified developer" block. Without secrets, record that the app is
      unsigned and Gatekeeper requires Open Anyway.
- [ ] Check for updates in Settings → About. The check names the newer build
      and offers the download page; opening it starts the default browser.
      Automatic installation is Windows-only; replace the app from the new DMG.
- [ ] Window display selector (screens listed, saved display moves the window).
- [ ] Autostart LaunchAgent in `~/Library/LaunchAgents` starts the launcher
      after logout/login.
- [ ] Audio output and input through the system volume settings; confirm the
      pane notes that per-device switching is not available.
- [ ] Wi-Fi via `networksetup`: status, join, turn off/on; scan and Disconnect
      are hidden as unsupported.
- [ ] Display modes through CoreGraphics; primary display and brightness stay
      hidden with reasons.
- [ ] Battery from `pmset` and power actions through System Events (Lock,
      Sleep, Restart, Shut down); Bluetooth and power plans stay hidden.
- [ ] Real controller over USB/Bluetooth: SDL3 from Homebrew is found; pointer,
      clicks and keys need Accessibility permission, asked on first use; the
      virtual pad stays hidden with the documented reason.
- [ ] About statistics from `sysctl` and `vm_stat` update while open.

## Media Center (every platform)

- [ ] Settings → Advanced → Media folders: add two folders with the multi-select
      picker; cancel the picker once and check the library stays as it was.
      Remove one folder and check its films leave the list. "Read them again"
      finds a film added after the last scan.
- [ ] A film in a picked folder, up to three folders deep and 5 MB or larger,
      shows on the Media tab and in the menu's Media kind. A file under 5 MB, a
      non-video file and a film four folders deep stay out.
- [ ] With films in two media folders, switch Settings → Advanced → Force view
      between Console and Desktop several times: the Media tab and the menu's
      Media kind show the complete saved film list each time without pressing
      "Read them again". The complete list also shows after a launcher restart
      and after a folder is added or removed. A view switch only redraws the
      scanned library; it does not scan or filter it. Only the search box
      narrows the Media tab until the query is cleared.
- [ ] Open a film on a selected display in Settings → Display: the player fills
      that display, not the primary one. It starts playing without a click where
      the webview allows autoplay; on the first blocked attempt the page asks for
      A or a click.
- [ ] With a controller: A toggles play and pause, left and right seek ten
      seconds, up and down change the volume, B closes the player and the
      launcher comes back. A button held from the launcher click does not toggle
      the film at once.
- [ ] The keyboard: Escape closes the player, Space toggles play, arrows seek and
      change volume. A format the webview cannot decode shows "This file cannot
      be played here." with no frozen black screen.
- [ ] From NetStar Remote, the Media shelf lists the same films, a tap plays one
      on the computer, and Navigation shows its title, status and a frame picture.

## Files (every platform)

- [ ] The folder button beside the gear opens the Files window on the launcher's
      display and the launcher hides. Escape closes a dialog or menu first and
      then the window; closing the window brings the launcher back.
- [ ] This PC lists the home folders that exist and the drives with free space
      (Recycle Bin paths on Windows, mounted volumes on Linux and macOS). Each
      pane browses on its own: Enter or a double click opens, Backspace goes up,
      Alt+Left goes back, and This PC returns to the places list.
- [ ] Copy a file and a folder in one pane and Paste into the other: the copies
      keep their contents, and a second paste makes "name (copy)" then
      "name (copy 2)". Copying a folder into a folder inside itself shows an
      error. Rename rejects empty names, path characters and names already in
      the folder. Delete asks first and moves the item to the OS trash, where it
      can be restored.
- [ ] Opening a file hides the Files window and starts the app that owns it.
      Opening a file no app handles brings the Files window back with a note.

### External drive trash (Linux and macOS)

Use a real USB drive the system can write to. On Linux, use ext4, exFAT or
FAT32. On macOS, use APFS, HFS+, exFAT or FAT32. Make sure the drive is mounted
and the user can write to it. Get the user ID with `id -u`.

- [ ] Linux: delete a file on the USB drive in Files. The item moves to
      `.Trash/<uid>` at the drive root when the drive has a real `.Trash`
      folder with the sticky bit. Otherwise it moves to `.Trash-<uid>` at the
      drive root. The item is not in `~/.local/share/Trash`. The matching
      `.trashinfo` file in `info/` holds the path of the item from the drive
      root and the deletion date.
- [ ] macOS: delete a file on the USB drive in Files. The item moves to
      `.Trashes/<uid>` at the drive root, not to `~/.Trash`. The `.Trashes`
      folder has the sticky bit. The `<uid>` folder belongs to the user and has
      mode `0700`.
- [ ] Delete a second item with the same name from the same folder. The first
      item in the trash stays as it was. The new item gets a free name:
      `photo.jpg.2` on Linux and `photo 2.jpg` on macOS. The same applies to a
      folder name.
- [ ] Move an item from the drive trash folder back to its folder on the
      drive. Remove its `.trashinfo` file on Linux. The item opens and keeps
      its contents.
- [ ] On Linux, delete from a drive mounted with another owner or mounted
      read-only. Delete shows an error and the item stays in its folder.
- [ ] Eject and unplug the drive, then plug it in again. This PC lists the
      drive again and the drive trash folder still holds its items.

## Release checks for every platform

- [ ] The release page's Windows setup, Linux `.deb`/`.rpm` packages, macOS
      DMG and app zip install or mount without a missing DLL, shared library or
      app resource.
- [ ] In Desktop view (no controller attached, or Desktop forced in Settings), a normal launch
      opens the Start menu panel at the bottom left, not fullscreen.
- [ ] Console view, the Settings sheet and the PIN prompt fill the display with no title bar or
      window frame.
- [ ] `--windowed` shows the page and `--quit` stops it; no
      `netstar page: bridge call failed` or page error appears in the log.
- [ ] `SHA256SUMS`/digest matches the uploaded asset; signed assets carry a
      valid signature.
- [ ] A clean profile folder (`%APPDATA%\netstar-shell`,
      `~/.config/netstar-shell`, `~/Library/Application Support/netstar-shell`)
      starts without errors.

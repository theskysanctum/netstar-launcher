# Credits

NetStar Launcher is the continuation of GridShell under NetStar Launcher branding. The launcher, bar, controller
support and on-screen keyboard were carried over from that project and are presented here as
NetStar Launcher's own; the upstream MIT notice is in [LICENSE-UPSTREAM.txt](LICENSE-UPSTREAM.txt).

Third-party assets keep their own licences and are unmodified:

| Asset | Licence | Notice |
| --- | --- | --- |
| Exo 2, Roboto, Rajdhani, Orbitron | SIL Open Font License 1.1 | `windows/src/fonts/*.LICENSE.txt` |
| Material Symbols Outlined | Apache License 2.0 | `windows/src/fonts/LICENSE-Material-Symbols.txt` |
| SDL3 (custom libusb build) | zlib | `windows/vendor/LICENSE-SDL3.txt` |
| libusb, ViGEmClient, hidapi | LGPL-2.1 / MIT / BSD-3-Clause | `windows/vendor/LICENSE-*.txt` |
| GameControllerDB | zlib | `windows/vendor/GameControllerDB/LICENSE.txt` |
| ViGEmBus driver | not bundled; installed by the user | — |

Tools that a NetStar Launcher app bundles later (`aria2c.exe`, `chdman.exe`, `7za.exe`,
`extract-xiso.exe`) are not in this repository; each app that ships one carries its licence file
next to it.

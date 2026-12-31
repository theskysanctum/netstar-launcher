# NetStar Launcher for Linux

The Linux build is planned and not made yet. NetStar Launcher is a Windows build today; the app
lives in [../windows](../windows).

This folder holds the Linux launcher. Put the Linux build beside it, with its own `package.json`
and `netstar.js`, and `./netstar.sh` starts that build. Until the files are here, the launcher says
the Linux build is not in this folder yet and stops.

Add `--windowed` to start in a small normal window, like `npm run dev` on Windows.

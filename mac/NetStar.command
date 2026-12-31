#!/bin/sh
# Double-click this file in Finder on macOS to start the Mac build of NetStar Launcher.
cd "$(dirname "$0")" || exit 1
if [ ! -f ./netstar.js ] || [ ! -f ./package.json ]; then
  echo "The macOS build is not in this folder yet. NetStar Launcher is a Windows build for now;"
  echo "see windows/ for the app and README.md for the platforms it runs on."
  echo
  echo "Press Return to close this window."
  read -r _
  exit 1
fi
if ! command -v node >/dev/null 2>&1; then
  echo "NetStar Launcher needs Node.js. Install it from https://nodejs.org and run this file again."
  echo
  echo "Press Return to close this window."
  read -r _
  exit 1
fi
node ./netstar.js "$@"
status=$?
if [ "$status" -ne 0 ]; then
  echo
  echo "NetStar Launcher stopped with an error. Press Return to close this window."
  read -r _
fi
exit "$status"

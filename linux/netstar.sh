#!/bin/sh
# Starts the Linux build of NetStar Launcher from this folder. Run it with: ./netstar.sh [--windowed]
folder=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd) || exit 1
cd "$folder" || exit 1
if [ ! -f ./netstar.js ] || [ ! -f ./package.json ]; then
  echo "The Linux build is not in this folder yet. NetStar Launcher is a Windows build for now;" >&2
  echo "see windows/ for the app and README.md for the platforms it runs on." >&2
  exit 1
fi
if ! command -v node >/dev/null 2>&1; then
  echo "NetStar Launcher needs Node.js. Install it from https://nodejs.org and run this file again." >&2
  exit 1
fi
exec node ./netstar.js "$@"

#!/bin/sh
# Starts NetStar Launcher from this folder. Run it with: ./netstar.sh [--windowed]
folder=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd) || exit 1
cd "$folder" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "NetStar Launcher needs Node.js. Install it from https://nodejs.org and run this file again." >&2
  exit 1
fi
exec node ./netstar.js "$@"

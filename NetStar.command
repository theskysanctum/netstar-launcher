#!/bin/sh
# Double-click this file in Finder on macOS to start NetStar Launcher from this folder.
cd "$(dirname "$0")" || exit 1
./netstar.sh "$@"
status=$?
if [ "$status" -ne 0 ]; then
  echo
  echo "NetStar Launcher stopped with an error. Press Return to close this window."
  read -r _
fi
exit "$status"

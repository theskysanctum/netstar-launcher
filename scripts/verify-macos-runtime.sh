#!/usr/bin/env bash
# Starts the NetStar Launcher app bundle on macOS, checks that the page loaded
# cleanly, tries a screenshot, and checks that `--quit` stops the launcher
# through the single-instance handshake.
#
# Usage: scripts/verify-macos-runtime.sh LABEL [APP_BUNDLE]
#   LABEL       used in the output folder name (for example arm64)
#   APP_BUNDLE  the .app bundle (default bin/netstar-launcher.app)
#
# Output goes to ci-output/macos-LABEL/ by default (NETSTAR_TEST_OUT overrides).
# This checks the bundle's executable directly, as a dev run does; it does not
# test Gatekeeper or first-launch approval.
set -uo pipefail

label="${1:-macos}"
bundle="${2:-bin/netstar-launcher.app}"
out="${NETSTAR_TEST_OUT:-ci-output/macos-$label}"
case "$out" in /*) ;; *) out="$PWD/$out" ;; esac
mkdir -p "$out"

if [ ! -d "$bundle" ]; then
  echo "FAIL: $bundle is not an app bundle folder"
  exit 1
fi

plist="$bundle/Contents/Info.plist"
exe_name=""
if [ -f "$plist" ]; then
  exe_name="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$plist" 2>/dev/null || true)"
fi
binary="$bundle/Contents/MacOS/${exe_name:-netstar-launcher}"
if [ ! -x "$binary" ]; then
  echo "FAIL: $binary is not executable"
  exit 1
fi

echo "host: $(uname -srm), macOS $(sw_vers -productVersion 2>/dev/null || echo unknown)"
echo "bundle: $bundle"
echo "executable: $binary"
file "$binary" || true
lipo -archs "$binary" 2>/dev/null || true

app_pid=""
cleanup() {
  if [ -n "$app_pid" ]; then kill "$app_pid" 2>/dev/null || true; fi
}
trap cleanup EXIT

# alive reports whether the process is still running, not a zombie.
alive() {
  local state
  state="$(ps -p "$1" -o stat= 2>/dev/null | tr -d '[:space:]')" || return 1
  [ -n "$state" ] || return 1
  case "$state" in
    Z*) return 1 ;;
  esac
  return 0
}

"$binary" --windowed >"$out/app.log" 2>&1 &
app_pid=$!
echo "launcher started as pid $app_pid"

# Give WebKit time to load the page, run its first bridge calls and fetch the
# background site icons before the screenshot. The bridge logs "page shown"
# once the page scripts run and a Wails call answers.
for _ in $(seq 1 120); do
  if grep -q "netstar page: page shown" "$out/app.log" 2>/dev/null; then break; fi
  alive "$app_pid" || break
  sleep 0.5
done
sleep 6

if ! alive "$app_pid"; then
  echo "FAIL: the launcher stopped before the screenshot"
  cat "$out/app.log" 2>/dev/null || true
  exit 1
fi

status=0
# Screen capture needs a logged-in desktop session and screen-recording
# permission. A hosted runner may refuse it, so a missing screenshot is only a
# warning; the page log is the required check.
if command -v screencapture >/dev/null 2>&1 && screencapture -x "$out/windowed.png" 2>"$out/screencapture.log"; then
  if [ -s "$out/windowed.png" ]; then
    echo "screenshot saved to $out/windowed.png"
    sips -g pixelWidth -g pixelHeight "$out/windowed.png" 2>/dev/null || true
  else
    echo "WARN: screencapture wrote an empty file"
    rm -f "$out/windowed.png"
  fi
else
  echo "WARN: could not take a screenshot"
  cat "$out/screencapture.log" 2>/dev/null || true
  rm -f "$out/windowed.png"
fi

cp "$out/app.log" "$out/app-windowed.log"

# Check the logs before quitting so they are saved even if --quit fails.
if ! grep -q "netstar page: page shown" "$out/app.log"; then
  echo "FAIL: the launcher page did not load"
  status=1
fi
if grep -q "netstar page: bridge call failed" "$out/app.log"; then
  echo "FAIL: a page bridge call failed"
  grep "netstar page: bridge call failed" "$out/app.log" || true
  status=1
fi
if grep -qE "netstar page: (error|rejection):" "$out/app.log"; then
  echo "FAIL: the page reported an error"
  grep -E "netstar page: (error|rejection):" "$out/app.log" || true
  status=1
fi

# Quit through the single-instance handshake, which is also how an installer
# asks a running launcher to stand down.
"$binary" --quit >"$out/quit.log" 2>&1
for _ in $(seq 1 40); do
  alive "$app_pid" || break
  sleep 0.5
done
if alive "$app_pid"; then
  echo "FAIL: --quit did not stop the running launcher"
  cat "$out/quit.log" 2>/dev/null || true
  status=1
  kill "$app_pid" 2>/dev/null || true
else
  wait "$app_pid" 2>/dev/null
  echo "launcher stopped after --quit (exit code $?)"
fi
app_pid=""

profile="$HOME/Library/Application Support/netstar-shell"
if [ -d "$profile" ]; then
  echo "profile folder: $profile"
else
  echo "WARN: profile folder not created at $profile"
fi

echo "--- launcher log ---"
cat "$out/app.log" 2>/dev/null || true
echo "--- separate second instance log ---"
cat "$out/quit.log" 2>/dev/null || true
echo "--- profile files ---"
find "$profile" -maxdepth 2 -type f 2>/dev/null | sort || true
exit "$status"

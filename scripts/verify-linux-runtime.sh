#!/usr/bin/env bash
# Runs the installed NetStar Launcher on a headless X server, captures a
# screenshot and the launcher log, and checks that the page loaded cleanly and
# that `--quit` stops the running launcher through the single-instance handshake.
#
# Usage: scripts/verify-linux-runtime.sh LABEL [BINARY]
#   LABEL   used in the output folder name (for example ubuntu-24.04)
#   BINARY  the installed launcher (default /usr/local/bin/netstar-launcher)
#
# Output goes to ci-output/linux-LABEL/ by default (NETSTAR_TEST_OUT overrides).
set -uo pipefail

label="${1:-linux}"
binary="${2:-/usr/local/bin/netstar-launcher}"
out="${NETSTAR_TEST_OUT:-ci-output/linux-$label}"
case "$out" in /*) ;; *) out="$PWD/$out" ;; esac
mkdir -p "$out"

# A private session D-Bus gives the single-instance lock, the tray and the
# global shortcut a bus to use. Re-exec inside one when the caller has none.
if [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ] && command -v dbus-run-session >/dev/null 2>&1; then
  export NETSTAR_TEST_OUT="${out#"$PWD/"}"
  exec dbus-run-session -- bash "$0" "$@"
fi

if [ ! -x "$binary" ]; then
  echo "FAIL: $binary is not executable"
  exit 1
fi

status=0
export DISPLAY=:99
# The headless runner has no accessibility bus; quiet the GTK warning.
export GTK_A11Y=none
Xvfb :99 -screen 0 1920x1080x24 -ac +extension GLX +render -noreset >"$out/xvfb.log" 2>&1 &
xvfb_pid=$!
app_pid=""
cleanup() {
  if [ -n "$app_pid" ]; then kill "$app_pid" 2>/dev/null || true; fi
  kill "$xvfb_pid" 2>/dev/null || true
}
trap cleanup EXIT
sleep 1

# alive reports whether the process is still running; a child that exited but
# has not been waited for is a zombie and does not count.
alive() {
  local state
  state=$(awk '{print $3}' "/proc/$1/stat" 2>/dev/null) || return 1
  [ -n "$state" ] && [ "$state" != "Z" ]
}

"$binary" --windowed >"$out/app.log" 2>&1 &
app_pid=$!
echo "launcher started as pid $app_pid"

# Give WebKit time to load the page, run its first bridge calls and fetch the
# background site icons before the screenshot. The bridge logs "page shown"
# once the page scripts run and a Wails call answers.
for _ in $(seq 1 30); do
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

# Shot the whole X screen: the launcher is the only window on it.
shot() {
  local name="$1"
  if command -v import >/dev/null 2>&1; then
    import -display :99 -window root "$out/$name.png" && return 0
  fi
  if command -v magick >/dev/null 2>&1; then
    magick import -display :99 -window root "$out/$name.png" && return 0
  fi
  if command -v xwd >/dev/null 2>&1; then
    xwd -display :99 -root -silent -out "$out/$name.xwd" || return 1
    if command -v convert >/dev/null 2>&1; then
      convert "xwd:$out/$name.xwd" "$out/$name.png" && rm -f "$out/$name.xwd" && return 0
    fi
    if command -v magick >/dev/null 2>&1; then
      magick "xwd:$out/$name.xwd" "$out/$name.png" && rm -f "$out/$name.xwd" && return 0
    fi
  fi
  return 1
}
shot windowed || echo "WARN: could not take a screenshot"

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
for _ in $(seq 1 30); do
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

echo "--- launcher log ---"
cat "$out/app.log" 2>/dev/null || true
echo "--- separate second instance log ---"
cat "$out/quit.log" 2>/dev/null || true
echo "--- profile files ---"
find "${XDG_CONFIG_HOME:-$HOME/.config}/netstar-shell" -maxdepth 2 -type f 2>/dev/null | sort || true
exit "$status"

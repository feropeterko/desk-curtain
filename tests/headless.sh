#!/bin/bash
# SPDX-License-Identifier: GPL-2.0-or-later
# Run a JS check inside an isolated headless GNOME Shell (own HOME, own D-Bus, in-memory
# settings). Never touches the user's session.
#   tests/headless.sh tests/shell/<check>.js
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
CHECK=$(realpath "$1")
TMP=$(mktemp -d)
trap 'fusermount3 -uz "$TMP/run/doc" 2>/dev/null; sleep 0.3; rm -rf "$TMP" 2>/dev/null' EXIT
mkdir -p "$TMP/home" "$TMP/run"; chmod 700 "$TMP/run"
export HOME="$TMP/home" XDG_RUNTIME_DIR="$TMP/run" GSETTINGS_BACKEND=memory TMPDIR="$TMP"
export XDG_CONFIG_HOME="$HOME/.config" XDG_DATA_HOME="$HOME/.local/share" XDG_CACHE_HOME="$HOME/.cache"
unset WAYLAND_DISPLAY DISPLAY DBUS_SESSION_BUS_ADDRESS XDG_SESSION_ID GNOME_SETUP_DISPLAY
export ROOT CHECK TMP
exec 3>&1
timeout 60 dbus-run-session -- bash -c '
  gnome-shell --headless --unsafe-mode --no-x11 --virtual-monitor 1280x800 --virtual-monitor 1024x768 \
      --wayland-display dc-test >"$TMP/shell.log" 2>&1 &
  SHELL_PID=$!
  ev() { gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.gnome.Shell.Eval "$1" 2>&1; }
  for i in $(seq 60); do case "$(ev 1+1)" in *"true, "*2*) break;; esac; sleep 0.5; done
  # wait for the startup animation: it scales the whole stage
  ev "Promise.all([import(\"file://$CHECK\"), import(\"resource:///org/gnome/shell/ui/main.js\")]).then(async ([m, Main]) => { while (Main.layoutManager._startingUp) await new Promise(r => setTimeout(r, 100)); return m.run(\"file://$ROOT/extension/desk-curtain@feropeterko.github.io/lib\"); }).then(r => { globalThis._r = \"RESULT \" + r; }, e => { globalThis._r = \"RESULT FAIL \" + e + \" \" + e.stack; }); 0" >/dev/null
  for i in $(seq 40); do R=$(ev "globalThis._r ?? null"); case "$R" in *RESULT*) break;; esac; sleep 0.5; done
  printf "%b\n" "$R" >&3
  grep -E "JS ERROR|too much recursion|\[desk-curtain\]" -A2 "$TMP/shell.log" >&3
  kill $SHELL_PID; wait $SHELL_PID 2>/dev/null
  case "$R" in *RESULT*FAIL*) exit 1;; *RESULT*) exit 0;; *) tail -30 "$TMP/shell.log" >&3; exit 2;; esac
' 2>/dev/null >/dev/null

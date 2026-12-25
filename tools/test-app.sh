#!/bin/bash
# Runs hum on a Mac against the pretend Roon Server and looks inside its window: first a copy that can
# be looked into, then the very one that's released. Runs on the build machine only.
# test-app.sh <Hum.app that can be looked into> <Hum.app to release> <folder for pictures>
set -euo pipefail
inside=$1 app=$2 out=$3
mkdir -p "$out"
data="$HOME/Library/Application Support/com.matt.hum"
mkdir -p "$data"
# Build machines have macOS' animations switched off. Most people don't.
defaults write com.apple.universalaccess reduceMotion -bool false || sudo defaults write com.apple.universalaccess reduceMotion -bool false || true
echo '{"settings":{"host":"127.0.0.1:9330","quality":true}}' > "$data/state.json"
FAKE_LYRICS=timed node tools/fake-core.mjs & core=$!
hum=
trap 'kill $core $hum 2>/dev/null || true' EXIT

# The keychain is asked by Apple's program, and macOS only keeps what's signed.
for a in "$inside" "$app"; do codesign --verify --deep --strict "$a"; done
codesign -dv "$app" 2>&1 | grep -E 'Identifier|Signature'
/usr/libexec/PlistBuddy -c 'Print NSLocalNetworkUsageDescription' "$app/Contents/Info.plist"

"$inside/Contents/MacOS/hum" 2> "$out/hum-errors.txt" & hum=$!
if ! node tools/look-inside.mjs "$out"; then
  screencapture -x "$out/desktop.png" || true
  cat "$out/hum-errors.txt"
  tail -40 "$data/log.txt" || true
  exit 1
fi
kill -0 $hum || { echo "hum stopped by itself"; exit 1; }
# As after an update. The new one mustn't come before the old one is gone, or the Dock shows both.
node -e 'const s = new WebSocket("ws://127.0.0.1:9222"); s.onopen = () => { s.send(JSON.stringify({ id: 1, js: "void window.__TAURI_INTERNALS__.invoke(\"reopen\")" })); setTimeout(() => process.exit(), 1000); }; s.onerror = () => process.exit(1)'
wait $hum 2>/dev/null || true; old=$hum; hum=
for _ in $(seq 20); do hum=$(pgrep -f "$inside/Contents/MacOS/hum" || true); [ -n "$hum" ] && break; sleep 1; done
[ -n "$hum" ] && [ "$hum" != "$old" ] || { echo "It didn't open itself again"; exit 1; }
sleep 5; kill -0 $hum && echo "ok    closes and opens itself again"
kill $hum; for _ in $(seq 10); do kill -0 $hum 2>/dev/null || break; sleep 1; done; hum=

lipo -archs "$app/Contents/MacOS/hum"
if [ "$(uname -m)" != arm64 ]; then echo "This Mac can't open the one to release, which is for Apple's processors"; exit 0; fi

# As somebody would open it. The buttons at the top left, the Dock and the menu bar are in the picture.
open -n "$app"
sleep 12
pid=$(pgrep -f "$app/Contents/MacOS/hum") || { echo "The released hum doesn't run"; exit 1; }
hum=$pid
if nc -z 127.0.0.1 9222; then echo "The released hum lets others look inside"; exit 1; fi
screencapture -x "$out/released.png"
osascript -e 'tell application id "com.matt.hum" to quit' || true
for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$pid" 2>/dev/null || { hum=; echo "ok    opens, and quits when asked"; exit 0; }; sleep 1; done
echo "It didn't quit when asked"; exit 1

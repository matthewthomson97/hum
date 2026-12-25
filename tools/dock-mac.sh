#!/bin/bash
# Does an icon that somebody keeps in the Dock survive an update? With a small stand-in for hum, on a
# GitHub Mac. Two icons named Hum after a step mean it doesn't.
set -u
out=$1; mkdir -p "$out" stand; app=/Applications/Hum.app
cat > stand/main.swift <<'S'
import AppKit
let a = NSApplication.shared
a.setActivationPolicy(.regular)
let w = NSWindow(contentRect: NSRect(x: 200, y: 300, width: 300, height: 200), styleMask: [.titled], backing: .buffered, defer: false)
w.makeKeyAndOrderFront(nil)
// On its way out it opens itself again, as `reopen` in desktop.rs does.
signal(SIGUSR1, SIG_IGN)
let s = DispatchSource.makeSignalSource(signal: SIGUSR1, queue: .main)
s.setEventHandler {
  var attr: posix_spawnattr_t?
  posix_spawnattr_init(&attr)
  posix_spawnattr_setflags(&attr, Int16(POSIX_SPAWN_SETPGROUP))
  let args: [String] = ["/bin/sh", "-c", "while kill -0 $0 2>/dev/null; do sleep 0.1; done; exec /usr/bin/open \"$1\"", String(getpid()), Bundle.main.bundlePath]
  var list: [UnsafeMutablePointer<CChar>?] = args.map { strdup($0) }
  list.append(nil)
  var pid: pid_t = 0
  posix_spawn(&pid, "/bin/sh", nil, &attr, list, environ)
  a.terminate(nil)
}
s.resume()
a.run()
S
swiftc stand/main.swift -o stand/hum || exit 1
make() { # make <version> <where>
  rm -rf "$2"; mkdir -p "$2/Contents/MacOS" "$2/Contents/Resources"
  cp stand/hum "$2/Contents/MacOS/hum"
  # So that each version has a signature of its own, as the real ones do.
  echo "$1" > "$2/Contents/Resources/version"
  cat > "$2/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.matt.hum</string><key>CFBundleName</key><string>Hum</string><key>CFBundleExecutable</key><string>hum</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>$1</string><key>CFBundleVersion</key><string>$1</string></dict></plist>
P
  codesign --force --deep -s - "$2" 2>/dev/null
}
pin() {
  defaults write com.apple.dock persistent-apps -array "<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>file://$1/</string><key>_CFURLStringType</key><integer>15</integer></dict></dict></dict>"
  killall Dock
  # It takes its time there.
  for _ in $(seq 20); do sleep 3; osascript -e 'tell application "System Events" to tell process "Dock" to count UI elements of list 1' > /dev/null 2>&1 && break; done
  sleep 30
}
ready() { osascript -e 'tell application "System Events" to tell process "Dock" to count UI elements of list 1' > /dev/null 2>&1; }
look() {
  sleep 5
  # The first icons take it minutes to draw there, and it says nothing meanwhile.
  for _ in $(seq 40); do ready && break; sleep 3; done
  n=$((${n:-0} + 1))
  echo "== $1"
  osascript -e 'tell application "System Events" to tell process "Dock" to get {name, value of attribute "AXIsApplicationRunning"} of (UI elements of list 1 whose name is "Hum")' 2>&1
  defaults read com.apple.dock persistent-apps | grep -E '_CFURLString"|bundle-identifier|file-mod-date|file-type' | tr -s ' ' | tr '\n' ' '; echo
  screencapture -x "$out/dock$n.png"
}
quit() { pkill -x hum; sleep 3; }
# As tauri-plugin-updater does it.
swap() {
  t=$(mktemp -d "${TMPDIR:-/tmp/}tauri_updated_app.XXXX"); make "$1" "$t"; chmod 755 "$t"
  osascript -l JavaScript -e 'function run(v) { ObjC.import("stdio"); return $.renamex_np(v[0], v[1], 2) }' "$t" "$app"
  rm -rf "$t"; touch "$app"
}
# Then hum's own way to open again, and Tauri's.
update() { swap "$1"; pkill -USR1 -x hum; sleep 6; }
beside() {
  swap "$1"; old=$(pgrep -x hum); open -n -g "$app"; kill $old; sleep 5
}

make 1.0 "$app"; pin "$app"; open "$app"; sleep 5; look "kept in the Dock, and running"
quit; look "closed"
open "$app"; look "opened again"
update 1.1; look "updated from inside the app"
update 1.2; look "and once more"
quit; look "closed"
open "$app"; look "opened again"
if [ "${2:-}" = beside ]; then
  beside 1.21; look "updated, with the new one opened beside the old one"
  update 1.22; look "updated from inside the app after that"
fi
[ "${2:-}" = beside ] && exit
quit; make 1.3 "$app"; open "$app"; look "replaced by hand while closed, and opened"
make 1.4 "$app"; pkill -x hum; sleep 3; open "$app"; look "replaced by hand while open"
quit; rm -rf ~/.Trash/Hum.app; mv "$app" ~/.Trash/Hum.app; make 1.5 "$app"; open "$app"; look "the old one put in the Bin first, as the Finder does"
quit; rm -rf ~/.Trash/Hum.app

mkdir -p image; make 1.0 image/Hum.app; hdiutil create -quiet -volname Hum -srcfolder image hum.dmg; hdiutil attach -quiet hum.dmg
pin /Volumes/Hum/Hum.app; look "dragged to the Dock from the disk image"
open "$app"; look "running from Applications"

#!/bin/bash
# Takes a picture of a Mac's whole screen. picture.sh <file.png>
set -euo pipefail
screencapture -x "$1"
[ -n "${PICTURES_IN_LOG:-}" ] || exit 0
# Small enough to read back from the build log.
small="$(mktemp -d)/small.jpg"
sips -Z 1920 -s format jpeg -s formatOptions 50 "$1" --out "$small" > /dev/null
echo "$(basename "$1" .png).jpg $(base64 -i "$small" | tr -d '\n')"

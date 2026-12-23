#!/bin/bash
# Build the installable add-on: scripts/build.sh [output path]
set -eu
REPO="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["version"])' "$REPO/src/manifest.json")"
OUT="${1:-$REPO/dist/dropout-qol-$VERSION.xpi}"
mkdir -p "$(dirname "$OUT")"
rm -f "$OUT"
(cd "$REPO/src" && zip -qr -X "$OUT" . -x ".amo-upload-uuid")
echo "$OUT"

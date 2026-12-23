#!/bin/bash
# End-to-end test: headless Firefox (flatpak) + WebDriver BiDi, mock dropout/vhx pages
# served by request interception, a generated 90 s test video.
set -u
REPO="$(cd "$(dirname "$0")/.." && pwd)"
export DQ_TEST_DIR="${DQ_TEST_DIR:-/tmp/dq-test}"
PORT="${PORT:-9877}"
mkdir -p "$DQ_TEST_DIR/profile"
[ -f "$DQ_TEST_DIR/media.webm" ] || nice -n 19 ffmpeg -loglevel error -y \
  -f lavfi -i testsrc=size=320x180:rate=15:duration=90 -f lavfi -i sine=frequency=440:duration=90 \
  -c:v libvpx -b:v 60k -c:a libopus -b:a 24k -shortest "$DQ_TEST_DIR/media.webm"
stop() { pkill -f "profile $DQ_TEST_DIR/profil[e]"; }
stop; sleep 1
rm -rf "$DQ_TEST_DIR"/profile/{storage,sessionstore*,extensions*,browser-extension-data}
"$REPO/scripts/build.sh" "$DQ_TEST_DIR/ext.zip" >/dev/null
nice -n 19 flatpak run --env=MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 --filesystem="$DQ_TEST_DIR" org.mozilla.firefox \
  --headless -no-remote --profile "$DQ_TEST_DIR/profile" --remote-debugging-port "$PORT" > "$DQ_TEST_DIR/firefox.log" 2>&1 &
for _ in $(seq 1 30); do grep -q "WebDriver BiDi listening" "$DQ_TEST_DIR/firefox.log" && break; sleep 1; done
PORT="$PORT" timeout 150 node "$REPO/tests/e2e.mjs"; rc=$?
stop
exit $rc

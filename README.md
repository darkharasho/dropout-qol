# Dropout QoL

A Firefox / Zen add-on that adds a few quality-of-life fixes to [dropout.tv](https://www.dropout.tv):

- **Theater-size player**: the video fills the window width, up to the window height below the site header.
- **Watch progress on every thumbnail**: a yellow bar shows how far into each episode you are. Finished ones get a green bar, a "✓ Watched" badge and a dimmed thumbnail. Progress is stored locally in the browser, so it never touches your Dropout account.
- **Resume**: opening an episode you're partway through picks up where you left off. If the tab gets unloaded while paused (Zen's tab unloading, or a stream that expired overnight), it comes back at the same spot, still paused.
- **Sound on**: videos start unmuted.
- **Autoplay that works**: when an episode ends, you get a 5-second "Up next" countdown (with Play now / Cancel), and then the next video in the "Up Next" list starts.

Each feature can be turned off from the toolbar popup, which also has a "Clear watch progress" button.

This is an unofficial, fan-made add-on. It isn't affiliated with or endorsed by Dropout. It collects no data, and it only runs on dropout.tv and its video player.

## Sound on: one browser setting

Firefox-based browsers block video sound until you've clicked the page. When that happens, Dropout's player falls back to muted playback, and no add-on can override the block. The fix is a per-site permission:

1. On watch.dropout.tv, click the icon to the left of the address.
2. Set **Autoplay** to **Allow Audio and Video**.

Until you change that, the add-on shows a small note with a **Turn sound on** button.

## Install in Zen

Zen lets you install unsigned add-ons permanently:

1. Open `about:config` and set `xpinstall.signatures.required` to `false`.
2. Build the add-on: `scripts/build.sh` (this writes `dist/dropout-qol-<version>.xpi`).
3. Open `about:addons`, click the gear → **Install Add-on From File…**, and pick the `.xpi`.

To try it without installing, open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** and pick `src/manifest.json`. A temporary add-on is removed when the browser restarts.

## How it works

Dropout runs on Vimeo OTT. The page is `watch.dropout.tv/.../videos/<slug>`, and the actual `<video>` sits in a cross-origin `embed.vhx.tv` iframe (sometimes with `player.vimeo.com` inside it).

- `src/page.js` runs on dropout.tv pages. It handles theater mode and thumbnail bars, saves progress under each video's slug, and runs the Up Next countdown.
- `src/player.js` runs inside the player iframes. It seeks to the saved position, unmutes, and reports progress and the end of the video.
- `src/background.js` relays messages between the two, since they're on different origins.

## Publishing

`scripts/sign.sh` submits the current version to addons.mozilla.org (listed). It needs `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` set. Bump `version` in `src/manifest.json` before each submission, because AMO never accepts the same version twice. The first submission also sends the listing text from `amo-metadata.json`.

## Tests

`tests/run.sh` runs an end-to-end test in headless Firefox (the flatpak `org.mozilla.firefox`) over WebDriver BiDi. Mock dropout and player pages are served by request interception, along with a generated 90-second video. It needs `node` and `ffmpeg`.

## License

MIT

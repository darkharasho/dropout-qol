// Shared by every content script, the background page and the popup.
var DQ = (() => {
  const DEFAULTS = {
    theater: true,   // bigger player
    progress: true,  // progress bars on episode cards
    resume: true,    // pick up where you left off
    unmute: true,    // start with sound on
    autoNext: true,  // play the next video when one ends
  };

  // A video counts as watched in the last 5%, or within a minute of the end
  // (credits) for videos long enough that a minute is under 10% of them.
  const DONE_TAIL_SECONDS = 60;
  const DONE_FRACTION = 0.95;

  async function settings() {
    const { settings } = await browser.storage.local.get("settings");
    return { ...DEFAULTS, ...(settings || {}) };
  }

  // "/game-changer/season:8/videos/some-slug" -> "some-slug".
  // The same video shows up under several paths, so the slug is the key.
  function slugFromUrl(url) {
    try {
      const m = new URL(url, location.href).pathname.match(/\/videos\/([^/?#]+)/);
      return m ? decodeURIComponent(m[1]) : null;
    } catch {
      return null;
    }
  }

  function isDone(t, d) {
    if (!(d > 0)) return false;
    return t / d >= DONE_FRACTION || d - t <= Math.min(DONE_TAIL_SECONDS, d * 0.1);
  }

  return { DEFAULTS, settings, slugFromUrl, isDone };
})();

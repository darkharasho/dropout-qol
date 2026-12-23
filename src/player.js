// Runs inside the player iframes. Finds the <video>, restores the saved
// position, turns the sound on, and reports progress / end to the top page.
(async () => {
  const settings = await DQ.settings();
  const SAVE_EVERY_MS = 5000;

  const toTop = (type, extra = {}) =>
    browser.runtime
      .sendMessage({ toTop: true, type, frameUrl: location.href, ...extra })
      .catch(() => null);

  // The top page may not have its listener up yet on a fresh load.
  async function askTop(type, extra, tries = 10) {
    for (let i = 0; i < tries; i++) {
      const reply = await toTop(type, extra);
      if (reply) return reply;
      await new Promise((r) => setTimeout(r, 300));
    }
    return null;
  }

  // Any click/key in the player is the user taking over sound/position.
  let userActedAt = 0;
  for (const ev of ["pointerdown", "keydown"]) {
    addEventListener(ev, () => (userActedAt = Date.now()), true);
  }

  const hooked = new WeakSet();

  function hook(v) {
    if (hooked.has(v)) return;
    hooked.add(v);

    let state;
    const reset = () => {
      state = {
        resumeSettled: !settings.resume, // don't save t=0 over real progress before we seek
        resumeTarget: null,
        pauseOnPlay: false,
        firstPlayDone: false,
        unmutedAt: 0,
        lastSave: 0,
        ended: false,
        lastT: 0,
        lastTAt: 0,
      };
    };
    reset();

    const report = (paused = v.paused) => {
      if (!state.resumeSettled) return;
      const d = v.duration;
      if (!isFinite(d) || d <= 0) return;
      state.lastSave = Date.now();
      toTop("progress", { t: v.currentTime, d, paused });
    };

    async function prepareResume() {
      if (!settings.resume || state.resumeTarget !== null) return;
      state.resumeTarget = -1; // in flight
      const info = await askTop("resume-info");
      const d = v.duration;
      if (info && info.t > 15 && !DQ.isDone(info.t, d || info.d)) {
        state.resumeTarget = info.t;
        state.pauseOnPlay = !!info.restorePaused;
        seekToResume();
        // Autoplay may have started before the saved state arrived.
        if (state.pauseOnPlay && state.firstPlayDone) {
          state.pauseOnPlay = false;
          v.pause();
        }
      } else {
        state.resumeTarget = 0;
      }
      state.resumeSettled = true;
    }

    function seekToResume() {
      const target = state.resumeTarget;
      if (!(target > 0) || v.readyState < 1) return;
      if (Math.abs(v.currentTime - target) > 3) v.currentTime = target;
    }

    function unmute() {
      if (!settings.unmute || !v.muted && v.volume > 0) return;
      // Firefox only lets a page turn sound on by itself if autoplay
      // with audio is allowed for the site (or you've clicked the page).
      const policy = navigator.getAutoplayPolicy?.(v);
      if (policy === "allowed-muted" || policy === "disallowed") {
        toTop("toast", { kind: "autoplay-blocked" });
        return;
      }
      v.muted = false;
      if (v.volume === 0) v.volume = 1;
      state.unmutedAt = Date.now();
      // If the browser paused us for unmuting, go back to muted playback.
      setTimeout(() => {
        if (v.paused && !v.ended && Date.now() - userActedAt > 1000) {
          state.unmutedAt = 0; // stop the re-unmute guard below
          v.muted = true;
          v.play().catch(() => {});
          toTop("toast", { kind: "autoplay-blocked" });
        }
      }, 400);
    }

    v.addEventListener("emptied", reset);
    v.addEventListener("loadedmetadata", () => {
      if (state.resumeTarget > 0) seekToResume();
      else prepareResume();
    });

    v.addEventListener("playing", () => {
      if (state.firstPlayDone) return;
      state.firstPlayDone = true;
      // The player sometimes applies its own start time after ours.
      if (state.resumeTarget > 0 && v.currentTime < state.resumeTarget - 5) seekToResume();
      if (state.pauseOnPlay) {
        state.pauseOnPlay = false;
        v.pause();
        return;
      }
      unmute();
    });

    // The player may re-mute itself right after we unmute; undo that once or twice.
    v.addEventListener("volumechange", () => {
      if (v.muted && state.unmutedAt && Date.now() - state.unmutedAt < 4000 &&
          Date.now() - userActedAt > 1000) {
        v.muted = false;
      }
    });

    // Streaming players often never fire "ended": the stream stalls on its
    // last frame a moment short of the duration, or the player pauses there.
    // So treat any stop near the end as the end, once per video.
    const NEAR_END = 15; // seconds
    const left = () => v.duration - v.currentTime;
    function markEnded() {
      if (state.ended || !isFinite(v.duration) || v.duration <= 0) return;
      state.ended = true;
      if (state.resumeSettled) toTop("progress", { t: v.duration, d: v.duration, paused: true });
      toTop("ended");
    }

    v.addEventListener("timeupdate", () => {
      if (Date.now() - state.lastSave >= SAVE_EVERY_MS) report(false);
      if (left() <= 1) markEnded();
      state.lastT = v.currentTime;
      state.lastTAt = Date.now();
    });
    v.addEventListener("pause", () => {
      report(true);
      if (left() <= NEAR_END && !v.seeking) markEnded();
    });
    v.addEventListener("seeked", () => {
      report();
      if (left() > NEAR_END) state.ended = false; // rewound: allow another end
    });
    v.addEventListener("ended", markEnded);
    // Stall detector: "playing" but the clock hasn't moved for 4 s near the end.
    setInterval(() => {
      if (v.paused || v.ended || state.ended || !state.lastTAt) return;
      if (Date.now() - state.lastTAt > 4000 && left() <= NEAR_END) markEnded();
    }, 1000);
    v.addEventListener("error", () => toTop("player-error"));
    addEventListener("pagehide", () => report());

    if (v.readyState >= 1) prepareResume();
  }

  // Requests from the top page (e.g. the "Turn sound on" button).
  browser.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "unmute-now") {
      for (const v of document.querySelectorAll("video")) {
        v.muted = false;
        if (v.volume === 0) v.volume = 1;
      }
    }
  });

  const scan = () => document.querySelectorAll("video").forEach(hook);
  new MutationObserver(scan).observe(document, { childList: true, subtree: true });
  scan();
})();

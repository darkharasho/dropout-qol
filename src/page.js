// Runs on dropout.tv pages: theater-size player, progress bars on episode
// cards, saving progress reported by the player iframe, and autoplay-next.
(async () => {
  const settings = await DQ.settings();
  const slug = DQ.slugFromUrl(location.href);
  const KEY = (s) => "p:" + s;
  const SESSION_KEY = "dq-last:" + slug; // survives a discarded tab being restored

  // ---------- theater mode ----------
  if (settings.theater && slug) {
    document.documentElement.classList.add("dq-theater");
    const setHeaderVar = () => {
      const header = document.querySelector("header");
      const h = header ? header.getBoundingClientRect().height : 0;
      document.documentElement.style.setProperty("--dq-header", h + "px");
    };
    if (document.readyState === "loading") addEventListener("DOMContentLoaded", setHeaderVar);
    else setHeaderVar();
    addEventListener("resize", setHeaderVar);
  }

  // ---------- saving progress ----------
  // Ignore the trailer modal's player; only the main player counts.
  function fromMainPlayer(msg) {
    if (/[?&]is_trailer=true/.test(msg.frameUrl || "")) return false;
    const modal = document.querySelector("#modal-trailer.open, .reveal-modal.open");
    return !modal;
  }

  async function saveProgress({ t, d, paused }) {
    if (!slug || !(d > 0)) return;
    const prev = (await browser.storage.local.get(KEY(slug)))[KEY(slug)] || {};
    const entry = {
      t,
      d,
      ts: Date.now(),
      done: !!prev.done || DQ.isDone(t, d),
      title: pageTitle() || prev.title || slug,
    };
    await browser.storage.local.set({ [KEY(slug)]: entry });
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({ t, paused, ts: entry.ts }));
    } catch {}
  }

  async function resumeInfo() {
    const saved = (await browser.storage.local.get(KEY(slug)))[KEY(slug)];
    let restorePaused = false;
    try {
      // Only on a reload of this same tab (e.g. Zen unloading it while you
      // were paused) do we keep it paused; clicking an episode just plays.
      const last = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
      restorePaused = !!(last && last.paused);
    } catch {}
    if (!saved) return { t: 0 };
    return { t: saved.t, d: saved.d, done: saved.done, restorePaused };
  }

  function pageTitle() {
    const h = document.querySelector("#watch-info h1, .video-title, h1");
    return h ? h.textContent.trim().replace(/\s+/g, " ") : document.title.split(" - ")[0];
  }

  // ---------- autoplay next ----------
  let nextTimer = null;

  function findNext() {
    const heading = [...document.querySelectorAll("h3, h2")].find((h) =>
      /up next/i.test(h.textContent)
    );
    const scope = heading ? heading.closest(".row") || heading.parentElement : null;
    const link = scope && scope.querySelector('a.browse-item-link[href*="/videos/"], a[href*="/videos/"]');
    if (!link) return null;
    const item = link.closest("li") || link.parentElement;
    const titleEl = item && item.querySelector(".browse-item-title strong, .browse-item-title");
    return {
      url: link.href,
      title: titleEl ? titleEl.textContent.trim() : DQ.slugFromUrl(link.href),
    };
  }

  function startNextCountdown() {
    if (!settings.autoNext || nextTimer) return;
    const next = findNext();
    if (!next) {
      toast(["Dropout QoL couldn't find the next video on this page."]);
      return;
    }
    let left = 5;
    const t = toast(
      ["Up next: ", { b: next.title }, " in ", { count: left }, "s"],
      [
        ["Play now", () => go()],
        ["Cancel", () => cancel()],
      ],
      { sticky: true }
    );
    const go = () => {
      clearInterval(nextTimer);
      location.href = next.url;
    };
    const cancel = () => {
      clearInterval(nextTimer);
      nextTimer = null;
      t.remove();
    };
    nextTimer = setInterval(() => {
      left -= 1;
      const c = t.querySelector(".dq-count");
      if (c) c.textContent = left;
      if (left <= 0) go();
    }, 1000);
  }

  // ---------- player errors (e.g. stream expired while the tab slept) ----------
  function handlePlayerError() {
    const last = Number(sessionStorage.getItem("dq-reloaded") || 0);
    if (Date.now() - last < 60000) return; // don't loop
    const reload = () => {
      sessionStorage.setItem("dq-reloaded", String(Date.now()));
      location.reload(); // resume puts you back where you were
    };
    if (document.visibilityState === "visible") reload();
    else document.addEventListener("visibilitychange", reload, { once: true });
  }

  // Dropout's player also posts {"method":"ended"} to the page through its
  // own API; use that as a second signal.
  addEventListener("message", (e) => {
    let host = "";
    try {
      host = new URL(e.origin).hostname;
    } catch {}
    if (!slug || !/(^|\.)vhx\.tv$/.test(host)) return;
    let data = e.data;
    if (typeof data === "string") {
      try {
        data = JSON.parse(data);
      } catch {
        return;
      }
    }
    if (data && (data.method === "ended" || data.event === "ended")) startNextCountdown();
  });

  // ---------- messages from the player iframe ----------
  let shownAutoplayHint = false;
  browser.runtime.onMessage.addListener((msg) => {
    if (!msg || !msg.toTop || !slug || !fromMainPlayer(msg)) return;
    switch (msg.type) {
      case "resume-info":
        return resumeInfo();
      case "progress":
        return saveProgress(msg).then(() => true);
      case "ended":
        startNextCountdown();
        return Promise.resolve(true);
      case "player-error":
        handlePlayerError();
        return Promise.resolve(true);
      case "toast":
        if (msg.kind === "autoplay-blocked" && !shownAutoplayHint) {
          shownAutoplayHint = true;
          toast(
            [
              "Zen blocked the sound. To fix it for good: click the icon left of the address, set ",
              { b: "Autoplay" }, " to ", { b: "Allow Audio and Video" }, ".",
            ],
            [["Turn sound on", () => browser.runtime.sendMessage({ toFrames: true, type: "unmute-now" })]]
          );
        }
        return Promise.resolve(true);
    }
  });

  // ---------- toasts ----------
  // parts: strings, {b: "bold text"} or {count: n} (live countdown number).
  function toast(parts, buttons = [], { sticky = false } = {}) {
    let host = document.getElementById("dq-toasts");
    if (!host) {
      host = document.createElement("div");
      host.id = "dq-toasts";
      document.body.appendChild(host);
    }
    const el = document.createElement("div");
    el.className = "dq-toast";
    const text = document.createElement("div");
    for (const part of parts) {
      if (typeof part === "string") text.append(part);
      else if ("b" in part) text.appendChild(document.createElement("b")).textContent = part.b;
      else if ("count" in part) {
        const c = text.appendChild(document.createElement("span"));
        c.className = "dq-count";
        c.textContent = part.count;
      }
    }
    el.appendChild(text);
    const row = document.createElement("div");
    row.className = "dq-toast-buttons";
    for (const [label, fn] of buttons) {
      const b = document.createElement("button");
      b.textContent = label;
      b.addEventListener("click", () => {
        fn();
        if (!sticky) el.remove();
      });
      row.appendChild(b);
    }
    const close = document.createElement("button");
    close.className = "dq-toast-close";
    close.textContent = "×";
    close.title = "Dismiss";
    close.addEventListener("click", () => {
      if (nextTimer && sticky) {
        clearInterval(nextTimer);
        nextTimer = null;
      }
      el.remove();
    });
    row.appendChild(close);
    el.appendChild(row);
    host.appendChild(el);
    if (!sticky) setTimeout(() => el.remove(), 15000);
    return el;
  }

  // ---------- progress bars on cards ----------
  if (!settings.progress) return;

  let progress = {};
  const all = await browser.storage.local.get(null);
  for (const [k, v] of Object.entries(all)) if (k.startsWith("p:")) progress[k.slice(2)] = v;

  function decorate() {
    for (const a of document.querySelectorAll('a[href*="/videos/"]')) {
      const img = a.querySelector("img");
      if (!img) continue; // text links, not thumbnails
      const s = DQ.slugFromUrl(a.href);
      const box = a.querySelector(".browse-image-container") || img.parentElement;
      let bar = box.querySelector(":scope > .dq-bar");
      const p = s && progress[s];
      if (!p) {
        if (bar) bar.remove();
        box.classList.remove("dq-watched");
        continue;
      }
      if (!bar) {
        bar = document.createElement("div");
        bar.className = "dq-bar";
        bar.appendChild(document.createElement("div")).className = "dq-fill";
        box.classList.add("dq-has-bar");
        box.appendChild(bar);
      }
      const pct = p.done ? 100 : Math.max(2, Math.min(100, (100 * p.t) / p.d));
      bar.firstChild.style.width = pct + "%";
      box.classList.toggle("dq-watched", !!p.done);
      bar.title = p.done ? "Watched" : `${Math.round(pct)}% watched`;
    }
  }

  let queued = false;
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      decorate();
    });
  };

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    let touched = false;
    for (const [k, { newValue }] of Object.entries(changes)) {
      if (!k.startsWith("p:")) continue;
      touched = true;
      if (newValue) progress[k.slice(2)] = newValue;
      else delete progress[k.slice(2)];
    }
    if (touched) queue();
  });

  const start = () => {
    decorate();
    new MutationObserver(queue).observe(document.body, { childList: true, subtree: true });
  };
  if (document.body) start();
  else addEventListener("DOMContentLoaded", start);
})();

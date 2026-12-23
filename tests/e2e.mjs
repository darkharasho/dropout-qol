// Headless Firefox (WebDriver BiDi) test of the Dropout QoL extension against mock pages.
import { readFileSync, writeFileSync } from "node:fs";
const DIR = process.env.DQ_TEST_DIR || "/tmp/dq-test";
const PORT = Number(process.env.PORT || 9877);
const ZIP = readFileSync(`${DIR}/ext.zip`).toString("base64");
const VIDEO = readFileSync(`${DIR}/media.webm`);

const IMG = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#456"/></svg>');
const CSS = `<style>body{margin:0;background:#111;color:#fff;font-family:sans-serif}
header{height:70px;background:#222}
.embed{display:block;padding-bottom:56.25%;position:relative;width:100%}
.embed iframe{position:absolute;top:0;left:0;width:100%;height:100%;border:0}
#watch-player{max-height:80vh;overflow:hidden;position:relative}
.browse-image-container img{display:block;width:320px}
ul{list-style:none;display:flex;gap:16px}</style>`;
const card = (slug, title) => `<li class="js-collection-item item-type-video"><div class="browse-item-card"><div class="grid-item-padding">
<a href="https://watch.dropout.tv/show/season:1/videos/${slug}" class="browse-item-link"><div class="browse-image-container aspect_ratio_16_9"><img src="${IMG}"></div></a>
<div class="padding-small"><div class="browse-item-title"><a href="https://watch.dropout.tv/show/season:1/videos/${slug}"><strong>${title}</strong></a></div></div></div></div></li>`;
const epPage = (slug, next) => `<!doctype html><html><head><title>${slug} - Dropout</title>${CSS}</head><body>
<header>Header</header>
<section id="watch-player" class="full-width-container background-black contain top-container">
<div class="embed" data-sticky-player><iframe src="https://embed.vhx.tv/videos/1?api=1&autoplay=1&is_trailer=false&mode=${MODES[slug] || ""}" allow="autoplay; fullscreen"></iframe></div></section>
<div id="watch-info"><h1>Episode ${slug}</h1></div>
${next ? `<div class="row margin-top-large"><h3>Up Next in <a href="#">Season 1</a></h3><ul>${card(next, "Title of " + next)}</ul></div>` : ""}
</body></html>`;
const listPage = `<!doctype html><html><head><title>Show</title>${CSS}</head><body><header>Header</header><ul>${card("ep-one","One")}${card("ep-two","Two")}${card("ep-three","Three")}</ul></body></html>`;
// ep-two: the player pauses 3 s before the end and never fires "ended" (like a stalled stream).
// ep-three: the player only announces the end through its postMessage API.
const MODES = { "ep-two": "pause", "ep-three": "postmsg" };
const embedPage = `<!doctype html><html><body style="margin:0;background:#000"><video autoplay muted playsinline src="https://embed.vhx.tv/media.webm" style="width:100%;height:100%"></video>
<script>
const mode = new URLSearchParams(location.search).get("mode");
const v = document.querySelector("video");
let sent = false;
v.addEventListener("timeupdate", () => {
  if (mode === "pause" && v.duration - v.currentTime < 3) v.pause();
  if (mode === "postmsg" && v.currentTime > 6 && !sent) { sent = true; parent.postMessage(JSON.stringify({ method: "ended" }), "*"); }
});
</script></body></html>`;

function route(url) {
  const u = new URL(url);
  if (u.hostname === "embed.vhx.tv") {
    if (u.pathname === "/media.webm") return ["video/webm", VIDEO];
    return ["text/html", embedPage];
  }
  if (u.hostname === "watch.dropout.tv") {
    const m = u.pathname.match(/\/videos\/([^/]+)/);
    if (m) {
      const order = ["ep-one", "ep-two", "ep-three", "ep-four"];
      return ["text/html", epPage(m[1], order[order.indexOf(m[1]) + 1])];
    }
    return ["text/html", listPage];
  }
  return null;
}

const ws = new WebSocket(`ws://127.0.0.1:${PORT}/session`);
let nextId = 0;
const pending = new Map();
ws.onmessage = async (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id);
    pending.delete(m.id);
    m.type === "error" ? rej(new Error(`${m.error}: ${m.message}`)) : res(m.result);
  }
  if (m.type === "event" && m.method === "network.beforeRequestSent" && m.params.isBlocked) {
    const r = route(m.params.request.url);
    const request = m.params.request.request;
    if (!r) return send("network.continueRequest", { request }).catch(() => {});
    const [ct, body] = r;
    send("network.provideResponse", {
      request, statusCode: 200, reasonPhrase: "OK",
      headers: [{ name: "content-type", value: { type: "string", value: ct } }],
      body: { type: "base64", value: Buffer.from(body).toString("base64") },
    }).catch((err) => console.error("provide", err.message));
  }
};
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++nextId;
  pending.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method, params }));
});
await new Promise((r) => (ws.onopen = r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail !== undefined ? "  — " + JSON.stringify(detail) : ""}`);
  if (!ok) failures++;
};

await send("session.new", { capabilities: {} });
await send("webExtension.install", { extensionData: { type: "base64", value: ZIP } });
await send("session.subscribe", { events: ["network.beforeRequestSent"] });
await send("network.addIntercept", {
  phases: ["beforeRequestSent"],
  urlPatterns: [{ type: "pattern", hostname: "watch.dropout.tv" }, { type: "pattern", hostname: "embed.vhx.tv" }],
});
const top = (await send("browsingContext.create", { type: "tab" })).context;
await send("browsingContext.setViewport", { context: top, viewport: { width: 1600, height: 900 } });

const evalIn = async (context, expr) => {
  const r = await send("script.evaluate", { expression: `(async () => JSON.stringify(await (async () => { ${expr} })()))()`, target: { context }, awaitPromise: true });
  if (r.type === "exception") throw new Error("eval: " + JSON.stringify(r.exceptionDetails.text));
  return JSON.parse(r.result.value);
};
const frame = async () => {
  const t = await send("browsingContext.getTree", { root: top });
  return t.contexts[0].children[0]?.context;
};
const nav = (url) => send("browsingContext.navigate", { context: top, url, wait: "complete" });
const shot = async (name) => {
  const r = await send("browsingContext.captureScreenshot", { context: top });
  writeFileSync(`${DIR}/${name}.png`, Buffer.from(r.data, "base64"));
};
const vid = async (expr = "") => evalIn(await frame(), `const v = document.querySelector("video"); ${expr}; return { t: v.currentTime, d: v.duration, muted: v.muted, paused: v.paused, vol: v.volume };`);

// 1. Fresh episode: theater size; sound blocked by the browser -> hint toast; clicking it turns sound on.
await nav("https://watch.dropout.tv/show/season:1/videos/ep-one");
await sleep(3000);
let v = await vid();
check("plays from start (muted: browser blocks audible autoplay here)", !v.paused && v.t < 10, v);
const hint = await evalIn(top, `const b = [...document.querySelectorAll(".dq-toast button")].find(b => b.textContent === "Turn sound on"); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };`);
check("blocked sound shows hint toast with button", !!hint, hint);
const theater = await evalIn(top, `const e = document.querySelector("#watch-player .embed"); return { cls: document.documentElement.className, h: e.getBoundingClientRect().height, vh: innerHeight };`);
check("theater: player fills window under header", theater.cls.includes("dq-theater") && Math.abs(theater.h - (theater.vh - 70)) < 3, theater);
await shot("1-theater");
if (hint) {
  await send("input.performActions", { context: top, actions: [{ type: "pointer", id: "mouse", actions: [
    { type: "pointerMove", x: hint.x, y: hint.y }, { type: "pointerDown", button: 0 }, { type: "pointerUp", button: 0 }] }] });
  await sleep(1000);
  v = await vid();
  check("'Turn sound on' unmutes and keeps playing", !v.muted && !v.paused, v);
}

// 2. Seek to 40s, pause, then reload (like Zen restoring an unloaded tab).
await vid("v.currentTime = 40; await new Promise(r => v.addEventListener('seeked', r, {once:true})); v.pause()");
await sleep(800);
await nav("https://watch.dropout.tv/show/season:1/videos/ep-one");
await sleep(3500);
v = await vid();
check("reload resumes at 40s", Math.abs(v.t - 40) < 3, v);
check("reload keeps it paused (was paused)", v.paused, v);

// 3. Progress bars on the list page.
await nav("https://watch.dropout.tv/show");
await sleep(1000);
let bars = await evalIn(top, `return [...document.querySelectorAll(".browse-image-container")].map(b => ({ bar: !!b.querySelector(".dq-bar"), w: b.querySelector(".dq-fill")?.style.width, watched: b.classList.contains("dq-watched") }));`);
check("ep-one shows ~44% bar", bars[0].bar && Math.abs(parseFloat(bars[0].w) - 44.4) < 3, bars[0]);
check("ep-two has no bar", !bars[1].bar, bars[1]);
await shot("2-cards");

// 4. Play to the end -> countdown toast -> goes to ep-two.
await nav("https://watch.dropout.tv/show/season:1/videos/ep-one");
await sleep(3000);
await vid("v.currentTime = 87; await v.play()");
await sleep(4500);
const toast = await evalIn(top, `return [...document.querySelectorAll(".dq-toast")].map(t => t.textContent).find(t => t.includes("Up next")) || null;`);
check("end shows Up Next toast", !!toast && toast.includes("Title of ep-two"), toast);
await shot("3-upnext");
await sleep(5000);
const loc = await evalIn(top, `return location.pathname;`);
check("autoplay navigates to ep-two", loc.endsWith("/videos/ep-two"), loc);
await sleep(2500);
v = await vid();
check("ep-two starts from 0 and plays", v.t < 10 && !v.paused, v);

// 5. Fresh navigation to an in-progress video plays (not paused), and ep-one now shows watched.
await nav("https://watch.dropout.tv/show");
await sleep(1000);
bars = await evalIn(top, `return [...document.querySelectorAll(".browse-image-container")].map(b => ({ w: b.querySelector(".dq-fill")?.style.width, watched: b.classList.contains("dq-watched") }));`);
check("ep-one marked watched", bars[0].watched && bars[0].w === "100%", bars[0]);
check("ep-two has a bar", !!bars[1].w, bars[1]);
await shot("4-watched");

// 6. A watched video starts from the beginning, not the end.
await nav("https://watch.dropout.tv/show/season:1/videos/ep-one");
await sleep(3000);
v = await vid();
check("watched video restarts from 0", v.t < 10 && !v.paused, v);

// 7. Player pauses just before the end without "ended" -> still counts as the end.
await nav("https://watch.dropout.tv/show/season:1/videos/ep-two");
await sleep(3000);
await vid("v.currentTime = 80; await v.play()");
await sleep(10000);
console.log("    ep-two player after stall:", JSON.stringify(await vid()));
let upnext = await evalIn(top, `return [...document.querySelectorAll(".dq-toast")].map(t => t.textContent).find(t => t.includes("Up next")) || null;`);
check("stalled/paused near end still starts Up Next", !!upnext && upnext.includes("ep-three"), upnext);

// 8. Player API postMessage {"method":"ended"} alone starts Up Next.
await nav("https://watch.dropout.tv/show/season:1/videos/ep-three");
await sleep(8000);
upnext = await evalIn(top, `return [...document.querySelectorAll(".dq-toast")].map(t => t.textContent).find(t => t.includes("Up next")) || null;`);
check("player API 'ended' message starts Up Next", !!upnext && upnext.includes("ep-four"), upnext);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASSED");
await send("session.end").catch(() => {});
process.exit(failures ? 1 : 0);

// The <video> lives in a cross-origin player iframe (embed.vhx.tv, sometimes
// with player.vimeo.com inside it). This relays messages between it and the
// top dropout.tv page in the same tab, which knows which video it is.
browser.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || !sender.tab) return;
  const tabId = sender.tab.id;

  if (msg.toTop && sender.frameId !== 0) {
    return browser.tabs
      .sendMessage(tabId, msg, { frameId: 0 })
      .catch(() => null); // top isn't a dropout page (or not ready yet)
  }

  if (msg.toFrames && sender.frameId === 0) {
    // No frameId: delivered to every frame in the tab.
    browser.tabs.sendMessage(tabId, msg).catch(() => {});
  }
});

(async () => {
  const settings = await DQ.settings();
  for (const box of document.querySelectorAll("input[data-key]")) {
    box.checked = !!settings[box.dataset.key];
    box.addEventListener("change", async () => {
      settings[box.dataset.key] = box.checked;
      await browser.storage.local.set({ settings });
    });
  }

  async function progressKeys() {
    return Object.keys(await browser.storage.local.get(null)).filter((k) => k.startsWith("p:"));
  }
  const showCount = async () => {
    const n = (await progressKeys()).length;
    document.getElementById("count").textContent = `${n} video${n === 1 ? "" : "s"} tracked.`;
  };
  showCount();

  document.getElementById("clear").addEventListener("click", async (e) => {
    if (e.target.dataset.armed !== "1") {
      e.target.dataset.armed = "1";
      e.target.textContent = "Click again to clear";
      return;
    }
    await browser.storage.local.remove(await progressKeys());
    e.target.dataset.armed = "";
    e.target.textContent = "Cleared";
    showCount();
  });
})();

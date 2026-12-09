// Runs on PoE2 trade search pages. Reads the first listing prices from the page that is already
// loaded (no extra requests) and hands them to the background script, which forwards them to the
// app only if the tab was opened by the app. Sends once per page load.
(() => {
  const ext = globalThis.browser ?? globalThis.chrome;
  if (window.__poe2benchPrices) return;
  window.__poe2benchPrices = true;

  const MAX = 5, SETTLE_MS = 1500, TIMEOUT_MS = 20000, TICK_MS = 500;

  // "Exact Price: 1×Exalted Orb" -> { amount: 1, currency: "Exalted Orb" }
  function parse(text) {
    const m = text.replace(/\s+/g, " ").match(/(\d[\d.,]*)\s*[×x]\s*(.+?)\s*$/i);
    if (!m) return null;
    const amount = parseFloat(m[1].replace(",", "."));
    return Number.isFinite(amount) ? { amount, currency: m[2] } : null;
  }
  // Cheapest first (the site sorts by price). Each row carries a stable listing id in data-id.
  function read() {
    const out = [];
    for (const row of document.querySelectorAll(".resultset > .row")) {
      const el = row.querySelector(".price");
      const p = el && parse(el.innerText || el.textContent || "");
      if (p && row.dataset.id) out.push({ id: row.dataset.id, ...p });
      if (out.length >= MAX) break;
    }
    return out;
  }

  const start = Date.now();
  let firstSeen = 0;
  const timer = setInterval(() => {
    const prices = read();
    const now = Date.now();
    if (prices.length && !firstSeen) firstSeen = now;
    const done = prices.length >= MAX || (firstSeen && now - firstSeen >= SETTLE_MS) || now - start >= TIMEOUT_MS;
    if (!done) return;
    clearInterval(timer);
    ext.runtime.sendMessage({ type: "prices", items: prices });
  }, TICK_MS);
})();

// Cross-browser (Chrome/Edge/Opera/GX/Firefox, MV3). Only talks to the local PoE2 Bench app.
const ext = globalThis.browser ?? globalThis.chrome;
const PORT = 47219;
const norm = (u) => { try { const x = new URL(u); return x.origin + x.pathname.replace(/\/$/, "") + x.search; } catch { return u; } };
const path = (u) => { try { return new URL(u).pathname.replace(/\/$/, ""); } catch { return u; } };

let ws = null;
let status = "ยังไม่ได้ใส่ token";   // shown in the popup
const expected = [];        // URLs the app says it opened
const tracked = new Set();  // tab ids matched to those URLs
const tabLink = new Map();  // tab id -> the library URL the app opened it from

const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));

async function connect() {
  if (ws && ws.readyState <= 1) return;
  const { token } = await ext.storage.local.get("token");
  if (!token) { status = "ยังไม่ได้ใส่ token"; return; }
  status = "กำลังเชื่อมต่อ…";
  ws = new WebSocket(`ws://127.0.0.1:${PORT}/?token=${encodeURIComponent(token)}`);
  ws.onopen = () => { status = "เชื่อมต่อแล้ว"; send({ type: "hello", browser: navigator.userAgent, version: ext.runtime.getManifest().version }); };
  ws.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    if (m.cmd === "expect") expected.push(m.url);
    if (m.cmd === "close_url" && typeof m.url === "string") {
      // The app found nothing new on this search: close only the tabs it opened for that URL.
      const ids = [...tabLink].filter(([id, u]) => tracked.has(id) && u === m.url).map(([id]) => id);
      if (ids.length) await ext.tabs.remove(ids);
    }
    if (m.cmd === "close_all") {
      const ids = [...tracked];
      tracked.clear();
      tabLink.clear();
      expected.length = 0;
      if (ids.length) await ext.tabs.remove(ids);
    }
  };
  ws.onerror = () => { status = "เชื่อมต่อไม่ได้ · แอปต้องเปิดอยู่ และ token ต้องตรงกับในแอป"; };
  ws.onclose = (e) => { ws = null; if (status === "เชื่อมต่อแล้ว") status = `หลุดการเชื่อมต่อ (code ${e.code})`; };
}

ext.tabs.onUpdated.addListener((id, change, tab) => {
  const url = change.url ?? tab.pendingUrl;
  if (!url || tracked.has(id)) return;
  // exact match first; fall back to same path (site may re-add/strip the query)
  let i = expected.findIndex((u) => norm(u) === norm(url));
  if (i < 0) i = expected.findIndex((u) => path(u) === path(url));
  if (i < 0) return;
  tabLink.set(id, expected[i]);
  expected.splice(i, 1);
  tracked.add(id);
  send({ type: "tab", event: "opened", url });
});
ext.tabs.onRemoved.addListener((id) => {
  tabLink.delete(id);
  if (tracked.delete(id)) send({ type: "tab", event: "closed" });
});
// Tell the app which of its tabs the user is looking at, so its "last tab" card can follow.
ext.tabs.onActivated.addListener(({ tabId }) => {
  const url = tabLink.get(tabId);
  if (url) send({ type: "active", url });
});
// Prices read by content.js: forward only for tabs the app opened, and only well-formed values.
ext.runtime.onMessage.addListener((m, sender, reply) => {
  if (m?.type === "status") { reply({ status, version: ext.runtime.getManifest().version }); return; }
  if (m?.type !== "prices" || !Array.isArray(m.items)) return;
  const url = tabLink.get(sender.tab?.id);
  if (!url) return;
  const items = m.items.slice(0, 5)
    .filter((p) => p && typeof p.id === "string" && p.id.length <= 80 && Number.isFinite(p.amount) && typeof p.currency === "string")
    .map((p) => ({ id: p.id, amount: p.amount, currency: p.currency.slice(0, 60) }));
  send({ type: "prices", url, prices: items.slice(0, 3).map(({ amount, currency }) => ({ amount, currency })), items });
});
ext.storage.onChanged.addListener(() => { if (ws) ws.close(); connect(); });
ext.alarms.create("reconnect", { periodInMinutes: 0.5 });
ext.alarms.onAlarm.addListener(connect);
connect();

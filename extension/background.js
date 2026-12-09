// Cross-browser (Chrome/Edge/Opera/GX/Firefox, MV3). Only talks to the local PoE2 Bench app.
const ext = globalThis.browser ?? globalThis.chrome;
const PORT = 47219;
const norm = (u) => { try { const x = new URL(u); return x.origin + x.pathname.replace(/\/$/, "") + x.search; } catch { return u; } };
const path = (u) => { try { return new URL(u).pathname.replace(/\/$/, ""); } catch { return u; } };

let ws = null;
const expected = [];        // URLs the app says it opened
const tracked = new Set();  // tab ids matched to those URLs

const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));

async function connect() {
  if (ws && ws.readyState <= 1) return;
  const { token } = await ext.storage.local.get("token");
  if (!token) return;
  ws = new WebSocket(`ws://127.0.0.1:${PORT}/?token=${encodeURIComponent(token)}`);
  ws.onopen = () => send({ type: "hello", browser: navigator.userAgent });
  ws.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    if (m.cmd === "expect") expected.push(m.url);
    if (m.cmd === "close_all") {
      const ids = [...tracked];
      tracked.clear();
      expected.length = 0;
      if (ids.length) await ext.tabs.remove(ids);
    }
  };
  ws.onclose = () => { ws = null; };
}

ext.tabs.onUpdated.addListener((id, change, tab) => {
  const url = change.url ?? tab.pendingUrl;
  if (!url || tracked.has(id)) return;
  // exact match first; fall back to same path (site may re-add/strip the query)
  let i = expected.findIndex((u) => norm(u) === norm(url));
  if (i < 0) i = expected.findIndex((u) => path(u) === path(url));
  if (i < 0) return;
  expected.splice(i, 1);
  tracked.add(id);
  send({ type: "tab", event: "opened", url });
});
ext.tabs.onRemoved.addListener((id) => {
  if (tracked.delete(id)) send({ type: "tab", event: "closed" });
});
ext.storage.onChanged.addListener(() => { if (ws) ws.close(); connect(); });
ext.alarms.create("reconnect", { periodInMinutes: 0.5 });
ext.alarms.onAlarm.addListener(connect);
connect();

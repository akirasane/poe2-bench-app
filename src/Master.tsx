import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { useStatNames } from "./statNames";
import type { LinkView, Master as M, StatsStatus } from "./types";
import { btnPrimary, btnSm, ctl, Panel } from "./ui";

type Tab = "league" | "cat" | "tag" | "alias";
const TABS: [Tab, string][] = [["league", "League"], ["cat", "Category"], ["tag", "Tag"], ["alias", "Stat alias"]];
const empty: M = { leagues: [], default_league: "", categories: [], tags: [], aliases: [], stats: { auto: true, days: 7 }, rates: { auto: true, hours: 24, league: "", unit: "divine", warn_stale: true, stale_hours: 24 } };
const KIND: Record<string, string> = { season: "ซีซัน", permanent: "ถาวร" };

const HELP: Record<Tab, { title: string; body: string; used: string[]; heads: [string, string, string] }> = {
  league: {
    title: "League ถูกอ่านจาก URL", heads: ["League", "ประเภท", "สถานะ"],
    body: "แอปไม่เดา league เอง ค่าที่ลงทะเบียนไว้ใช้ทำ dropdown และเลือกเป็น default ระบบเพิ่ม league ที่เจอใน Library ให้เองตอนเปิดหน้านี้",
    used: ["Library: ตัวกรอง League", "Library: เปลี่ยน league ทีละหลายลิงก์", "Modal จัดการ URL: เปลี่ยน league ที่เลือก"],
  },
  cat: {
    title: "id ต้องตรงกับ trade API", heads: ["Category id", "ชื่อแสดงผล", "สถานะ"],
    body: "ชื่อแสดงผลใช้แสดงใน Library แทน id เช่น armour.helmet เป็น Helmet ตัว id ใช้ตอนสร้าง query จึงแก้ไม่ได้ (ลบแล้วเพิ่มใหม่)",
    used: ["Library: ตัวกรองและจัดกลุ่มตาม Category", "ชื่อสั้นของแถวใน Library"],
  },
  tag: {
    title: "ตัวช่วยสะกด tag", heads: ["Tag", "สี", "สถานะ"],
    body: "รายการ tag แสดงเป็นตัวเลือกตอนเพิ่ม tag ใน Library กันสะกดผิดเช่น crit กับ Crit (ไม่ตัดตัวพิมพ์เล็ก/ใหญ่)",
    used: ["Library: ช่องเพิ่ม tag (รายการแนะนำ)"],
  },
  alias: {
    title: "ชื่อสั้นของ stat", heads: ["Stat", "ชื่อสั้น", "สถานะ"],
    body: "ชื่อเต็มมาจาก stat list ที่แอปแคชไว้ (stats.json) ที่นี่ตั้งแค่ชื่อย่อที่ใช้บน chip และใน stat filter ถ้าไม่ตั้ง แอปตัดคำนำหน้าให้เอง",
    used: ["Library: chip ในแถวและรายการ stat ด้านซ้าย"],
  },
};

type Row = { key: string; c1: string; c2: string; swatch?: string; status: string; archived: boolean; isDefault?: boolean; uses: number; archive?: () => void; del: () => void; makeDefault?: () => void };

export default function Master() {
  const [m, setM] = useState<M>(empty);
  const [links, setLinks] = useState<LinkView[]>([]);
  const [tab, setTab] = useState<Tab>("league");
  const [n1, setN1] = useState("");
  const [n2, setN2] = useState("");
  const [kind, setKind] = useState("season");
  const [pick, setPick] = useState("");
  const [msg, setMsg] = useState("");
  const [arm, setArm] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [keep, setKeep] = useState(true);

  const load = () => {
    void api.get().then((l) => setLinks(l.links));
    void api.masterGet().then((x) => setM(x)).catch((e) => setMsg(String(e)));
  };
  useEffect(load, []);
  useEffect(() => { if (!arm) return; const t = setTimeout(() => setArm(""), 3000); return () => clearTimeout(t); }, [arm]);
  const [reload, setReload] = useState(0);
  const names = useStatNames(m.aliases, reload);

  const commit = async (next: M, ok: string) => {
    try { setM(await api.masterSave(next)); setMsg(ok); } catch (e) { setMsg(String(e)); }
  };
  const liveLeagues = m.leagues.filter((l) => !l.archived).map((l) => l.name);
  useEffect(() => {
    setFrom((v) => (m.leagues.some((l) => l.name === v) ? v : m.leagues[0]?.name ?? ""));
    setTo((v) => (liveLeagues.includes(v) ? v : m.default_league || liveLeagues[0] || ""));
  }, [m]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows: Row[] = useMemo(() => {
    const askDel = (id: string, run: () => void) => () => { if (arm !== id) return setArm(id); setArm(""); run(); };
    const st = (a: boolean) => (a ? "เก็บถาวร" : "ใช้งาน");
    if (tab === "league") return m.leagues.map((l) => ({
      key: l.name, c1: l.name, c2: KIND[l.kind] ?? l.kind, archived: l.archived, isDefault: m.default_league === l.name,
      status: m.default_league === l.name ? "ใช้งาน · default" : st(l.archived), uses: links.filter((x) => x.league === l.name).length,
      makeDefault: () => void commit({ ...m, default_league: l.name }, `${l.name} เป็น league เริ่มต้นแล้ว`),
      archive: () => void commit({ ...m, leagues: m.leagues.map((x) => (x === l ? { ...x, archived: !x.archived } : x)) }, `${l.archived ? "คืนค่า" : "เก็บถาวร"} ${l.name}`),
      del: askDel(`league|${l.name}`, () => void commit({ ...m, leagues: m.leagues.filter((x) => x !== l) }, `ลบ ${l.name} แล้ว`)),
    }));
    if (tab === "cat") return m.categories.map((c) => ({
      key: c.id, c1: c.id, c2: c.label, archived: c.archived, status: st(c.archived), uses: links.filter((x) => x.cat === c.id).length,
      archive: () => void commit({ ...m, categories: m.categories.map((x) => (x === c ? { ...x, archived: !x.archived } : x)) }, `${c.archived ? "คืนค่า" : "เก็บถาวร"} ${c.id}`),
      del: askDel(`cat|${c.id}`, () => void commit({ ...m, categories: m.categories.filter((x) => x !== c) }, `ลบ ${c.id} แล้ว`)),
    }));
    if (tab === "tag") return m.tags.map((t) => ({
      key: t.name, c1: t.name, c2: t.color || "-", swatch: t.color, archived: t.archived, status: st(t.archived),
      uses: links.filter((x) => x.tags.some((y) => y.toLowerCase() === t.name.toLowerCase())).length,
      archive: () => void commit({ ...m, tags: m.tags.map((x) => (x === t ? { ...x, archived: !x.archived } : x)) }, `${t.archived ? "คืนค่า" : "เก็บถาวร"} ${t.name}`),
      del: askDel(`tag|${t.name}`, () => void commit({ ...m, tags: m.tags.filter((x) => x !== t) }, `ลบ ${t.name} แล้ว`)),
    }));
    return m.aliases.map((a) => ({
      key: a.id, c1: names.full(a.id), c2: a.short, archived: false, status: names.missing(a.id) ? "ไม่พบใน stat list" : "ใช้งาน",
      uses: links.filter((x) => x.bd?.stats.some((s) => s.id === a.id)).length,
      del: askDel(`alias|${a.id}`, () => void commit({ ...m, aliases: m.aliases.filter((x) => x !== a) }, "ลบชื่อสั้นแล้ว")),
    }));
  }, [tab, m, links, arm, names]); // eslint-disable-line react-hooks/exhaustive-deps

  const dupe = (list: string[], v: string) => list.some((x) => x.toLowerCase() === v.toLowerCase());
  async function add() {
    const a = n1.trim(), b = n2.trim();
    if (tab === "alias") {
      if (!pick || !b) return setMsg("เลือก stat และใส่ชื่อสั้น");
      if (m.aliases.some((x) => x.id === pick)) return setMsg("stat นี้มีชื่อสั้นแล้ว");
      await commit({ ...m, aliases: [...m.aliases, { id: pick, short: b }] }, "เพิ่มแล้ว");
      setPick(""); setN1(""); setN2(""); return;
    }
    if (!a) return setMsg("ใส่ชื่อก่อน");
    if (tab === "league") {
      if (dupe(m.leagues.map((x) => x.name), a)) return setMsg(`มี "${a}" อยู่แล้ว`);
      await commit({ ...m, leagues: [...m.leagues, { name: a, kind, archived: false }] }, `เพิ่ม ${a} แล้ว`);
    } else if (tab === "cat") {
      if (dupe(m.categories.map((x) => x.id), a)) return setMsg(`มี "${a}" อยู่แล้ว`);
      await commit({ ...m, categories: [...m.categories, { id: a, label: b || a.split(".").pop() || a, archived: false }] }, `เพิ่ม ${a} แล้ว`);
    } else {
      if (dupe(m.tags.map((x) => x.name), a)) return setMsg(`มี "${a}" อยู่แล้ว`);
      await commit({ ...m, tags: [...m.tags, { name: a, color: b, archived: false }] }, `เพิ่ม ${a} แล้ว`);
    }
    setN1(""); setN2("");
  }

  const moveCount = links.filter((l) => l.league === from && l.kind !== "other").length;
  async function migrate() {
    if (!from || !to || from === to || !moveCount) return setMsg("ไม่มีอะไรให้ย้าย");
    const ids = links.filter((l) => l.league === from && l.kind !== "other").map((l) => l.id);
    try {
      const r = await api.changeLeague(ids, keep ? [to, from] : [to], keep);
      setMsg(`ย้าย ${r.changed} ลิงก์ไป ${to}${keep ? ` · เก็บสำเนาไว้ ${r.added}` : ""}`);
      load();
    } catch (e) { setMsg(String(e)); }
  }

  const H = HELP[tab];
  const hits = tab === "alias" && n1.trim().length >= 2 ? names.stats.filter((s) => s.text.toLowerCase().includes(n1.trim().toLowerCase())).slice(0, 8) : [];
  const count = (t: Tab) => (t === "league" ? m.leagues.length : t === "cat" ? m.categories.length : t === "tag" ? m.tags.length : m.aliases.length);
  const addLabels: Record<Tab, [string, string, string, string]> = {
    league: ["League ใหม่", "เช่น ชื่อ league ซีซันใหม่", "ประเภท", ""],
    cat: ["Category id", "เช่น armour.helmet", "ชื่อแสดงผล", "เช่น Helmet"],
    tag: ["Tag ใหม่", "เช่น budget", "สี (hex)", "#ff5b1f"],
    alias: ["ค้นหา stat", "เช่น Critical Hit Chance", "ชื่อสั้น", "เช่น Spell crit chance"],
  };
  const [l1, h1, l2, h2] = addLabels[tab];

  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-1" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`btn ${tab === k ? "!bg-accent !border-accent !text-ink font-semibold" : ""}`}
            onClick={() => { setTab(k); setMsg(""); setArm(""); setN1(""); setN2(""); setPick(""); }}>
            {label} <span className="font-mono text-[11px] opacity-70">{count(k)}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-4 items-start">
        <div className="flex-[999_1_560px] min-w-0 flex flex-col gap-3">
          {tab === "alias" && <StatList m={m} status={names.status} commit={commit} onChanged={() => setReload((n) => n + 1)} setMsg={setMsg} />}
          <div className="panel p-3 flex flex-wrap items-end gap-2">
            <div className="flex-1 basis-56 flex flex-col gap-1">
              <label htmlFor="m-n1" className="label">{l1}</label>
              <input id="m-n1" className={ctl} value={n1} placeholder={h1} onChange={(e) => { setN1(e.target.value); if (tab === "alias") setPick(""); }} />
              {hits.length > 0 && !pick && (
                <ul className="border border-bone/15 bg-panel max-h-44 overflow-auto">
                  {hits.map((h) => <li key={h.id}><button className="w-full text-left px-3 py-1 text-xs hover:bg-accent hover:text-ink cursor-pointer" onClick={() => { setPick(h.id); setN1(h.text); }}>{h.text}</button></li>)}
                </ul>
              )}
            </div>
            <div className="flex-1 basis-48 flex flex-col gap-1">
              <label htmlFor="m-n2" className="label">{l2}</label>
              {tab === "league" ? (
                <select id="m-n2" className={ctl} value={kind} onChange={(e) => setKind(e.target.value)}><option value="season">ซีซัน</option><option value="permanent">ถาวร</option></select>
              ) : <input id="m-n2" className={ctl} value={n2} placeholder={h2} onChange={(e) => setN2(e.target.value)} />}
            </div>
            <button className={btnPrimary} onClick={() => void add()}>เพิ่ม</button>
            <span role="status" className="basis-full font-mono text-xs min-h-4 text-ok">{msg}</span>
          </div>

          <div className="panel overflow-x-auto">
            <div className="min-w-[640px]">
              <div className="flex gap-3 px-3.5 py-2 bg-raise border-b border-bone/15 label">
                <span className="flex-[2_1_0] min-w-0">{H.heads[0]}</span><span className="flex-[2_1_0] min-w-0">{H.heads[1]}</span><span className="flex-1">{H.heads[2]}</span>
                <span className="w-28 text-right">ถูกใช้โดย</span><span className="w-64" />
              </div>
              {rows.map((r) => (
                <div key={r.key} data-testid="mrow" className={`flex gap-3 items-center px-3.5 py-2.5 border-b border-bone/10 ${r.archived ? "opacity-55" : ""}`}>
                  <span className="flex-[2_1_0] min-w-0 flex items-center gap-2">
                    {r.swatch && <span className="inline-block w-3 h-3 shrink-0" style={{ background: r.swatch }} />}
                    <b className="font-semibold truncate">{r.c1}</b>
                    {r.isDefault && <span className="font-mono text-[10px] bg-accent text-ink px-1.5">DEFAULT</span>}
                  </span>
                  <span className="flex-[2_1_0] min-w-0 text-soft truncate">{r.c2}</span>
                  <span className={`flex-1 font-mono text-xs ${r.archived ? "text-mute" : "text-ok"}`}>{r.status}</span>
                  <span className="w-28 text-right font-mono text-xs">{r.uses} ลิงก์</span>
                  <span className="w-64 flex gap-1 justify-end">
                    {r.makeDefault && !r.archived && !r.isDefault && <button className={btnSm} onClick={r.makeDefault}>ตั้ง default</button>}
                    {r.archive && <button className={btnSm} onClick={r.archive}>{r.archived ? "คืนค่า" : "เก็บถาวร"}</button>}
                    <button className={`btn btn-danger btn-sm`} disabled={r.uses > 0} title={r.uses > 0 ? `ถูกใช้ ${r.uses} ลิงก์ · ย้ายหรือเก็บถาวรแทน` : "ลบรายการนี้"} onClick={r.del}>
                      {arm === `${tab}|${r.key}` ? "กดอีกครั้งเพื่อลบ" : "ลบ"}
                    </button>
                  </span>
                </div>
              ))}
              {!rows.length && <div className="py-8 text-center text-mute">ยังไม่มีรายการ</div>}
            </div>
          </div>
          <p className="text-xs text-mute">ลบได้เฉพาะรายการที่ไม่มีลิงก์ใช้อยู่ · รายการที่ถูกใช้ให้ “เก็บถาวร” (ซ่อนจากตัวเลือก ลิงก์เดิมไม่เสีย) หรือย้ายลิงก์ก่อน</p>
        </div>

        <aside className="flex-1 basis-80 max-w-md min-w-0 flex flex-col gap-3">
          {tab === "league" && (
            <Panel title="ขึ้นซีซันใหม่" className="!border-accent/50">
              <p className="text-xs text-soft">ย้ายลิงก์จาก league เก่าไปใหม่ในคลิกเดียว (สลับ league ใน path ของ URL ผลค้นหาไม่เปลี่ยน)</p>
              <label className="flex flex-col gap-1.5"><span className="label">จาก</span>
                <select className={ctl} value={from} onChange={(e) => setFrom(e.target.value)}>{m.leagues.map((l) => <option key={l.name}>{l.name}</option>)}</select></label>
              <label className="flex flex-col gap-1.5"><span className="label">ไป</span>
                <select className={ctl} value={to} onChange={(e) => setTo(e.target.value)}>{liveLeagues.map((l) => <option key={l}>{l}</option>)}</select></label>
              <label className="flex items-center gap-2 text-xs cursor-pointer"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />เก็บสำเนาไว้ใน league เก่าด้วย</label>
              <div className="border border-dashed border-bone/25 p-2.5 font-mono text-xs text-soft">จะย้าย <b className="text-accent">{moveCount}</b> ลิงก์ · ลิงก์ non-trade ไม่ถูกแตะ</div>
              <button className={btnPrimary} disabled={!moveCount || from === to} onClick={() => void migrate()}>
                {from === to ? "เลือก league คนละอัน" : `ย้าย ${moveCount} ลิงก์ ไป ${to}`}
              </button>
            </Panel>
          )}
          <div className="panel p-3.5 flex flex-col gap-2"><b className="font-semibold">{H.title}</b><span className="text-xs text-soft leading-relaxed">{H.body}</span></div>
          <div className="panel p-3.5 flex flex-col gap-2">
            <b className="font-semibold">ใช้ที่ไหน</b>
            <ul className="list-disc pl-4 text-xs text-soft leading-relaxed">{H.used.map((u) => <li key={u}>{u}</li>)}</ul>
          </div>
        </aside>
      </div>
    </section>
  );
}


const ago = (ms: number) => {
  const d = Math.floor((Date.now() - ms) / 86_400_000);
  return d <= 0 ? "วันนี้" : `${d} วันก่อน`;
};

/** The cached trade stat list: when it was fetched, manual refresh, auto re-check settings, what the last refreshes changed. */
function StatList({ m, status, commit, onChanged, setMsg }: {
  m: M; status: StatsStatus | null; commit: (next: M, ok: string) => Promise<void>; onChanged: () => void; setMsg: (s: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const d = status?.diff;
  async function refresh() {
    setBusy(true);
    try {
      const s = await api.statsRefresh();
      const x = s.diff;
      setMsg(x ? `อัปเดต stat list แล้ว · เพิ่ม ${x.added} · หาย ${x.removed.length} · เปลี่ยนข้อความ ${x.changed.length}` : "อัปเดต stat list แล้ว · ไม่มีอะไรเปลี่ยน");
      onChanged();
    } catch (e) { setMsg(`ดึง stat list ไม่ได้ (ใช้ของเดิมต่อ): ${e}`); }
    setBusy(false);
  }
  return (
    <div className="panel p-3 flex flex-col gap-2.5" aria-label="stat list">
      <div className="flex flex-wrap items-center gap-3">
        <span className="label">Stat list (cache)</span>
        <span className="font-mono text-xs text-soft">
          {status && status.fetched_at ? `ดึงล่าสุด ${new Date(status.fetched_at).toLocaleString("th-TH")} (${ago(status.fetched_at)}) · ${status.count} stat` : "ยังไม่เคยดึง"}
        </span>
        <button className={`${btnPrimary} ml-auto`} disabled={busy} onClick={() => void refresh()}>{busy ? "กำลังดึง…" : "รีเฟรช stat list ตอนนี้"}</button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={m.stats.auto} onChange={(e) => void commit({ ...m, stats: { ...m.stats, auto: e.target.checked } }, e.target.checked ? "เปิดตรวจอัตโนมัติ" : "ปิดตรวจอัตโนมัติ")} />
          ตรวจอัตโนมัติตอนเปิดแอป เมื่อ cache เก่ากว่า
        </label>
        <input aria-label="จำนวนวัน" type="number" min={1} max={90} className={`${ctl} !h-8 w-16 font-mono`} value={m.stats.days} disabled={!m.stats.auto}
          onChange={(e) => void commit({ ...m, stats: { ...m.stats, days: Number(e.target.value) || 1 } }, "บันทึกแล้ว")} />
        <span className="text-soft">วัน (1–90) · ดึงไม่ได้จะใช้ของเดิมต่อ ไม่ทำให้แอปค้าง</span>
      </div>
      {d && (
        <div className="border border-accent/40 p-2.5 flex flex-col gap-1.5 text-xs">
          <span><b className="text-accent">การเปลี่ยนแปลงที่ยังไม่รับทราบ</b> · ล่าสุด {new Date(d.at).toLocaleString("th-TH")} · เพิ่ม {d.added} · หาย {d.removed.length} · เปลี่ยนข้อความ {d.changed.length}</span>
          {d.changed.slice(0, 5).map((c) => <span key={c.id} className="font-mono text-soft break-words">{c.old} → {c.new}</span>)}
          {d.changed.length > 5 && <span className="text-mute">และอีก {d.changed.length - 5} รายการ</span>}
          <span><button className={btnSm} onClick={() => void api.statsAck().then(onChanged)}>รับทราบ</button></span>
        </div>
      )}
    </div>
  );
}

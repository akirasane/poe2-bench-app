import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import type { BFilt, BGroup, BRange, BuilderState, Built, StatEntry } from "./types";

import { btn, btnDanger, btnPrimary, btnSm, ctl, Field, Panel } from "./ui";
const num = `${ctl} w-24 font-mono`;
const CATS = ["armour.helmet", "armour.chest", "armour.gloves", "armour.boots", "armour.shield", "armour.focus", "armour.buckler", "armour.quiver",
  "accessory.amulet", "accessory.ring", "accessory.belt", "weapon.bow", "weapon.crossbow", "weapon.wand", "weapon.staff", "weapon.warstaff",
  "weapon.sceptre", "weapon.spear", "weapon.flail", "weapon.onemace", "weapon.twomace", "weapon.talisman"];
const EQ = ["es", "ar", "ev", "block", "spirit", "dps", "pdps", "edps", "aps", "crit"];
const KINDS: [BGroup["type"], string][] = [["and", "AND (ครบทุกข้อ)"], ["not", "NOT (ไม่มี)"], ["count", "COUNT (ตรง ≥ N ข้อ)"], ["weight", "WEIGHT (น้ำหนักรวม ≥ N)"]];

const toNum = (v: string): number | null => (v.trim() === "" || isNaN(Number(v)) ? null : Number(v));

/** `onAdd` (modal use): receives the built URL instead of importing it into the library; returns a status message. */
export default function Builder({ onAdd, addLabel }: { onAdd?: (url: string) => Promise<string> | string; addLabel?: string } = {}) {
  const [s, setS] = useState<BuilderState | null>(null);
  const [out, setOut] = useState<Built | null>(null);
  const [gz, setGz] = useState(false);
  const [stats, setStats] = useState<StatEntry[]>([]);
  const [statErr, setStatErr] = useState("");
  const [q, setQ] = useState<Record<number, string>>({});
  const [imp, setImp] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => { api.builderDefault().then(setS); }, []);
  useEffect(() => { if (s) api.builderBuild(s, gz).then(setOut).catch((e) => setMsg(String(e))); }, [s, gz]);
  const loadStats = (refresh: boolean) =>
    api.statsLoad(refresh).then((x) => { setStats(x); setStatErr(""); }).catch((e) => setStatErr(String(e)));
  useEffect(() => { void loadStats(false); }, []);

  const byId = useMemo(() => new Map(stats.map((x) => [x.id, x])), [stats]);
  if (!s) return null;
  const set = (p: Partial<BuilderState>) => setS({ ...s, ...p });
  const setG = (i: number, fn: (g: BGroup) => BGroup) => set({ groups: s.groups.map((g, j) => (j === i ? fn(g) : g)) });
  const setF = (i: number, k: number, p: Partial<BFilt>) => setG(i, (g) => ({ ...g, filters: g.filters.map((f, j) => (j === k ? { ...f, ...p } : f)) }));

  const range = (label: string, r: BRange, on: (r: BRange) => void) => (
    <Field label={label}>
      <span className="flex gap-1">
        <input className={num} placeholder="min" aria-label={`${label} min`} value={r.min ?? ""} onChange={(e) => on({ ...r, min: toNum(e.target.value) })} />
        <input className={num} placeholder="max" aria-label={`${label} max`} value={r.max ?? ""} onChange={(e) => on({ ...r, max: toNum(e.target.value) })} />
      </span>
    </Field>
  );
  const sel = (label: string, v: string, opts: [string, string][], on: (v: string) => void) => (
    <Field label={label}>
      <select className={ctl} aria-label={label} value={v} onChange={(e) => on(e.target.value)}>{opts.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
    </Field>
  );
  const text = (label: string, v: string, on: (v: string) => void) => (
    <Field label={label}>
      <input className={`${ctl} w-56`} aria-label={label} value={v} onChange={(e) => on(e.target.value)} />
    </Field>
  );

  async function importUrl() {
    try { setS(await api.builderFromUrl(imp.trim())); setMsg("นำเข้าแล้ว"); } catch (e) { setMsg(String(e)); }
  }
  async function toLibrary() {
    if (!out) return;
    if (onAdd) { setMsg(await onAdd(out.url)); return; }
    const r = await api.import("Builder", out.url);
    setMsg(`เพิ่มเข้า Library แล้ว (ใหม่ ${r.added})`);
  }

  return (
    <section className="flex flex-col gap-5">
      <Panel title="นำเข้าจากลิงก์">
        <div className="flex gap-2 items-end flex-wrap">
          <Field label="นำเข้าจากลิงก์ (?q= / H4sI)" className="flex-1 min-w-72">
            <input className={ctl} aria-label="import url" value={imp} onChange={(e) => setImp(e.target.value)} placeholder="https://www.pathofexile.com/trade2/search/…" />
          </Field>
          <button className={btn} onClick={importUrl} disabled={!imp.trim()}>แกะลิงก์</button>
          <button className={btnDanger} onClick={() => api.builderDefault().then(setS)}>ล้างฟอร์ม</button>
        </div>
      </Panel>

      <Panel title="Item"><div className="flex gap-3 flex-wrap items-end">
        {text("League", s.league, (v) => set({ league: v }))}
        {sel("Status", s.status, [["securable", "Instant buyout"], ["online", "Online"], ["any", "Any"]], (v) => set({ status: v }))}
        {sel("Category", s.category, [["", "—"], ...CATS.map((c) => [c, c] as [string, string]), ["__custom", "กำหนดเอง…"]], (v) => set({ category: v }))}
        {s.category === "__custom" && text("Category id", s.custom_category, (v) => set({ custom_category: v }))}
        {sel("Rarity", s.rarity, [["", "—"], ["normal", "Normal"], ["magic", "Magic"], ["rare", "Rare"], ["unique", "Unique"], ["nonunique", "Non-unique"]], (v) => set({ rarity: v }))}
        {text("Name", s.name, (v) => set({ name: v }))}
        {text("Base type", s.type, (v) => set({ type: v }))}
      </div></Panel>

      <Panel title="Ranges"><div className="flex gap-3 flex-wrap items-end">
        {range("ilvl", s.ilvl, (r) => set({ ilvl: r }))}
        {range("Quality", s.qual, (r) => set({ qual: r }))}
        {range("Req. level", s.req_lvl, (r) => set({ req_lvl: r }))}
        {EQ.map((k) => range(k, s.eq[k] ?? { min: null, max: null }, (r) => set({ eq: { ...s.eq, [k]: r } })))}
      </div></Panel>

      <Panel title="Price & flags"><div className="flex gap-3 flex-wrap items-end">
        {range("Price", s.price, (r) => set({ price: r }))}
        {text("Currency", s.price_cur, (v) => set({ price_cur: v }))}
        {sel("Indexed", s.indexed, [["", "—"], ["1day", "1 วัน"], ["3days", "3 วัน"], ["1week", "1 สัปดาห์"], ["2weeks", "2 สัปดาห์"], ["1month", "1 เดือน"]], (v) => set({ indexed: v }))}
        {sel("Corrupted", s.corrupted, [["", "—"], ["true", "ใช่"], ["false", "ไม่"]], (v) => set({ corrupted: v }))}
        {sel("Identified", s.identified, [["", "—"], ["true", "ใช่"], ["false", "ไม่"]], (v) => set({ identified: v }))}
        {sel("Sort", s.sort, [["asc", "ราคาต่ำ→สูง"], ["desc", "ราคาสูง→ต่ำ"]], (v) => set({ sort: v }))}
      </div></Panel>

      <Panel title="Stats" hint={statErr ? <span className="text-danger">{statErr}</span> : `stat list ${stats.length} รายการ`}
        actions={<>
          <button className={btnSm} onClick={() => set({ groups: [...s.groups, { type: "and", min: null, disabled: false, filters: [] }] })}>+ กลุ่ม</button>
          <button className={btnSm} onClick={() => loadStats(true)}>รีเฟรช stat list ({stats.length})</button>
        </>}>
        <div className="flex flex-col gap-3">
        {s.groups.map((g, i) => {
          const term = (q[i] ?? "").toLowerCase();
          const hits = term.length < 2 ? [] : stats.filter((x) => x.text.toLowerCase().includes(term)).slice(0, 30);
          return (
            <div key={i} className="border border-bone/15 bg-ink/60 p-3 flex flex-col gap-2">
              <div className="flex gap-2 items-center flex-wrap">
                {sel("ชนิดกลุ่ม", g.type, KINDS, (v) => setG(i, (x) => ({ ...x, type: v as BGroup["type"] })))}
                {(g.type === "count" || g.type === "weight") && (
                  <Field label={g.type === "count" ? "min matches" : "min weight"}>
                    <input className={num} aria-label="group min" value={g.min ?? ""} onChange={(e) => setG(i, (x) => ({ ...x, min: toNum(e.target.value) }))} />
                  </Field>
                )}
                <label className="flex gap-1 items-center text-sm self-end h-ctl"><input type="checkbox" checked={g.disabled} onChange={(e) => setG(i, (x) => ({ ...x, disabled: e.target.checked }))} />ปิดกลุ่ม</label>
                <button className={`${btnDanger} self-end ml-auto`} onClick={() => set({ groups: s.groups.filter((_, j) => j !== i) })}>ลบกลุ่ม</button>
              </div>
              {g.filters.map((f, k) => (
                <div key={k} className="flex gap-2 items-center flex-wrap">
                  <span className="min-w-72 flex-1 text-sm border-t border-bone/10 pt-2">{byId.get(f.id)?.text ?? <code className="text-mute">{f.id}</code>}</span>
                  {g.type !== "not" && <>
                    <input className={num} placeholder="min" aria-label="filter min" value={f.min ?? ""} onChange={(e) => setF(i, k, { min: toNum(e.target.value) })} />
                    <input className={num} placeholder="max" aria-label="filter max" value={f.max ?? ""} onChange={(e) => setF(i, k, { max: toNum(e.target.value) })} />
                  </>}
                  {g.type === "weight" && <input className={num} placeholder="weight" aria-label="filter weight" value={f.weight ?? ""} onChange={(e) => setF(i, k, { weight: toNum(e.target.value) })} />}
                  <label className="flex gap-1 items-center text-sm"><input type="checkbox" checked={f.disabled} onChange={(e) => setF(i, k, { disabled: e.target.checked })} />ปิด</label>
                  <button className={btnSm} aria-label="remove filter" onClick={() => setG(i, (x) => ({ ...x, filters: x.filters.filter((_, j) => j !== k) }))}>✕</button>
                </div>
              ))}
              <input className={`${ctl} w-96`} placeholder="ค้นหา stat เพิ่ม (พิมพ์ ≥ 2 ตัว)…" aria-label="stat search" value={q[i] ?? ""} onChange={(e) => setQ({ ...q, [i]: e.target.value })} />
              {hits.length > 0 && (
                <ul className="max-h-56 overflow-auto border border-bone/15 bg-panel">
                  {hits.map((h) => (
                    <li key={h.id}>
                      <button className="w-full text-left px-3 py-1 hover:bg-accent hover:text-ink text-sm"
                        onClick={() => { setG(i, (x) => ({ ...x, filters: [...x.filters, { id: h.id, min: null, max: null, weight: null, option: null, disabled: false }] })); setQ({ ...q, [i]: "" }); }}>
                        <span className="text-mute font-mono mr-2">{h.type}</span>{h.text}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
        </div>
      </Panel>

      <Panel title="ผลลัพธ์">
        <div className="flex gap-2 items-end flex-wrap">
          {sel("รูปแบบลิงก์", gz ? "gz" : s.fmt === "poe2" ? "poe2" : "q", [["q", "?q= ยาว"], ["poe2", "?q= (path /poe2/)"], ["gz", "H4sI สั้น"]], (v) => {
            setGz(v === "gz"); if (v !== "gz") set({ fmt: v === "poe2" ? "poe2" : "classic" });
          })}
          <span className="text-xs font-mono text-mute h-ctl flex items-center">{out ? `${out.len} ตัวอักษร${out.len > 2000 ? " — ยาวเกิน 2000 อาจถูกตัด" : ""}` : ""}</span>
        </div>
        <textarea readOnly aria-label="result url" className={`${ctl} h-24 font-mono text-xs w-full`} value={out?.url ?? ""} />
        <div className="flex gap-2">
          <button className={btn} onClick={() => out && navigator.clipboard.writeText(out.url).then(() => setMsg("คัดลอกแล้ว"))}>คัดลอก</button>
          <button className={btnPrimary} onClick={toLibrary} disabled={!out}>{addLabel ?? "เพิ่มเข้า Library"}</button>
        </div>
        {msg && <p role="status" className="font-mono text-xs text-accent">{msg}</p>}
      </Panel>
    </section>
  );
}

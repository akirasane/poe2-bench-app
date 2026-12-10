import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import AutoGroup from "./AutoGroup";
import { emptyFilters, filterLinks, uniq, type FieldKey, type Filters } from "./filter";
import type { BulkItem, BulkOps, BulkPreview, LinkView } from "./types";

import { btn, btnPrimary, ctl, Field, Panel, Stats } from "./ui";
const ops0: BulkOps = { league: "", status: "", scale: 0, scale_stats: true, scale_eq: true, drop_off: false, fmt: "keep" };

export default function BulkEdit() {
  const [links, setLinks] = useState<LinkView[]>([]);
  const [f, setF] = useState<Filters>(emptyFilters);
  const [o, setO] = useState<BulkOps>(ops0);
  const [prev, setPrev] = useState<BulkPreview | null>(null);
  const [canUndo, setCanUndo] = useState(0);
  const [msg, setMsg] = useState("");
  const refresh = () => api.get().then((l) => setLinks(l.links));
  useEffect(() => void refresh(), []);

  const scope = useMemo(() => filterLinks(links, f), [links, f]);
  const ids = scope.map((l) => l.id);
  const set = (p: Partial<BulkOps>) => { setO({ ...o, ...p }); setPrev(null); };
  const sel = (k: FieldKey, label: string, opts: [string, string][]) => (
    <Field label={label}>
      <select className={ctl} value={f[k]} aria-label={label} onChange={(e) => { setF({ ...f, [k]: e.target.value }); setPrev(null); }}>
        {opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </Field>
  );

  async function preview() {
    setMsg("กำลังประมวลผล…");
    try {
      const p = await api.bulkPreview(ids, o);
      setPrev(p);
      setMsg(`พร้อม: จะเปลี่ยน ${p.summary.will_change} จาก ${p.summary.scope} ลิงก์ (ข้าม ${p.summary.skipped})`);
    } catch (e) { setMsg(String(e)); }
  }
  async function apply() {
    const n = await api.bulkApply(ids, o);
    setCanUndo(n); setPrev(null);
    setMsg(`แก้แล้ว ${n} ลิงก์ กด Undo ได้ 1 ครั้ง`);
    refresh();
  }
  async function undo() {
    const n = await api.bulkUndo();
    setCanUndo(0); setMsg(`ย้อนกลับ ${n} ลิงก์แล้ว`);
    refresh();
  }
  const kinds = ["gz", "q", "other"].map((k): [string, string] => [k, k]);

  const chk = "flex items-center gap-2 text-sm h-ctl cursor-pointer";
  return (
    <section className="flex flex-col gap-5">
      <Stats items={[["In scope", scope.length], ["Will change", prev?.summary.will_change ?? 0], ["Skipped", prev?.summary.skipped ?? 0], ["Undo", canUndo || "-"]]} />

      <Panel title="1 · Scope" hint="ลิงก์ที่จะถูกแก้ = ตามตัวกรองนี้">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          {sel("group", "Group", [["", "ทั้งหมด"], ...uniq(links, (l) => l.group).map((x): [string, string] => [x, x])])}
          {sel("league", "League", [["", "ทั้งหมด"], ...uniq(links, (l) => l.league).map((x): [string, string] => [x, x])])}
          {sel("kind", "Kind", [["", "ทั้งหมด"], ...kinds])}
          {sel("state", "State", [["", "All"], ["on", "Enabled"], ["off", "Disabled"], ["new", "Never checked"]])}
        </div>
      </Panel>

      <Panel title="2 · Operations" hint="เว้นว่าง = ไม่แก้ · compressed/?q= แก้ได้ทุกอย่าง · non-trade ข้าม">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <Field label="Change league to">
            <input className={ctl} value={o.league} onChange={(e) => set({ league: e.target.value })} aria-label="Change league to" placeholder="เช่น Standard" /></Field>
          <Field label="Seller status">
            <select className={ctl} value={o.status} onChange={(e) => set({ status: e.target.value })} aria-label="Seller status">
              <option value="">ไม่แก้</option><option value="securable">Instant Buyout and In Person</option>
              <option value="online">In Person (Online)</option><option value="any">Any</option></select></Field>
          <Field label="Scale min values (%)">
            <input type="number" min={0} step="any" className={`${ctl} font-mono`} value={o.scale || ""} onChange={(e) => set({ scale: Number(e.target.value) })} aria-label="Scale min values" placeholder="เช่น 90" /></Field>
          <label className={chk}>
            <input type="checkbox" checked={o.scale_stats} onChange={(e) => set({ scale_stats: e.target.checked })} /> stat</label>
          <label className={chk}>
            <input type="checkbox" checked={o.scale_eq} onChange={(e) => set({ scale_eq: e.target.checked })} /> defence/DPS</label>
          <label className={`${chk} lg:col-span-2`}>
            <input type="checkbox" checked={o.drop_off} onChange={(e) => set({ drop_off: e.target.checked })} aria-label="ตัด stat ที่ปิด" /> ตัด stat ที่ปิดไว้ (disabled) ออกจากลิงก์</label>
          <Field label="Convert links to">
            <select className={ctl} value={o.fmt} onChange={(e) => set({ fmt: e.target.value as BulkOps["fmt"] })} aria-label="Convert links to">
              <option value="keep">คงรูปแบบเดิม</option><option value="q">?q= (ยาว มี sort)</option><option value="gz">compressed (H4sI…)</option></select></Field>
        </div>
        <p className="text-xs text-accent border-l-2 border-accent pl-3">Scale ปัดเลขจำนวนเต็มลง (ทำให้การค้นหาหลวมขึ้น) · Undo ได้แค่ 1 ครั้ง</p>
        <div className="flex gap-2 items-center">
          <button className={btn} onClick={preview} disabled={!ids.length}>ดูตัวอย่าง</button>
          <button className={btnPrimary} onClick={apply} disabled={!prev || !prev.summary.will_change}>Apply</button>
          <button className={btn} onClick={undo} disabled={!canUndo}>Undo</button>
          <p className="font-mono text-xs ml-3" role="status">{msg}</p>
        </div>
      </Panel>

      <Panel title="3 · Preview" hint={prev && prev.summary.will_change > prev.items.length ? `แสดง ${prev.items.length} จาก ${prev.summary.will_change}` : ""}>
        {!prev && <p className="text-mute">กด "ดูตัวอย่าง" เพื่อดูว่าจะมีอะไรเปลี่ยน ก่อนกด Apply</p>}
        {prev && !prev.items.length && <p className="text-mute">ไม่มีลิงก์ที่จะเปลี่ยน ลองกรอกการแก้ไขด้านบน</p>}
        <ul className="divide-y divide-bone/10">
          {prev?.items.map((i: BulkItem, k) => (
            <li key={i.id} className="py-2 flex gap-4 items-center" data-testid="prev-row">
              <span className="font-mono text-xs text-mute w-10">{String(k + 1).padStart(3, "0")}</span>
              <span className="flex-1 truncate">{i.title || i.id}</span>
              <span className="font-mono text-xs text-accent">{i.changes.join(" · ")}</span>
            </li>
          ))}
        </ul>
      </Panel>

      <AutoGroup ids={ids} onChanged={() => { setPrev(null); void refresh(); }} />
    </section>
  );
}

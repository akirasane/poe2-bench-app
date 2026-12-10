import { useState } from "react";
import { api } from "./api";
import type { AutoOpts, AutoPreview } from "./types";
import { btn, btnPrimary, ctl, Field, Panel } from "./ui";

const LEVELS: [number, string][] = [[1, "Slot"], [2, "Slot / Build"], [3, "Slot / Build / ลักษณะเด่น"]];

/** Bulk edit: propose `Slot / Build / Feature` groups from what each link's query says. Preview first; URLs are never touched. */
export default function AutoGroup({ ids, onChanged }: { ids: string[]; onChanged: () => void }) {
  const [o, setO] = useState<AutoOpts>({ levels: 3, build: "guess", only_ungrouped: false });
  const [prev, setPrev] = useState<AutoPreview | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState("");
  const [canUndo, setCanUndo] = useState(false);
  const set = (p: Partial<AutoOpts>) => { setO({ ...o, ...p }); setPrev(null); setOff(new Set()); };

  async function preview() {
    setMsg("กำลังประมวลผล…");
    try {
      const p = await api.autogroupPreview(ids, o);
      setPrev(p);
      setOff(new Set());
      setMsg(`พร้อม: จะย้าย ${p.summary.will_move} จาก ${p.summary.total} ลิงก์ → ${p.summary.groups.length} กลุ่ม (ข้าม ${p.summary.skipped})`);
    } catch (e) { setMsg(String(e)); }
  }
  async function apply() {
    try {
      const n = await api.autogroupApply(ids, o, [...off]);
      setCanUndo(n > 0); setPrev(null); setOff(new Set());
      setMsg(`จัดกลุ่มแล้ว ${n} ลิงก์ · ย้อนได้ขั้นเดียว`);
      onChanged();
    } catch (e) { setMsg(String(e)); }
  }
  async function undo() {
    const n = await api.autogroupUndo();
    setCanUndo(false); setMsg(`ย้อนกลับ ${n} ลิงก์แล้ว`);
    onChanged();
  }
  const toggle = (id: string) => setOff((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const moving = prev ? prev.summary.will_move - [...off].filter((id) => prev.items.some((i) => i.id === id)).length : 0;

  return (
    <Panel title="จัดกลุ่มอัตโนมัติ" hint="เดาชื่อกลุ่มจากหมวดและ stat ของแต่ละลิงก์ · ดูตัวอย่างก่อนเสมอ ไม่แตะ URL · ย้อนได้ขั้นเดียว · ใช้ลิงก์ตาม Scope ด้านบน">
      <div className="flex flex-wrap gap-4 items-end">
        <Field label="ความลึกของกลุ่ม">
          <select className={ctl} aria-label="ความลึกของกลุ่ม" value={o.levels} onChange={(e) => set({ levels: Number(e.target.value) })}>
            {LEVELS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </Field>
        <Field label="ชื่อ Build">
          <select className={ctl} aria-label="ชื่อ Build" value={o.build} disabled={o.levels < 2} onChange={(e) => set({ build: e.target.value as AutoOpts["build"] })}>
            <option value="guess">เดาจาก stat (Spell / Minion / …)</option>
            <option value="keep_group">ใช้ส่วนแรกของกลุ่มเดิม (เช่น CoC)</option>
          </select>
        </Field>
        <label className="flex items-center gap-2 h-11 cursor-pointer">
          <input type="checkbox" checked={o.only_ungrouped} onChange={(e) => set({ only_ungrouped: e.target.checked })} />
          <span>เฉพาะลิงก์ที่ยังไม่มีกลุ่ม</span>
        </label>
        <button className={btn} onClick={() => void preview()} disabled={!ids.length}>ดูตัวอย่างการจัดกลุ่ม</button>
        {canUndo && <button className={btn} onClick={() => void undo()}>ย้อนการจัดล่าสุด</button>}
      </div>
      <ul className="text-xs text-soft leading-relaxed list-disc pl-4">
        <li>Slot มาจากหมวดของไอเทมใน URL (ถูกเสมอ) · Build และลักษณะเด่น (ชนิด defence, ชนิดอาวุธ, stat หลัก) เป็นการเดา</li>
        <li>ลิงก์ที่ไม่มีหมวดหรือไม่ใช่ลิงก์ค้นหา จะถูกข้ามพร้อมเหตุผล · ต้องมี stat list (Master → รีเฟรช) เพื่อรู้ชื่อ stat</li>
      </ul>
      {msg && <p role="status" className="text-sm text-accent">{msg}</p>}
      {prev && (
        <div className="flex flex-col gap-3" data-testid="auto-preview">
          <div className="flex flex-wrap gap-1.5">
            {prev.summary.groups.slice(0, 40).map(([g, n]) => <span key={g} className="font-mono text-[11px] border border-bone/25 px-2 py-0.5">{g} · {n}</span>)}
            {prev.summary.groups.length > 40 && <span className="text-xs text-mute">และอีก {prev.summary.groups.length - 40} กลุ่ม</span>}
          </div>
          {prev.summary.skips.length > 0 && <p className="text-xs text-mute">ข้าม: {prev.summary.skips.map(([r, n]) => `${r} ${n}`).join(" · ")}</p>}
          <ul className="border border-bone/15 max-h-96 overflow-auto">
            {prev.items.map((i) => (
              <li key={i.id} className={`flex gap-3 items-center px-3 py-1.5 border-b border-bone/10 ${off.has(i.id) ? "opacity-50" : ""}`} data-testid="auto-row">
                <input type="checkbox" aria-label="จัดลิงก์นี้" checked={!off.has(i.id)} onChange={() => toggle(i.id)} />
                <span className="flex-[1.4] min-w-0"><b className="font-semibold block truncate text-sm">{i.title || i.id}</b><span className="font-mono text-[11px] text-mute">{i.why}</span></span>
                <span className="flex-1 font-mono text-xs text-mute truncate">{i.old || "(ไม่มีกลุ่ม)"}</span>
                <span className="flex-[1.3] font-mono text-xs text-accent truncate">{i.new}</span>
              </li>
            ))}
          </ul>
          {prev.summary.will_move > prev.items.length && <p className="text-xs text-mute">แสดง {prev.items.length} จาก {prev.summary.will_move} ลิงก์ · ที่เหลือใช้กฎเดียวกัน</p>}
          <div><button className={btnPrimary} disabled={moving <= 0} onClick={() => void apply()}>จัดกลุ่ม {moving} ลิงก์</button></div>
        </div>
      )}
    </Panel>
  );
}

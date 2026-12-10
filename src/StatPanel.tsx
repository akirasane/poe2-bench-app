import { useMemo, useState } from "react";
import type { Filters } from "./filter";
import { ctl } from "./ui";

const SHOW = 60;

/** Sidebar: filter by stat. Click = include, `−` = exclude. Counts follow the other filters. */
export default function StatPanel({ f, counts, short, full, set }: {
  f: Filters; counts: Map<string, number>; short: (id: string) => string; full: (id: string) => string;
  set: (p: Partial<Filters>) => void;
}) {
  const [sq, setSq] = useState("");
  const rows = useMemo(() => {
    const t = sq.trim().toLowerCase();
    const ids = new Set([...counts.keys(), ...f.inc, ...f.exc]);
    return [...ids]
      .map((id) => ({ id, n: counts.get(id) ?? 0, name: short(id), text: full(id) }))
      .filter((r) => !t || r.name.toLowerCase().includes(t) || r.text.toLowerCase().includes(t))
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  }, [counts, f.inc, f.exc, sq, short, full]);
  const toggleInc = (id: string) => set({ inc: f.inc.includes(id) ? f.inc.filter((x) => x !== id) : [...f.inc, id], exc: f.exc.filter((x) => x !== id) });
  const toggleExc = (id: string) => set({ exc: f.exc.includes(id) ? f.exc.filter((x) => x !== id) : [...f.exc, id], inc: f.inc.filter((x) => x !== id) });
  const seg = (on: boolean) => `h-7 px-2.5 text-[11px] border border-bone/25 cursor-pointer ${on ? "bg-bone text-ink" : "text-bone hover:border-accent"}`;

  return (
    <div className="panel p-3 flex flex-col gap-2.5" aria-label="กรองตาม stat" role="group">
      <div className="flex items-center justify-between gap-2">
        <span className="label">กรองตาม stat</span>
        <span className="flex">
          <button className={seg(f.mode === "all")} onClick={() => set({ mode: "all" })}>ครบทุกตัว</button>
          <button className={seg(f.mode === "any")} onClick={() => set({ mode: "any" })}>ตัวใดตัวหนึ่ง</button>
        </span>
      </div>
      <input className={ctl} aria-label="ค้นหา stat" placeholder="ค้นหา stat เช่น mana, crit" value={sq} onChange={(e) => setSq(e.target.value)} />
      <label className="flex items-center gap-2 text-xs text-soft cursor-pointer">
        <input type="checkbox" checked={f.incOff} onChange={(e) => set({ incOff: e.target.checked })} />นับ stat ที่ปิด (disabled) ด้วย
      </label>
      <ul className="border-t border-bone/15 max-h-[420px] overflow-auto">
        {rows.slice(0, SHOW).map((r) => {
          const inc = f.inc.includes(r.id), exc = f.exc.includes(r.id);
          return (
            <li key={r.id} className="flex items-stretch border-b border-bone/10">
              <button title={r.text} aria-pressed={inc} onClick={() => toggleInc(r.id)}
                className={`flex-1 min-w-0 flex items-center gap-2 px-2 py-1.5 text-xs text-left border-l-[3px] cursor-pointer ${inc ? "bg-accent/15 border-accent" : "border-transparent hover:bg-raise"} ${exc ? "text-mute line-through" : ""}`}>
                <span className="flex-1 truncate">{r.name}</span>
                <span className="font-mono text-[11px] text-mute">{r.n}</span>
              </button>
              <button aria-label={`ไม่เอา ${r.name}`} aria-pressed={exc} onClick={() => toggleExc(r.id)}
                className={`w-8 text-base cursor-pointer ${exc ? "bg-danger text-ink" : "text-mute hover:text-danger"}`}>−</button>
            </li>
          );
        })}
        {!rows.length && <li className="py-3 text-xs text-mute">ไม่พบ stat</li>}
        {rows.length > SHOW && <li className="py-2 text-[11px] text-mute font-mono">แสดง {SHOW} จาก {rows.length} · พิมพ์ค้นหาเพื่อกรอง</li>}
      </ul>
    </div>
  );
}

import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { api } from "./api";
import Currency from "./Currency";
import Builder from "./Builder";
import BulkEdit from "./BulkEdit";
import Library from "./Library";
import Master from "./Master";
import Runner from "./Runner";
import Tracker from "./Tracker";
import UpdateCheck from "./UpdateCheck";

const TABS = [
  ["library", "Library", "คลังลิงก์ นำเข้า ค้นหา จัดการ", "M4 6h16M4 12h16M4 18h16"],
  ["runner", "Runner", "เปิดแท็บเป็นชุด ตั้งเวลา สคริปต์", "M7 5l12 7-12 7z"],
  ["tracker", "Tracker", "ติดตามการเช็ก ราคา และสถิติ", "M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4l3 2"],
  ["bulk", "Bulk edit", "แก้ลิงก์จำนวนมาก พร้อมดูตัวอย่าง", "M5 19l4-1 10-10-3-3L6 15z"],
  ["builder", "Builder", "สร้างลิงก์ค้นหา trade ใหม่", "M4 20l8-8M14 4l6 6-3 3-6-6z"],
  ["master", "Master", "League, Category, Tag และชื่อสั้นของ stat ที่ใช้ร่วมกันทุกหน้า", "M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7"],
  ["currency", "Currency", "อัตราแลกเปลี่ยนสกุลเงิน แปลงและเทียบราคา", "M12 3v18M16 7.5c0-1.4-1.8-2.5-4-2.5s-4 1.1-4 2.5 1.8 2.5 4 2.5 4 1.1 4 2.5-1.8 2.5-4 2.5-4-1.1-4-2.5"],
] as const;
type Tab = (typeof TABS)[number][0];

export default function App() {
  const [tab, setTab] = useState<Tab>("library");
  // Alt+1..7 switches tabs
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      const t = TABS[Number(e.key) - 1];
      if (t) { e.preventDefault(); setTab(t[0]); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  // A saved price changes the library: make the (always-mounted) Library reload.
  const [rev, setRev] = useState(0);
  useEffect(() => {
    let un: (() => void) | undefined, dead = false;
    try { listen("price", () => setRev((n) => n + 1)).then((u) => { if (dead) u(); else un = u; }).catch(() => {}); } catch { /* no backend */ }
    return () => { dead = true; un?.(); };
  }, []);
  // Re-check the trade stat list once per start (only if it is older than the configured days; Master has the manual button).
  useEffect(() => {
    try { api.statsAuto().then((r) => { if (r.refreshed) setRev((n) => n + 1); }).catch(() => {}); } catch { /* no backend */ }
  }, []);
  // Refresh currency rates once per start when older than the configured hours (the Currency tab has the manual button).
  useEffect(() => {
    try { api.ratesAuto().then((r) => { if (r.refreshed) setRev((n) => n + 1); }).catch(() => {}); } catch { /* no backend */ }
  }, []);
  // Master edits change Library labels/options: reload it whenever the tab is shown.
  useEffect(() => { if (tab === "library") setRev((n) => n + 1); }, [tab]);
  const cur = TABS.find((t) => t[0] === tab)!;

  return (
    <div className="flex min-h-screen">
      <aside className="w-52 shrink-0 border-r border-bone/15 bg-panel flex flex-col sticky top-0 h-screen">
        <div className="px-5 pt-6 pb-5 border-b border-bone/15">
          <h1 className="font-display text-[30px] leading-none text-accent uppercase">PoE2<br />Bench</h1>
        </div>
        <nav className="flex flex-col py-2" role="tablist" aria-orientation="vertical">
          {TABS.map(([id, label, , icon], i) => {
            const on = tab === id;
            return (
              <button key={id} role="tab" aria-selected={on} onClick={() => setTab(id)} title={`Alt+${i + 1}`}
                className={`h-11 px-5 flex items-center gap-3 text-left border-l-2 transition-colors cursor-pointer ${on ? "border-accent bg-accent/10 text-accent font-semibold" : "border-transparent text-soft hover:bg-raise hover:text-bone"}`}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d={icon} /></svg>{label}
                <kbd className="ml-auto font-mono text-[10px] opacity-50">{i + 1}</kbd>
              </button>
            );
          })}
        </nav>
        <p className="mt-auto px-5 py-3 text-[11px] text-mute font-mono">Alt+1–7 สลับแท็บ</p>
        <UpdateCheck />
      </aside>

      <main className="flex-1 min-w-0">
        <header className="px-8 pt-7 pb-5 border-b border-bone/15">
          <h2 className="font-display text-[32px] leading-normal uppercase tracking-[.03em]">{cur[1]}</h2>
          <p className="text-mute mt-1">{cur[2]}</p>
        </header>
        <div className="px-8 py-6 max-w-[1400px]">
          {/* Library + Runner stay mounted (run keeps updating). Tracker/Bulk remount on open so they show fresh data. */}
          <div hidden={tab !== "library"}><Library refreshKey={rev} /></div>
          <div hidden={tab !== "runner"}><Runner /></div>
          {tab === "tracker" && <Tracker />}
          {tab === "bulk" && <BulkEdit />}
          {tab === "builder" && <Builder />}
          {tab === "master" && <Master />}
          {tab === "currency" && <Currency onChanged={() => setRev((n) => n + 1)} />}
        </div>
      </main>
    </div>
  );
}

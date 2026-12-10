import { useEffect, useState } from "react";
import { api } from "./api";
import Builder from "./Builder";
import type { LinkView } from "./types";
import { btn, btnDanger, btnPrimary, btnSm, ctl, useArm } from "./ui";

const LBL = "label";

/** Manage the URLs of one group: rename/merge, add (paste or Builder), copy, move, remove, bulk league, delete. */
export default function GroupModal({ name, links, groups, leagues, onClose, onRenamed, onChanged }: {
  name: string; links: LinkView[]; groups: string[]; leagues: string[];
  onClose: () => void; onRenamed: (to: string) => void; onChanged: () => void;
}) {
  const list = links.filter((l) => l.group === name);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [newName, setNewName] = useState(name);
  const others = groups.filter((g) => g !== name);
  const [mergeTo, setMergeTo] = useState(others[0] ?? "");
  const [moveTo, setMoveTo] = useState(others[0] ?? "");
  const [league, setLeague] = useState(leagues[0] ?? "");
  const [tab, setTab] = useState<"paste" | "build">("paste");
  const [paste, setPaste] = useState("");
  const [msg, setMsg] = useState("");
  const [armDel, clickDel] = useArm();

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const ids = list.map((l) => l.id);
  const picked = list.filter((l) => sel.has(l.id));
  const allOn = list.length > 0 && picked.length === list.length;
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const run = async (f: () => Promise<string>) => {
    try { setMsg(await f()); } catch (e) { setMsg(String(e)); }
    onChanged();
  };
  async function copy(urls: string[], what: string) {
    try { await navigator.clipboard.writeText(urls.join("\n")); setMsg(`คัดลอก ${what} แล้ว`); }
    catch { setMsg("คัดลอกไม่ได้"); }
  }
  const needSel = (f: () => Promise<string>) => () => (picked.length ? run(f) : setMsg("ยังไม่ได้เลือกลิงก์"));
  const selIds = () => picked.map((l) => l.id);

  return (
    <div className="fixed inset-0 z-50 bg-black/80 overflow-auto p-8 flex justify-center items-start" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="จัดการกลุ่ม" className="panel w-full max-w-[880px] flex flex-col">
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-bone/15">
          <div className="flex-1 min-w-0">
            <div className={LBL}>จัดการกลุ่ม · {list.length} ลิงก์</div>
            <h2 className="font-display text-2xl leading-tight uppercase tracking-[.02em] break-words">{name}</h2>
          </div>
          <button className={btn} onClick={onClose} aria-label="ปิด">ปิด ✕</button>
        </div>

        <div className="flex flex-wrap gap-4 px-4 py-3.5 border-b border-bone/15">
          <div className="flex-1 basis-72 flex flex-col gap-1.5">
            <label htmlFor="gm-rename" className={LBL}>เปลี่ยนชื่อ (ใช้ / แบ่งชั้น · กลุ่มย่อยเปลี่ยนตาม)</label>
            <div className="flex gap-1.5">
              <input id="gm-rename" className={`${ctl} flex-1 min-w-0`} value={newName} onChange={(e) => setNewName(e.target.value)} />
              <button className={btnPrimary} onClick={() => {
                const n = newName.trim();
                if (!n) return setMsg("ใส่ชื่อกลุ่มก่อน");
                if (n === name) return;
                void run(async () => { const c = await api.renameGroup(name, n); onRenamed(n); return `เปลี่ยนชื่อแล้ว ${c} ลิงก์`; });
              }}>เปลี่ยนชื่อ</button>
            </div>
          </div>
          <div className="flex-1 basis-72 flex flex-col gap-1.5">
            <label htmlFor="gm-merge" className={LBL}>รวมทั้งกลุ่มเข้ากับ</label>
            <div className="flex gap-1.5">
              <select id="gm-merge" className={`${ctl} flex-1 min-w-0`} value={mergeTo} onChange={(e) => setMergeTo(e.target.value)}>
                {others.map((g) => <option key={g}>{g}</option>)}
              </select>
              <button className={btn} disabled={!mergeTo} onClick={() => void run(async () => { await api.renameGroup(name, mergeTo); onClose(); return ""; })}>รวมกลุ่ม</button>
            </div>
          </div>
        </div>

        <div className="px-4 py-3.5 border-b border-bone/15 flex flex-col gap-2.5">
          <div className="flex items-center gap-2">
            <span className={LBL}>เพิ่ม URL เข้ากลุ่มนี้</span>
            <button className={`btn btn-sm ${tab === "paste" ? "!bg-bone !text-ink" : ""}`} onClick={() => setTab("paste")}>แปะลิงก์</button>
            <button className={`btn btn-sm ${tab === "build" ? "!bg-bone !text-ink" : ""}`} onClick={() => setTab("build")}>สร้างด้วย Builder</button>
          </div>
          {tab === "paste" ? (
            <div className="flex gap-1.5">
              <textarea aria-label="วาง URL" className={`${ctl} flex-1 min-w-0 h-14 font-mono text-xs`} placeholder="วาง URL ได้หลายบรรทัด https://www.pathofexile.com/trade2/search/…" value={paste} onChange={(e) => setPaste(e.target.value)} />
              <button className={btnPrimary} onClick={() => {
                if (!paste.trim()) return setMsg("ยังไม่ได้วาง URL");
                void run(async () => { const r = await api.addToGroup(name, paste); setPaste(""); return `เพิ่ม ${r.added} · ซ้ำ ${r.dup}`; });
              }}>เพิ่ม</button>
            </div>
          ) : (
            <div className="border border-bone/15 bg-ink max-h-[420px] overflow-auto p-3">
              <Builder addLabel="สร้างและเพิ่มเข้ากลุ่ม" onAdd={async (url) => { const r = await api.addToGroup(name, url); onChanged(); return `เพิ่ม ${r.added} · ซ้ำ ${r.dup}`; }} />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-raise border-b border-bone/15 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(ids))} aria-label="เลือกทั้งหมดในกลุ่ม" />
            เลือก <b className="text-accent font-mono">{picked.length}</b> / {list.length}
          </label>
          <span className="w-px h-5 bg-bone/15" />
          <button className={btnSm} onClick={() => (picked.length ? void copy(picked.map((l) => l.url), `${picked.length} URL`) : setMsg("ยังไม่ได้เลือกลิงก์"))}>Copy URL ที่เลือก</button>
          <button className={btnSm} onClick={needSel(async () => { await api.bulk(selIds(), { op: "group", value: "" }); setSel(new Set()); return `เอาออก ${picked.length} ลิงก์`; })}>เอาออกจากกลุ่ม</button>
          <select className={`${ctl} !h-8 text-xs`} aria-label="ย้ายไปกลุ่ม" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>{others.map((g) => <option key={g}>{g}</option>)}</select>
          <button className={btnSm} disabled={!moveTo} onClick={needSel(async () => { await api.bulk(selIds(), { op: "group", value: moveTo }); setSel(new Set()); return `ย้ายไป ${moveTo}`; })}>ย้าย</button>
          <select className={`${ctl} !h-8 text-xs`} aria-label="league ใหม่ของที่เลือก" value={league} onChange={(e) => setLeague(e.target.value)}>{leagues.map((g) => <option key={g}>{g}</option>)}</select>
          <button className={btnSm} disabled={!league} onClick={needSel(async () => { const r = await api.changeLeague(selIds(), [league], false); return `เปลี่ยน league ${r.changed} · คงเดิม ${r.kept}`; })}>เปลี่ยน league</button>
          <span role="status" className="ml-auto font-mono text-ok">{msg}</span>
        </div>

        <ul className="max-h-[340px] overflow-auto [&>li]:border-b [&>li]:border-bone/10">
          {list.map((l) => (
            <li key={l.id} className="flex items-center gap-3 px-4 py-2" data-testid="gm-row">
              <input type="checkbox" aria-label="เลือก" checked={sel.has(l.id)} onChange={() => toggle(l.id)} />
              <div className="flex-1 min-w-0">
                <b className="block truncate font-semibold">{l.title || l.url}</b>
                <small className="block truncate font-mono text-[11px] text-mute">{l.url}</small>
              </div>
              <span className="font-mono text-[11px] text-soft">{l.league}</span>
              <button className={btnSm} onClick={() => void copy([l.url], "URL")}>Copy</button>
              <a className={`${btnSm} btn no-underline`} href={l.url} target="_blank" rel="noopener noreferrer">เปิด ↗</a>
              <button className={`${btnSm} !text-mute`} aria-label="เอาออกจากกลุ่ม" onClick={() => void run(async () => { await api.bulk([l.id], { op: "group", value: "" }); return "เอาออกแล้ว"; })}>เอาออก</button>
            </li>
          ))}
          {!list.length && <li className="px-4 py-6 text-center text-mute">กลุ่มนี้ว่าง · วาง URL ด้านบนเพื่อเพิ่ม</li>}
        </ul>

        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-t border-bone/15">
          <button className={btn} disabled={!list.length} onClick={() => void copy(list.map((l) => l.url), `${list.length} URL`)}>Copy URL ทั้งกลุ่ม</button>
          <button className={btn} disabled={!list.length} onClick={() => void run(async () => { await api.bulk(ids, { op: "on", value: false }); return `ปิด ${ids.length} ลิงก์`; })}>ปิดทั้งกลุ่ม</button>
          <button className={`${btnDanger} ml-auto`} disabled={!list.length} onClick={() => { if (clickDel()) void run(async () => { await api.remove(ids); onClose(); return ""; }); }}>
            {armDel ? `กดอีกครั้งเพื่อลบ ${list.length} ลิงก์` : "ลบกลุ่ม + ลิงก์"}
          </button>
        </div>
      </div>
    </div>
  );
}

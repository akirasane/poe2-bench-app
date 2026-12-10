import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { buildTree, flattenTree, UNGROUPED, type GroupNode } from "./filter";
import type { LinkView } from "./types";
import { btn, btnSm, ctl } from "./ui";

export type Preset = { name: string; groups: string[] };
const SEP = " / ";
const covers = (sel: string, path: string) => path === sel || path.startsWith(sel + SEP);
const BUILDS = ["Spell", "Minion", "Projectile", "Melee", "Attack", "Any"];

/** Which groups the Runner opens. Selection = group paths; a path covers its sub-groups, also links added later. Empty = everything. */
export default function RunScope({ groups, onChange, presets, onPresets, disabled }: {
  groups: string[]; onChange: (g: string[]) => void; presets: Preset[]; onPresets: (p: Preset[]) => void; disabled?: boolean;
}) {
  const [links, setLinks] = useState<LinkView[]>([]);
  const [shown, setShown] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [pname, setPname] = useState("");
  useEffect(() => { try { void api.get().then((l) => setLinks(l.links)).catch(() => {}); } catch { /* no backend */ } }, []);

  const tree = useMemo(() => buildTree(links, "group"), [links]);
  const nodes = useMemo(() => flattenTree(tree), [tree]);
  const known = (g: string) => nodes.some((n) => n.path === g);
  const stale = groups.filter((g) => !known(g));
  const state = (n: GroupNode): "all" | "some" | "none" =>
    groups.some((g) => covers(g, n.path)) ? "all" : groups.some((g) => covers(n.path, g)) ? "some" : "none";
  const put = (add: string[], drop: string[] = []) => {
    const next = groups.filter((g) => !drop.includes(g) && !add.some((a) => covers(a, g)));
    onChange([...next, ...add.filter((a) => !next.some((g) => covers(g, a)))]);
  };
  const toggle = (n: GroupNode) => {
    const s = state(n);
    if (s === "all") { if (groups.includes(n.path)) onChange(groups.filter((g) => g !== n.path)); return; }
    put([n.path]);
  };
  const buildPaths = (b: string) => nodes.filter((n) => n.depth === 1 && n.name === b).map((n) => n.path);
  const buildOn = (b: string) => { const p = buildPaths(b); return p.length > 0 && p.every((x) => groups.some((g) => covers(g, x))); };
  const toggleBuild = (b: string) => {
    const p = buildPaths(b);
    if (buildOn(b)) onChange(groups.filter((g) => !p.includes(g))); else put(p);
  };

  const count = useMemo(() => {
    const on = links.filter((l) => l.on && l.kind !== "other");
    if (!groups.length) return on.length;
    return on.filter((l) => groups.some((g) => (g === UNGROUPED ? l.group === "" : covers(g, l.group)))).length;
  }, [links, groups]);

  const row = (n: GroupNode): React.ReactNode => {
    const st = state(n), isOpen = open.has(n.path);
    return (
      <li key={n.path}>
        <div className="flex items-center gap-2 py-1" style={{ paddingLeft: n.depth * 18 }}>
          <button className="w-4 font-mono text-accent cursor-pointer" aria-label={isOpen ? "ย่อ" : "ขยาย"} disabled={!n.kids.length}
            onClick={() => setOpen((s) => { const x = new Set(s); if (x.has(n.path)) x.delete(n.path); else x.add(n.path); return x; })}>{n.kids.length ? (isOpen ? "▾" : "▸") : ""}</button>
          <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
            <input type="checkbox" aria-label={n.path} checked={st === "all"} disabled={disabled || (st === "all" && !groups.includes(n.path))}
              ref={(el) => { if (el) el.indeterminate = st === "some"; }} onChange={() => toggle(n)} />
            <span className="truncate">{n.name}</span>
          </label>
          <span className="font-mono text-xs text-mute">{n.total}</span>
        </div>
        {isOpen && n.kids.length > 0 && <ul>{n.kids.map(row)}</ul>}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-3" data-testid="run-scope">
      <div className="flex flex-wrap items-center gap-2">
        <span className="label">กลุ่มที่จะรัน</span>
        <b className="font-mono text-sm" data-testid="scope-count">{groups.length ? `${count} ลิงก์ จาก ${groups.length} กลุ่มที่เลือก` : `ทั้งหมด ${count} ลิงก์ (ไม่ได้เลือกกลุ่ม)`}</b>
        <button className={btnSm} onClick={() => setShown(!shown)} aria-expanded={shown}>{shown ? "ซ่อนรายการกลุ่ม" : "เลือกกลุ่ม"}</button>
        {groups.length > 0 && <button className={btnSm} disabled={disabled} onClick={() => onChange([])}>ล้าง (รันทั้งหมด)</button>}
      </div>
      {groups.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {groups.map((g) => (
            <button key={g} disabled={disabled} className={`font-mono text-[11px] px-2 py-0.5 border cursor-pointer ${known(g) ? "border-accent text-accent" : "border-danger text-danger"}`}
              onClick={() => onChange(groups.filter((x) => x !== g))} title="กดเพื่อเอาออก">{g} ×</button>
          ))}
        </div>
      )}
      {stale.length > 0 && <p role="alert" className="text-xs text-danger">กลุ่มที่เลือกไว้หายไปหรือถูกเปลี่ยนชื่อ ({stale.join(", ")}) · ลิงก์ในกลุ่มนั้นจะไม่ถูกรัน เอาออกหรือเลือกใหม่</p>}
      {shown && (
        <div className="flex flex-col gap-3 border border-bone/15 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="label">ตาม Build</span>
            {BUILDS.filter((b) => buildPaths(b).length > 0).map((b) => (
              <button key={b} disabled={disabled} aria-pressed={buildOn(b)} onClick={() => toggleBuild(b)}
                className={`h-7 px-2.5 text-xs border cursor-pointer ${buildOn(b) ? "bg-accent border-accent text-ink" : "border-bone/25 hover:border-accent"}`}>{b}</button>
            ))}
          </div>
          <ul className="max-h-72 overflow-auto">{tree.map(row)}</ul>
          <div className="flex flex-wrap items-center gap-2 border-t border-bone/15 pt-3">
            <span className="label">Preset</span>
            {presets.map((p) => (
              <span key={p.name} className="flex border border-bone/25">
                <button className="px-2 text-xs cursor-pointer hover:text-accent" disabled={disabled} onClick={() => onChange(p.groups)}>{p.name}</button>
                <button className="px-1.5 text-xs border-l border-bone/25 cursor-pointer hover:text-danger" aria-label={`ลบ preset ${p.name}`} onClick={() => onPresets(presets.filter((x) => x.name !== p.name))}>×</button>
              </span>
            ))}
            <input className={`${ctl} w-36`} placeholder="ชื่อ preset" aria-label="ชื่อ preset" value={pname} onChange={(e) => setPname(e.target.value)} />
            <button className={btn} disabled={!pname.trim() || !groups.length}
              onClick={() => { onPresets([...presets.filter((p) => p.name !== pname.trim()), { name: pname.trim(), groups }]); setPname(""); }}>บันทึกที่เลือก</button>
          </div>
        </div>
      )}
    </div>
  );
}

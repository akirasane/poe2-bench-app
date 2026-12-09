import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { emptyFilters, filterLinks, uniq, type Filters } from "./filter";
import type { Bulk, Kind, LinkView } from "./types";

const PER = 50;
const KIND_LABEL: Record<Kind, string> = { gz: "compressed", q: "?q=", other: "non-trade" };
import { btn, btnDanger, btnPrimary, btnSm, ctl, Empty, Field, Pager, Panel, Stats } from "./ui";

/** Two-click guard for destructive buttons: first click arms for 3 s, second confirms. */
function useArm(): [boolean, () => boolean] {
  const [armed, setArmed] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  return [armed, () => {
    if (armed) { clearTimeout(t.current); setArmed(false); return true; }
    setArmed(true);
    t.current = setTimeout(() => setArmed(false), 3000);
    return false;
  }];
}

export default function Library({ refreshKey = 0 }: { refreshKey?: number }) {
  const [links, setLinks] = useState<LinkView[]>([]);
  const [dup, setDup] = useState(0);
  const [f, setF] = useState<Filters>(emptyFilters);
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [edit, setEdit] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [paste, setPaste] = useState("");
  const [bGroup, setBGroup] = useState("");
  const [bTag, setBTag] = useState("");
  const [bPrio, setBPrio] = useState(2);
  const [armDel, clickDel] = useArm();
  const [armClr, clickClr] = useArm();
  const [leagues, setLeagues] = useState("");
  const [spec, setSpec] = useState("");
  const [armSpec, clickSpec] = useArm();

  const refresh = () => api.get().then((l) => { setLinks(l.links); setDup(l.meta.dup); });
  useEffect(() => void refresh(), [refreshKey]);

  const rows = useMemo(() => filterLinks(links, f), [links, f]);
  const pages = Math.max(1, Math.ceil(rows.length / PER));
  const cur = Math.min(page, pages);
  const shown = rows.slice((cur - 1) * PER, cur * PER);
  const setFilter = (p: Partial<Filters>) => { setF({ ...f, ...p }); setPage(1); };

  async function doImport(name: string, text: string) {
    const r = await api.import(name, text);
    return r;
  }
  async function onFiles(files: FileList | File[] | null) {
    if (!files) return;
    let added = 0, d = 0;
    for (const file of Array.from(files)) {
      const r = await doImport(file.name, await file.text());
      added += r.added; d += r.dup;
    }
    setMsg(`เพิ่ม ${added} · ซ้ำ ${d}`);
    refresh();
  }
  async function onPaste() {
    if (!paste.trim()) return;
    const r = await doImport("paste", paste);
    setMsg(`เพิ่ม ${r.added} · ซ้ำ ${r.dup}`);
    setPaste("");
    refresh();
  }
  async function copy(text: string, what: string) {
    try { await navigator.clipboard.writeText(text); setMsg(`คัดลอก ${what} แล้ว`); }
    catch { setPaste(text); setMsg("คัดลอกไม่ได้ ใส่ไว้ในช่องวางให้แล้ว"); }
  }

  const ids = () => [...sel];
  async function bulk(b: Bulk) {
    if (!sel.size) return setMsg("ยังไม่ได้เลือกลิงก์");
    await api.bulk(ids(), b);
    refresh();
  }
  async function del() {
    if (!sel.size) return setMsg("ยังไม่ได้เลือกลิงก์");
    if (!clickDel()) return;
    await api.remove(ids());
    setSel(new Set());
    refresh();
  }
  async function autoName() {
    const n = await api.autoName(ids());
    setMsg(`ตั้งชื่อแล้ว ${n} รายการ`);
    refresh();
  }
  async function changeLeague(expand: boolean) {
    if (!sel.size) return setMsg("ยังไม่ได้เลือกลิงก์");
    try {
      const r = await api.changeLeague(ids(), leagues.split(","), expand);
      setMsg(`เปลี่ยน league ${r.changed} · เพิ่มสำเนา ${r.added} · คงเดิม (อื่นๆ) ${r.kept}`);
      refresh();
    } catch (e) { setMsg(String(e)); }
  }
  async function convertGz() {
    if (!sel.size) return setMsg("ยังไม่ได้เลือกลิงก์");
    const [ok, fail] = await api.convertGz(ids());
    setMsg(ok + fail ? `แปลง H4sI→?q= สำเร็จ ${ok} · ล้มเหลว ${fail}` : "ไม่มีลิงก์แบบ H4sI ในที่เลือก");
    refresh();
  }
  async function deleteSpec() {
    if (!spec.trim()) return setMsg("ระบุลำดับ เช่น 1,5,10-20");
    if (!clickSpec()) return;
    try { setMsg(`ลบ ${await api.deleteSpec(spec)} ลิงก์`); setSpec(""); setSel(new Set()); refresh(); }
    catch (e) { setMsg(String(e)); }
  }
  async function clearAll() {
    if (!clickClr()) return;
    await api.clear();
    setSel(new Set());
    refresh();
  }
  async function save(l: LinkView, patch: Partial<LinkView>) {
    const { kind: _k, league: _l, ...link } = { ...l, ...patch };
    await api.update(link);
    refresh();
  }
  const toggle = (id: string) =>
    setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const select = (list: LinkView[]) => setSel((s) => new Set([...s, ...list.map((l) => l.id)]));

  const enabled = links.filter((l) => l.on && l.kind !== "other").length;
  const other = links.filter((l) => l.kind === "other").length;
  const sb = (k: keyof Filters, label: string, opts: [string, string][]) => (
    <Field label={label}>
      <select className={ctl} value={f[k]} onChange={(e) => setFilter({ [k]: e.target.value } as Partial<Filters>)} aria-label={label}>
        {opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </Field>
  );

  return (
    <section className="flex flex-col gap-5">
      <Stats items={[["ทั้งหมด", links.length], ["เปิดใช้งาน", enabled], ["ซ้ำที่ตัดออก", dup], ["ไม่ใช่ trade", other]]} />

      <Panel title="นำเข้า / ส่งออก"
        actions={<>
          <label className={btn}>
            นำเข้าไฟล์
            <input type="file" multiple accept=".txt,.json,.html,.htm" hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
          </label>
          <button className={btn} onClick={async () => copy(await api.exportJson(), "JSON ทั้งหมด")}>Copy JSON ทั้งหมด</button>
          <button className={btn} onClick={() => copy(rows.map((l) => l.url).join("\n"), "ลิงก์ตามตัวกรอง")}>Copy ลิงก์ (ตามตัวกรอง)</button>
        </>}>
        <div className="flex gap-2 border border-dashed border-bone/25 p-2 hover:border-accent/60"
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFiles(e.dataTransfer.files); }}>
          <textarea className={`${ctl} h-16 flex-1 font-mono text-xs`} placeholder="วางลิงก์ หรือรายการ (บรรทัดหัวข้อ = ชื่อกลุ่ม) · หรือลากไฟล์มาวางตรงนี้" value={paste} onChange={(e) => setPaste(e.target.value)} />
          <button className={btnPrimary} onClick={onPaste}>เพิ่ม</button>
        </div>
        <span className="font-mono text-xs min-h-4 text-accent" role="status">{msg}</span>
      </Panel>

      <Panel>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <Field label="ค้นหา" className="col-span-2">
            <input className={ctl} placeholder="ชื่อ/กลุ่ม/หมวด/tag/โน้ต/ราคา/URL" value={f.q} onChange={(e) => setFilter({ q: e.target.value })} aria-label="ค้นหา" />
          </Field>
          {sb("league", "League", [["", "ทั้งหมด"], ...uniq(links, (l) => l.league).map((x): [string, string] => [x, x])])}
          {sb("kind", "Kind", [["", "ทั้งหมด"], ...(Object.keys(KIND_LABEL) as Kind[]).map((k): [string, string] => [k, KIND_LABEL[k]])])}
          {sb("cat", "Category", [["", "ทั้งหมด"], ...uniq(links, (l) => l.cat).map((x): [string, string] => [x, x])])}
          {sb("group", "Group", [["", "ทั้งหมด"], ...uniq(links, (l) => l.group).map((x): [string, string] => [x, x])])}
          {sb("state", "State", [["", "All"], ["on", "Enabled"], ["off", "Disabled"], ["new", "Never checked"]])}
          {sb("sort", "Sort", [["order", "Library order"], ["title", "Title"], ["prio", "Priority"], ["group", "Group"], ["last", "Last checked"], ["opens", "Times opened"]])}
        </div>
      </Panel>

      <Panel title="จัดการที่เลือก" hint={<span className="font-mono">เลือก {sel.size} · แสดง {rows.length}/{links.length}</span>}
        actions={<>
          <button className={btnSm} onClick={() => select(shown)}>เลือกหน้านี้</button>
          <button className={btnSm} onClick={() => select(rows)}>เลือกทั้งหมด</button>
          <button className={btnSm} onClick={() => setSel(new Set())}>ไม่เลือก</button>
        </>}>
        <div className="flex flex-wrap gap-2 items-center">
          <input className={`${ctl} w-32`} placeholder="กลุ่ม" value={bGroup} onChange={(e) => setBGroup(e.target.value)} aria-label="กลุ่มใหม่" />
          <button className={btn} onClick={() => bulk({ op: "group", value: bGroup })}>ตั้งกลุ่ม</button>
          <span className="w-px h-6 bg-bone/15" />
          <input className={`${ctl} w-28`} placeholder="tag" value={bTag} onChange={(e) => setBTag(e.target.value)} aria-label="tag ใหม่" />
          <button className={btn} onClick={() => bulk({ op: "tag", value: bTag })}>เพิ่ม tag</button>
          <span className="w-px h-6 bg-bone/15" />
          <select className={ctl} value={bPrio} onChange={(e) => setBPrio(Number(e.target.value))} aria-label="ลำดับความสำคัญ">
            <option value={1}>Prio 1</option><option value={2}>Prio 2</option><option value={3}>Prio 3</option>
          </select>
          <button className={btn} onClick={() => bulk({ op: "prio", value: bPrio })}>ตั้ง Prio</button>
          <span className="w-px h-6 bg-bone/15" />
          <button className={btn} onClick={() => bulk({ op: "on", value: true })}>เปิด</button>
          <button className={btn} onClick={() => bulk({ op: "on", value: false })}>ปิด</button>
          <button className={btn} onClick={autoName}>ตั้งชื่ออัตโนมัติ</button>
          <button className={`${btnDanger} ml-auto`} onClick={del}>{armDel ? `กดอีกครั้งเพื่อลบ ${sel.size}` : "ลบที่เลือก"}</button>
        </div>

        <details className="border-t border-bone/15 pt-3">
          <summary className="cursor-pointer text-soft hover:text-accent select-none">เครื่องมือขั้นสูง · league / แปลงรูปแบบ / ลบตามลำดับ / ล้างทั้งหมด</summary>
          <div className="flex flex-wrap gap-2 items-center mt-3">
            <input className={`${ctl} w-64`} placeholder="league (คั่นด้วย , ได้หลายอัน)" value={leagues} onChange={(e) => setLeagues(e.target.value)} aria-label="league ใหม่" />
            <button className={btn} onClick={() => changeLeague(false)}>เปลี่ยน league (ที่เลือก)</button>
            <button className={btn} onClick={() => changeLeague(true)}>เพิ่มสำเนาทุก league</button>
            <button className={btn} onClick={convertGz}>แปลง H4sI → ?q=</button>
          </div>
          <div className="flex flex-wrap gap-2 items-center mt-2">
            <input className={`${ctl} w-48`} placeholder="ลบตามลำดับ 1,5,10-20" value={spec} onChange={(e) => setSpec(e.target.value)} aria-label="ลำดับที่จะลบ" />
            <button className={btnDanger} onClick={deleteSpec}>{armSpec ? "กดอีกครั้งเพื่อลบ" : "ลบตามลำดับ"}</button>
            <button className={`${btnDanger} ml-auto`} onClick={clearAll}>{armClr ? "กดอีกครั้งเพื่อล้างทั้งหมด" : "ล้าง Library"}</button>
          </div>
          <p className="text-xs text-mute mt-2">league ใช้ได้กับลิงก์ ?q= และ H4sI เท่านั้น · ลำดับนับตาม Library ทั้งหมด ไม่ใช่ตามตัวกรอง</p>
        </details>
      </Panel>

      <ul className="panel [&>li]:border-t [&>li]:border-bone/10">
        {shown.map((l) => (
          <li key={l.id} className={`px-4 py-3 hover:bg-raise/60 ${sel.has(l.id) ? "bg-accent/5" : ""} ${l.on ? "" : "opacity-55"}`} data-testid="row">
            <div className="flex items-center gap-4">
              <input type="checkbox" checked={sel.has(l.id)} onChange={() => toggle(l.id)} aria-label="เลือก" />
              <div className="min-w-0 flex-1">
                <b className="block truncate font-semibold">{l.title || l.group || l.url}</b>
                <small className="font-mono text-xs text-mute block truncate">
                  {l.group || "-"} · {KIND_LABEL[l.kind]} · {l.league || "-"} · P{l.prio} · ×{l.opens}
                  {l.tags.length > 0 && ` · ${l.tags.map((t) => "#" + t).join(" ")}`}
                  {l.price && ` · ${l.price}`}
                </small>
              </div>
              <label className="flex items-center gap-2 text-xs text-mute cursor-pointer">
                <input type="checkbox" checked={l.on} onChange={(e) => save(l, { on: e.target.checked })} aria-label="เปิดใช้งาน" title="เปิดใช้งาน" />ใช้งาน
              </label>
              <button className={btnSm} onClick={() => setEdit(edit === l.id ? null : l.id)}>แก้ไข</button>
            </div>
            {edit === l.id && <EditRow l={l} onSave={(p) => save(l, p)} />}
          </li>
        ))}
        {!shown.length && <Empty>ไม่มีลิงก์ นำเข้าไฟล์ก่อน หรือปรับตัวกรอง</Empty>}
      </ul>

      <Pager cur={cur} pages={pages} set={setPage} />
    </section>
  );
}

function EditRow({ l, onSave }: { l: LinkView; onSave: (p: Partial<LinkView>) => void }) {
  const [t, setT] = useState({ title: l.title, group: l.group, cat: l.cat, notes: l.notes, price: l.price, prio: l.prio });
  const f = (k: keyof typeof t, label: string) => ({
    value: t[k], className: `${ctl} w-full`, "aria-label": label, placeholder: label,
    onChange: (e: { target: { value: string } }) =>
      setT({ ...t, [k]: k === "prio" ? Number(e.target.value) : e.target.value }),
  });
  return (
    <div className="grid grid-cols-2 gap-2 mt-3 pl-8">
      <input {...f("title", "ชื่อ")} />
      <input {...f("group", "กลุ่ม")} />
      <input {...f("cat", "หมวด")} />
      <input {...f("price", "ราคาที่เจอ")} />
      <input {...f("notes", "โน้ต")} />
      <select {...f("prio", "Prio")}><option value={1}>Prio 1</option><option value={2}>Prio 2</option><option value={3}>Prio 3</option></select>
      <a className={`${ctl} inline-flex items-center font-mono text-xs truncate hover:text-accent`} href={l.url} target="_blank" rel="noopener noreferrer">{l.url}</a>
      <button className={btnPrimary} onClick={() => onSave(t)}>บันทึก</button>
    </div>
  );
}

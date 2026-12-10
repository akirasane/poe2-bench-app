import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { buildTree, emptyFilters, filterLinks, flattenTree, statCounts, uniq, UNGROUPED, type Filters, type GroupBy, type GroupNode } from "./filter";
import GroupModal from "./GroupModal";
import StatPanel from "./StatPanel";
import { ROLE_LABEL, StatChip } from "./StatChip";
import { fmt, inUnit, unitOf, useRates } from "./rates";
import { useStatNames } from "./statNames";
import type { Bulk, Kind, LinkView, Master, Role } from "./types";
import type { ReactNode } from "react";
import { btn, btnDanger, btnPrimary, btnSm, ctl, Empty, Field, Panel, Stats, useArm } from "./ui";

const PER_GROUP = 50;
const OPEN_KEY = "poe2bench.libOpen";
const CHIPS = 4;
const KIND_LABEL: Record<Kind, string> = { gz: "compressed", q: "?q=", other: "non-trade" };
const BY: [GroupBy, string][] = [["group", "Group"], ["variant", "Variant"], ["cat", "Category"], ["league", "League"], ["none", "ไม่จัดกลุ่ม"]];
const emptyMaster: Master = { leagues: [], default_league: "", categories: [], tags: [], aliases: [], stats: { auto: true, days: 7 }, rates: { auto: true, hours: 24, league: "", unit: "divine", warn_stale: true, stale_hours: 24 } };

export default function Library({ refreshKey = 0 }: { refreshKey?: number }) {
  const [links, setLinks] = useState<LinkView[]>([]);
  const [master, setMaster] = useState<Master>(emptyMaster);
  const [dup, setDup] = useState(0);
  const [f, setF] = useState<Filters>(emptyFilters);
  const [shownN, setShownN] = useState<Record<string, number>>({});
  // Folders start collapsed. While a filter is active every folder with a match opens by itself and `shut` holds the ones the user closed.
  const [openSet, setOpenSet] = useState<Set<string>>(() => { try { return new Set<string>(JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]")); } catch { return new Set<string>(); } });
  const [shut, setShut] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [modal, setModal] = useState<string | null>(null);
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

  const refresh = () => {
    void api.get().then((l) => { setLinks(l.links); setDup(l.meta.dup); });
    try { api.masterGet().then(setMaster).catch(() => {}); } catch { /* no backend */ }
  };
  useEffect(() => void refresh(), [refreshKey]);

  const names = useStatNames(master.aliases, refreshKey);
  const unit = unitOf(useRates(refreshKey).view);
  const catLabel = useMemo(() => {
    const m = new Map(master.categories.map((c) => [c.id, c.label]));
    return (id: string) => m.get(id) || id.split(".").pop() || id;
  }, [master.categories]);

  // A link is stale when a stat it uses vanished from the trade stat list or was reworded (see statsync).
  const staleWhy = (l: LinkView) => {
    const gone = (l.bd?.stats ?? []).filter((s) => names.missing(s.id)).length;
    const reworded = (l.bd?.stats ?? []).filter((s) => names.changed(s.id)).length;
    return [gone ? `${gone} stat หายจาก stat list` : "", reworded ? `${reworded} stat เปลี่ยนข้อความ` : ""].filter(Boolean).join(" · ");
  };
  const all = useMemo(() => links.map((l) => ({ ...l, stale: staleWhy(l) !== "" })), [links, names]); // eslint-disable-line react-hooks/exhaustive-deps
  const staleCount = all.filter((l) => l.stale).length;
  const rows = useMemo(() => filterLinks(all, f), [all, f]);
  const counts = useMemo(() => statCounts(all, f), [all, f]);
  const tree = useMemo(() => buildTree(rows, f.by, catLabel), [rows, f.by, catLabel]);
  const nodes = useMemo(() => flattenTree(tree), [tree]);
  const filtering = f.q !== "" || f.inc.length > 0 || f.exc.length > 0 || f.league !== "" || f.kind !== "" || f.cat !== "" || f.group !== "" || f.state !== "";
  const isOpen = (path: string) => (filtering ? !shut.has(path) : openSet.has(path));
  const setOpenTo = (next: Set<string>) => { setOpenSet(next); setShut(new Set()); try { localStorage.setItem(OPEN_KEY, JSON.stringify([...next])); } catch { /* storage off */ } };
  const toggleNode = (path: string) => {
    if (filtering) { setShut((c) => { const n = new Set(c); if (n.has(path)) n.delete(path); else n.add(path); return n; }); return; }
    const n = new Set(openSet); if (n.has(path)) n.delete(path); else n.add(path); setOpenTo(n);
  };
  /** Show folders down to level `lv` (1 = only the top folders). `null` opens everything. */
  const showLevel = (lv: number | null) => { setShut(new Set()); setOpenTo(new Set(nodes.filter((n) => lv === null || (n.kids.length > 0 && n.depth < lv - 1)).map((n) => n.path))); };
  const depthMax = nodes.reduce((m, n) => Math.max(m, n.depth), 0) + 1;
  const setFilter = (p: Partial<Filters>) => { setF((x) => ({ ...x, ...p })); setShownN({}); };

  const leagueOpts = useMemo(() => {
    const live = master.leagues.filter((l) => !l.archived).map((l) => l.name);
    return [...new Set([...live, ...uniq(links, (l) => l.league)])];
  }, [master.leagues, links]);
  const groupNames = useMemo(() => uniq(links, (l) => l.group), [links]);

  async function doImport(name: string, text: string) { return api.import(name, text); }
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

  /** Every URL in the library, grouped, as a .txt the importer reads back. */
  async function saveText() {
    try {
      const text = await api.exportText();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
      a.download = `poe2-bench-urls-${new Date().toISOString().slice(0, 10)}.txt`;
      a.click();
      URL.revokeObjectURL(a.href);
      setMsg("บันทึกไฟล์ URL ทั้งหมดแล้ว");
    } catch (e) { setMsg(`ส่งออกไม่ได้: ${e}`); }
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
    const { kind: _k, league: _l, bd: _b, stale: _s, ...link } = { ...l, ...patch };
    await api.update(link);
    refresh();
  }
  const toggle = (id: string) =>
    setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleStat = (id: string) =>
    setFilter({ inc: f.inc.includes(id) ? f.inc.filter((x) => x !== id) : [...f.inc, id], exc: f.exc.filter((x) => x !== id) });

  const enabled = links.filter((l) => l.on && l.kind !== "other").length;
  const other = links.filter((l) => l.kind === "other").length;
  const sb = (k: "kind" | "state" | "sort", label: string, opts: [string, string][]) => (
    <Field label={label}>
      <select className={`${ctl} w-full`} value={f[k]} onChange={(e) => setFilter({ [k]: e.target.value } as Partial<Filters>)} aria-label={label}>
        {opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </Field>
  );
  const chip = (on: boolean) => `h-7 px-2.5 text-xs border cursor-pointer ${on ? "bg-accent border-accent text-ink" : "border-bone/25 hover:border-accent"}`;

  const active: { key: string; label: string; cls: string; off: () => void }[] = [
    ...f.inc.map((id) => ({ key: `i${id}`, label: `มี: ${names.short(id)}`, cls: "bg-accent border-accent text-ink", off: () => toggleStat(id) })),
    ...f.exc.map((id) => ({ key: `e${id}`, label: `ไม่มี: ${names.short(id)}`, cls: "border-danger/60 text-danger", off: () => setFilter({ exc: f.exc.filter((x) => x !== id) }) })),
    ...(f.league ? [{ key: "l", label: `League: ${f.league}`, cls: "border-bone/50", off: () => setFilter({ league: "" }) }] : []),
    ...(f.state ? [{ key: "s", label: `State: ${({ on: "Enabled", off: "Disabled", new: "Never checked", stale: "stat เปลี่ยน" } as Record<string, string>)[f.state]}`, cls: "border-bone/50", off: () => setFilter({ state: "" }) }] : []),
    ...(f.cat ? [{ key: "c", label: `Category: ${catLabel(f.cat)}`, cls: "border-bone/50", off: () => setFilter({ cat: "" }) }] : []),
  ];

  const renderRow = (l: LinkView) => {
    const stats = l.bd?.stats ?? [];
    const ordered = [...stats].sort((a, b) => Number(f.inc.includes(b.id)) - Number(f.inc.includes(a.id)));
    const isOpenRow = open === l.id;
    return (
      <li key={l.id} className={`${sel.has(l.id) ? "bg-accent/5" : ""} ${l.on ? "" : "opacity-55"}`} data-testid="row">
        <div className="flex items-center gap-4 px-3.5 py-2.5">
          <input type="checkbox" checked={sel.has(l.id)} onChange={() => toggle(l.id)} aria-label="เลือก" />
          <div className="min-w-0 flex-1 flex flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline gap-2">
              <b className="font-semibold">{l.title || l.group || l.url}</b>
              {l.stale && <span title={staleWhy(l)} className="font-mono text-[10px] border border-accent text-accent px-1.5">stat เปลี่ยน</span>}
              <small className="font-mono text-[11px] text-mute">
                {[l.cat ? catLabel(l.cat) : "", KIND_LABEL[l.kind], l.league || "-", `P${l.prio}`, `×${l.opens}`, stats.length ? `${stats.length} stats` : ""].filter(Boolean).join(" · ")}
                {l.tags.length > 0 && ` · ${l.tags.map((t) => "#" + t).join(" ")}`}
              </small>
            </div>
            {stats.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {ordered.slice(0, CHIPS).map((s) => <StatChip key={s.id} s={s} name={names.short(s.id)} title={`${names.full(s.id)} · ${ROLE_LABEL[s.role]}`} hit={f.inc.includes(s.id)} onPick={toggleStat} />)}
                {stats.length > CHIPS && <button className="px-2 py-0.5 text-xs border border-dashed border-bone/25 text-soft cursor-pointer hover:border-accent" onClick={() => setOpen(isOpenRow ? null : l.id)}>+{stats.length - CHIPS}</button>}
              </div>
            )}
          </div>
          {l.price && (
            <span className="font-mono text-xs text-ok whitespace-nowrap text-right">
              {l.price}
              {l.price_div != null && unit && !inUnit(l.price, unit.name) && (
                <small className="block text-mute" data-testid="price-conv">≈ {fmt(l.price_div / unit.pv)} {unit.name}{l.price_low ? " · อัตราอาจไม่แม่น" : ""}</small>
              )}
            </span>
          )}
          <label className="flex items-center gap-2 text-xs text-mute cursor-pointer">
            <input type="checkbox" checked={l.on} onChange={(e) => void save(l, { on: e.target.checked })} aria-label="เปิดใช้งาน" title="เปิดใช้งาน" />ใช้งาน
          </label>
          {stats.length > 0 && <button className={btnSm} aria-expanded={isOpenRow} onClick={() => setOpen(isOpenRow ? null : l.id)}>{isOpenRow ? "ซ่อน" : "แยก stat"}</button>}
          <button className={btnSm} onClick={() => setEdit(edit === l.id ? null : l.id)}>แก้ไข</button>
        </div>
        {isOpenRow && <Breakdown l={l} f={f} name={names.short} full={names.full} onPick={toggleStat} />}
        {edit === l.id && <EditRow l={l} onSave={(p) => save(l, p)} />}
      </li>
    );
  };

  const renderNode = (n: GroupNode): ReactNode => {
    const open = isOpen(n.path);
    const limit = shownN[n.path] ?? PER_GROUP;
    const canManage = f.by === "group" && n.path !== UNGROUPED && n.links.length > 0;
    return (
      <section key={n.path} className={n.depth === 0 ? "panel" : "border-t border-bone/10"} aria-label={n.path}>
        <div className={`flex items-stretch ${n.depth === 0 ? "bg-raise" : "bg-ink/40"} ${open ? "border-b border-bone/10" : ""}`}>
          <button aria-expanded={open} style={{ paddingLeft: 14 + n.depth * 18 }} className="flex-1 min-w-0 flex items-center gap-3 pr-3.5 py-2.5 text-left cursor-pointer" onClick={() => toggleNode(n.path)}>
            <span aria-hidden="true" className="font-mono text-accent w-3">{open ? "▾" : "▸"}</span>
            <b className={`flex-1 min-w-0 truncate ${n.depth === 0 ? "font-display tracking-wide uppercase" : "font-semibold"}`}>{n.name}</b>
            {n.kids.length > 0 && <span className="font-mono text-[11px] text-mute border border-bone/25 px-1.5">{n.kids.length} กลุ่มย่อย</span>}
            <span className="font-mono text-xs text-soft">{n.total} ลิงก์ · เปิด {n.enabled}</span>
          </button>
          {canManage && <button className="px-3.5 text-xs border-l border-bone/15 hover:text-accent cursor-pointer" onClick={() => setModal(n.path)}>จัดการ URL</button>}
        </div>
        {open && (
          <>
            {n.kids.map((k) => renderNode(k))}
            {n.links.length > 0 && (
              <ul className="[&>li]:border-t [&>li]:border-bone/10 first:[&>li]:border-t-0">
                {n.links.slice(0, limit).map(renderRow)}
                {n.links.length > limit && (
                  <li className="px-3.5 py-2"><button className={btnSm} onClick={() => setShownN((s) => ({ ...s, [n.path]: limit + PER_GROUP }))}>แสดงเพิ่ม ({n.links.length - limit} ที่เหลือ)</button></li>
                )}
              </ul>
            )}
          </>
        )}
      </section>
    );
  };

  return (
    <section className="flex flex-col gap-5">
      <Stats items={[["ทั้งหมด", links.length], ["เปิดใช้งาน", enabled], ["ซ้ำที่ตัดออก", dup], ["ไม่ใช่ trade", other]]} />

      <Panel title="นำเข้า / ส่งออก"
        actions={<>
          <label className={btn}>
            นำเข้าไฟล์
            <input type="file" multiple accept=".txt,.json,.html,.htm" hidden onChange={(e) => { void onFiles(e.target.files); e.target.value = ""; }} />
          </label>
          <button className={btn} onClick={async () => copy(await api.exportText(), "URL ทั้งหมด")}>Copy URL ทั้งหมด</button>
          <button className={btn} onClick={() => void saveText()}>บันทึก URL ทั้งหมด (.txt)</button>
          <button className={btn} onClick={async () => copy(await api.exportJson(), "JSON ทั้งหมด")}>Copy JSON ทั้งหมด</button>
          <button className={btn} onClick={() => copy(rows.map((l) => l.url).join("\n"), "ลิงก์ตามตัวกรอง")}>Copy ลิงก์ (ตามตัวกรอง)</button>
        </>}>
        <div className="flex gap-2 border border-dashed border-bone/25 p-2 hover:border-accent/60"
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void onFiles(e.dataTransfer.files); }}>
          <textarea className={`${ctl} h-16 flex-1 font-mono text-xs`} placeholder="วางลิงก์ หรือรายการ (บรรทัดหัวข้อ = ชื่อกลุ่ม) · หรือลากไฟล์มาวางตรงนี้" value={paste} onChange={(e) => setPaste(e.target.value)} />
          <button className={btnPrimary} onClick={onPaste}>เพิ่ม</button>
        </div>
        <span className="font-mono text-xs min-h-4 text-accent" role="status">{msg}</span>
      </Panel>

      <div className="flex flex-wrap gap-4 items-start">
        <aside className="flex-1 basis-72 max-w-80 min-w-0 flex flex-col gap-4">
          <div className="panel p-3 flex flex-col gap-2">
            <span className="label">จัดกลุ่มตาม</span>
            <div className="flex flex-wrap gap-1">
              {BY.map(([k, t]) => <button key={k} className={chip(f.by === k)} aria-pressed={f.by === k} onClick={() => setFilter({ by: k })}>{t}</button>)}
            </div>
          </div>
          <StatPanel f={f} counts={counts} short={names.short} full={names.full} set={setFilter} />
          <div className="panel p-3 flex flex-col gap-2">
            <span className="label">League / Category</span>
            <div className="flex flex-wrap gap-1">
              {leagueOpts.map((x) => <button key={x} className={chip(f.league === x)} aria-pressed={f.league === x} onClick={() => setFilter({ league: f.league === x ? "" : x })}>{x}</button>)}
            </div>
            <div className="flex flex-wrap gap-1">
              {uniq(links, (l) => l.cat).map((x) => <button key={x} className={chip(f.cat === x)} aria-pressed={f.cat === x} onClick={() => setFilter({ cat: f.cat === x ? "" : x })}>{catLabel(x)}</button>)}
            </div>
          </div>
        </aside>

        <main className="flex-[999_1_560px] min-w-0 flex flex-col gap-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <Field label="ค้นหา" className="col-span-2">
              <input className={ctl} placeholder="ชื่อ/กลุ่ม/หมวด/tag/โน้ต/ราคา/URL" value={f.q} onChange={(e) => setFilter({ q: e.target.value })} aria-label="ค้นหา" />
            </Field>
            {sb("kind", "Kind", [["", "ทั้งหมด"], ...(Object.keys(KIND_LABEL) as Kind[]).map((k): [string, string] => [k, KIND_LABEL[k]])])}
            {sb("state", "State", [["", "All"], ["on", "Enabled"], ["off", "Disabled"], ["new", "Never checked"], ["stale", "stat เปลี่ยน"]])}
            {sb("sort", "Sort", [["order", "Library order"], ["title", "Title"], ["prio", "Priority"], ["group", "Group"], ["last", "Last checked"], ["opens", "Times opened"]])}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 min-h-8">
            <span className="label">ตัวกรอง</span>
            {active.map((a) => <button key={a.key} className={`h-7 px-2.5 text-xs border cursor-pointer ${a.cls}`} aria-label={`เอาตัวกรองออก ${a.label}`} onClick={a.off}>{a.label} ×</button>)}
            {active.length ? (
              <button className="text-xs text-mute hover:text-accent cursor-pointer" onClick={() => setF({ ...emptyFilters, by: f.by, q: f.q })}>ล้างตัวกรอง</button>
            ) : <span className="text-xs text-mute">ยังไม่ได้กรอง · คลิก stat ด้านซ้าย หรือคลิก chip ในแถวเพื่อกรอง</span>}
          </div>

          {staleCount > 0 && f.state !== "stale" && (
            <div className="panel border-accent/50 px-3.5 py-2.5 flex flex-wrap items-center gap-3 text-xs">
              <span className="text-soft"><b className="text-accent">{staleCount}</b> ลิงก์ใช้ stat ที่หายหรือเปลี่ยนข้อความใน stat list (หลังรีเฟรช) ผลค้นหาอาจไม่เหมือนเดิม</span>
              <button className={`${btnSm} ml-auto`} onClick={() => setFilter({ state: "stale" })}>ดูเฉพาะที่กระทบ</button>
              <button className={btnSm} onClick={() => void api.statsAck().then(refresh)}>รับทราบ (ล้างป้ายข้อความเปลี่ยน)</button>
            </div>
          )}

          <Panel title="จัดการที่เลือก" hint={<span className="font-mono">เลือก {sel.size} · แสดง {rows.length}/{links.length}</span>}
            actions={<>
              <button className={btnSm} onClick={() => setSel((s) => new Set([...s, ...rows.map((l) => l.id)]))}>เลือกทั้งหมดที่ตรงกับตัวกรอง ({rows.length})</button>
              <button className={btnSm} onClick={() => setSel(new Set())}>ไม่เลือก</button>
            </>}>
            <div className="flex flex-wrap gap-2 items-center">
              <input className={`${ctl} w-32`} placeholder="กลุ่ม" list="lib-groups" value={bGroup} onChange={(e) => setBGroup(e.target.value)} aria-label="กลุ่มใหม่" />
              <datalist id="lib-groups">{groupNames.map((g) => <option key={g} value={g} />)}</datalist>
              <button className={btn} onClick={() => bulk({ op: "group", value: bGroup })}>ตั้งกลุ่ม</button>
              <span className="w-px h-6 bg-bone/15" />
              <input className={`${ctl} w-28`} placeholder="tag" list="lib-tags" value={bTag} onChange={(e) => setBTag(e.target.value)} aria-label="tag ใหม่" />
              <datalist id="lib-tags">{master.tags.filter((t) => !t.archived).map((t) => <option key={t.name} value={t.name} />)}</datalist>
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
                <input className={`${ctl} w-64`} placeholder="league (คั่นด้วย , ได้หลายอัน)" list="lib-leagues" value={leagues} onChange={(e) => setLeagues(e.target.value)} aria-label="league ใหม่" />
                <datalist id="lib-leagues">{leagueOpts.map((g) => <option key={g} value={g} />)}</datalist>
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

          {tree.length > 0 && (
            <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="กางหรือยุบกลุ่ม">
              <span className="label">แสดงถึงระดับ</span>
              {Array.from({ length: Math.min(depthMax, 3) }, (_, i) => i + 1).map((lv) => <button key={lv} className={btnSm} onClick={() => showLevel(lv)}>{lv}</button>)}
              <button className={btnSm} onClick={() => showLevel(null)}>กางทั้งหมด</button>
              <button className={btnSm} onClick={() => showLevel(1)}>ยุบทั้งหมด</button>
              <span className="font-mono text-xs text-mute ml-auto">{rows.length} ลิงก์ · {nodes.length} กลุ่ม</span>
            </div>
          )}
          {tree.map((n) => renderNode(n))}
          {!tree.length && <ul className="panel"><Empty>ไม่มีลิงก์ นำเข้าไฟล์ก่อน หรือปรับตัวกรอง{f.inc.length > 1 && f.mode === "all" ? " · ลอง “ตัวใดตัวหนึ่ง”" : ""}</Empty></ul>}
        </main>
      </div>

      {modal !== null && (
        <GroupModal name={modal} links={links} groups={groupNames} leagues={leagueOpts}
          onClose={() => { setModal(null); refresh(); }} onRenamed={setModal} onChanged={refresh} />
      )}
    </section>
  );
}

/** Expanded row: stats split by role, plus item filters. Clicking a stat adds it to the include filter. */
function Breakdown({ l, f, name, full, onPick }: {
  l: LinkView; f: Filters; name: (id: string) => string; full: (id: string) => string; onPick: (id: string) => void;
}) {
  const stats = l.bd?.stats ?? [];
  const wt = stats.filter((s) => s.role === "wt");
  const wmin = wt.find((s) => s.group_min != null)?.group_min;
  const block = (role: Role, head: string) => {
    const xs = stats.filter((s) => s.role === role);
    if (!xs.length) return null;
    return (
      <div className="flex-1 basis-64 flex flex-col gap-1.5 pt-2.5" key={role}>
        <span className={`label ${role === "req" ? "!text-accent" : ""}`}>{head} · {xs.length}</span>
        {xs.map((s) => <StatChip key={s.id} s={s} name={name(s.id)} title={full(s.id)} hit={f.inc.includes(s.id)} onPick={onPick} block />)}
      </div>
    );
  };
  return (
    <div className="flex flex-wrap gap-4 pl-11 pr-3.5 pb-3.5 border-t border-dashed border-bone/15">
      {block("req", "ต้องมี")}
      {block("wt", `ถ่วงน้ำหนัก${wmin != null ? ` (รวม ≥ ${wmin})` : ""}`)}
      {block("cnt", `อย่างน้อย ${stats.find((s) => s.role === "cnt")?.group_min ?? 1} ใน`)}
      {block("not", "ห้ามมี")}
      {block("off", "ปิดอยู่")}
      {(l.bd?.eq.length ?? 0) > 0 && (
        <div className="flex-1 basis-64 pt-2.5 flex flex-col gap-1.5">
          <span className="label">Item</span>
          <span className="font-mono text-xs text-soft">{[l.bd!.base_type, ...l.bd!.eq.map((e) => `${e.key} ${e.min ?? ""}${e.max != null ? `–${e.max}` : "+"}`)].filter(Boolean).join(" · ")}</span>
        </div>
      )}
      {!stats.length && <span className="text-xs text-mute pt-2.5">ไม่มี stat</span>}
    </div>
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
    <div className="grid grid-cols-2 gap-2 mt-3 pl-8 px-3.5 pb-3">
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

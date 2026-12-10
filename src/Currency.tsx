import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { ago, fmt, hasRates, SHORT, UNIT_IDS, unitOf, useRates } from "./rates";
import type { Rate, RatesCfg } from "./types";
import { btn, btnPrimary, btnSm, ctl, Empty, Panel } from "./ui";

type Sort = "pv" | "volume" | "change" | "name";
const SORTS: [Sort, string][] = [["pv", "ราคา (สูง → ต่ำ)"], ["volume", "ปริมาณซื้อขาย"], ["change", "เปลี่ยนมากสุด"], ["name", "ชื่อ"]];
const last = (r: Rate) => [...r.spark].reverse().find((x): x is number => x != null) ?? 0;
const shortName = (r: Rate) => SHORT[r.id] ?? r.name;

function Spark({ data, up }: { data: (number | null)[]; up: boolean }) {
  const v = data.filter((x): x is number => x != null);
  if (v.length < 2) return <span className="w-24 text-mute text-xs">—</span>;
  const lo = Math.min(...v), hi = Math.max(...v), rg = hi - lo || 1;
  const pts = data.map((y, i) => (y == null ? null : `${(2 + (i * 92) / (data.length - 1)).toFixed(1)},${(22 - ((y - lo) / rg) * 20).toFixed(1)}`)).filter(Boolean).join(" ");
  return <svg width="96" height="24" viewBox="0 0 96 24" aria-hidden className="shrink-0"><polyline points={pts} fill="none" stroke={up ? "var(--color-ok)" : "var(--color-danger)"} strokeWidth="1.5" /></svg>;
}

/** Exchange rates from poe.ninja: converter, rate table, side-by-side compare. */
export default function Currency({ onChanged }: { onChanged?: () => void }) {
  const { view, setView } = useRates();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState("1");
  const [from, setFrom] = useState("exalted");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [sort, setSort] = useState<Sort>("pv");
  const [sel, setSel] = useState<Set<string>>(new Set(["divine", "exalted", "chaos"]));
  const [league, setLeague] = useState("");
  useEffect(() => { if (view) setLeague(view.cfg.league || view.league); }, [view?.league, view?.cfg.league]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = view?.rates.items ?? [];
  const unit = unitOf(view);
  const cfg = view?.cfg;

  async function saveCfg(patch: Partial<RatesCfg>) {
    if (!cfg) return null;
    try { const v = await api.ratesCfgSet({ ...cfg, ...patch }); setView(v); return v; } catch (e) { setMsg(`บันทึกไม่ได้: ${e}`); return null; }
  }
  async function refresh() {
    setBusy(true);
    setMsg("");
    try {
      if (cfg && league.trim() !== (cfg.league || view?.league)) await saveCfg({ league: league.trim() });
      const v = await api.ratesRefresh();
      setView(v);
      setMsg(`อัปเดตอัตราแล้ว · ${v.rates.items.length} สกุลเงิน · ${v.rates.league}`);
      onChanged?.();
    } catch (e) { setMsg(`ดึงอัตราไม่ได้ (ใช้ของเดิมต่อ): ${e}`); }
    setBusy(false);
  }

  const amt = parseFloat(amount.replace(",", ".")) || 0;
  const src = items.find((r) => r.id === from);
  const targets = UNIT_IDS.map((id) => items.find((r) => r.id === id)).filter((r): r is Rate => !!r);
  const cats = useMemo(() => [...new Set(items.map((r) => r.category).filter(Boolean))], [items]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const l = items.filter((r) => (!cat || r.category === cat) && (!s || r.name.toLowerCase().includes(s)));
    const cmp: Record<Sort, (a: Rate, b: Rate) => number> = {
      pv: (a, b) => b.pv - a.pv, volume: (a, b) => b.volume - a.volume,
      change: (a, b) => Math.abs(last(b)) - Math.abs(last(a)), name: (a, b) => a.name.localeCompare(b.name),
    };
    return [...l].sort(cmp[sort]);
  }, [items, q, cat, sort]);
  const picked = items.filter((r) => sel.has(r.id));
  const toggle = (id: string) => setSel((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-soft border-b border-bone/15 pb-3">
        <span>poe.ninja · <b className="text-bone">{view?.rates.league || view?.league || "—"}</b></span>
        <span>{view && view.rates.fetched_at ? <>ดึงล่าสุด <b className="text-ok">{ago(view.rates.fetched_at)}</b> ({new Date(view.rates.fetched_at).toLocaleString("th-TH")})</> : "ยังไม่เคยดึงอัตรา"}</span>
        <span>{items.length} สกุลเงิน</span>
        <button className={`${btnPrimary} ml-auto`} disabled={busy} onClick={() => void refresh()}>{busy ? "กำลังดึง…" : "รีเฟรชอัตรา"}</button>
      </div>
      {msg && <p role="status" className="text-xs text-soft">{msg}</p>}

      <div className="flex flex-wrap gap-4 items-start">
        <div className="flex-1 basis-[620px] min-w-0 flex flex-col gap-4">
          {!hasRates(view) ? (
            <Empty>ยังไม่มีอัตราสกุลเงิน กด “รีเฟรชอัตรา” เพื่อดึงจาก poe.ninja (ต้องมีอินเทอร์เน็ต)</Empty>
          ) : (
            <>
              <Panel title="ตัวแปลงสกุลเงิน" hint="ใช้อัตราตลาดจาก poe.ninja ไม่ใช่ราคาที่ลงขายจริง ราคาในหน้า trade อาจต่างกันได้">
                <div className="flex flex-wrap gap-2 items-end">
                  <label className="flex flex-col gap-1 w-32"><span className="label">จำนวน</span>
                    <input aria-label="จำนวน" className={`${ctl} font-mono`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                  </label>
                  <label className="flex flex-col gap-1 flex-1 basis-60"><span className="label">สกุลต้นทาง</span>
                    <select aria-label="สกุลต้นทาง" className={ctl} value={from} onChange={(e) => setFrom(e.target.value)}>
                      {items.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </label>
                  {src && <span className="font-mono text-xs text-mute pb-3">1 {shortName(src)} = {fmt(src.pv)} Divine</span>}
                </div>
                {src && (
                  <div className="flex flex-wrap gap-2" data-testid="conv">
                    {targets.map((t) => (
                      <div key={t.id} className={`flex-1 basis-36 min-w-0 border p-3 flex flex-col gap-1 ${t.id === from ? "border-accent bg-accent/5" : "border-bone/15 bg-ink"}`}>
                        <span className="label">{t.name}</span>
                        <b className="font-display text-3xl leading-tight">{fmt((amt * src.pv) / t.pv)}</b>
                        <span className="font-mono text-[11px] text-mute">1 {shortName(src)} = {fmt(src.pv / t.pv)} {shortName(t)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>

              <section className="panel" aria-label="ตารางอัตรา">
                <div className="flex flex-wrap gap-2 items-center p-3 border-b border-bone/15">
                  <input aria-label="ค้นหาสกุลเงิน" placeholder="ค้นหาสกุลเงิน" className={`${ctl} flex-1 basis-48`} value={q} onChange={(e) => setQ(e.target.value)} />
                  {["", ...cats].map((c) => (
                    <button key={c || "all"} className={`${btnSm} ${cat === c ? "!bg-accent !text-ink !border-accent" : ""}`} aria-pressed={cat === c} onClick={() => setCat(c)}>{c || "ทั้งหมด"}</button>
                  ))}
                  <select aria-label="เรียงตาม" className={ctl} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                    {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
                <div className="overflow-x-auto"><div className="min-w-[640px]">
                  <div className="flex gap-3 px-3.5 py-2 bg-panel border-b border-bone/15 label">
                    <span className="w-6" /><span className="flex-[2]">สกุลเงิน</span><span className="flex-[1.3] text-right">ราคา ({unit?.name ?? "Divine"})</span>
                    <span className="flex-1 text-right">ปริมาณ (Div)</span><span className="w-24">แนวโน้ม</span><span className="w-[70px] text-right">เปลี่ยน</span>
                  </div>
                  <ul>
                    {rows.map((r) => {
                      const ch = last(r), up = ch >= 0;
                      return (
                        <li key={r.id} data-testid="rate-row" className={`flex gap-3 items-center px-3.5 py-2 border-b border-bone/10 ${sel.has(r.id) ? "bg-accent/5" : ""}`}>
                          <input type="checkbox" className="w-6" aria-label={`เทียบ ${r.name}`} checked={sel.has(r.id)} onChange={() => toggle(r.id)} />
                          <span className="flex-[2] min-w-0 flex items-center gap-2"><b className="font-semibold truncate">{r.name}</b>
                            {r.volume < 1 && <span title="ปริมาณซื้อขายต่ำ อัตราอาจไม่แม่น" className="font-mono text-[10px] border border-accent text-accent px-1.5 whitespace-nowrap">ปริมาณต่ำ</span>}
                          </span>
                          <span className="flex-[1.3] text-right font-mono text-[13px]">{fmt(r.pv / (unit?.pv ?? 1))}</span>
                          <span className="flex-1 text-right font-mono text-xs text-soft">{fmt(r.volume)}</span>
                          <Spark data={r.spark} up={up} />
                          <span className={`w-[70px] text-right font-mono text-xs ${up ? "text-ok" : "text-danger"}`}>{up ? "+" : ""}{fmt(ch)}%</span>
                        </li>
                      );
                    })}
                  </ul>
                  {rows.length === 0 && <Empty>ไม่พบสกุลเงิน</Empty>}
                </div></div>
              </section>

              <Panel title="เทียบที่เลือก" hint="เลือกจากตารางด้านบน · อ่านว่า “1 แถว = กี่ คอลัมน์”"
                actions={<button className={btnSm} onClick={() => setSel(new Set())}>ล้างที่เลือก</button>}>
                {picked.length < 2 ? <p className="text-xs text-mute">เลือกอย่างน้อย 2 สกุลเพื่อดูตารางเทียบ</p> : (
                  <div className="overflow-x-auto"><table className="w-full min-w-[420px] text-sm" data-testid="matrix">
                    <thead><tr><th />{picked.map((c) => <th key={c.id} className="label text-right px-2 py-1.5 truncate">{shortName(c)}</th>)}</tr></thead>
                    <tbody>{picked.map((r) => (
                      <tr key={r.id} className="border-t border-bone/10">
                        <th scope="row" className="text-left font-semibold px-2 py-2 truncate">1 {shortName(r)}</th>
                        {picked.map((c) => <td key={c.id} className={`text-right font-mono text-[13px] px-2 ${r.id === c.id ? "bg-panel text-mute" : ""}`}>{r.id === c.id ? "—" : fmt(r.pv / c.pv)}</td>)}
                      </tr>
                    ))}</tbody>
                  </table></div>
                )}
              </Panel>
            </>
          )}
        </div>

        <aside className="flex-1 basis-72 max-w-sm min-w-0 flex flex-col gap-3">
          <div className="panel p-3.5 flex flex-col gap-2.5">
            <span className="label">หน่วยแสดงผล</span>
            <div className="flex">{UNIT_IDS.map((u) => (
              <button key={u} className={`${btn} flex-1 ${cfg?.unit === u ? "!bg-bone !text-ink" : ""}`} aria-pressed={cfg?.unit === u} onClick={() => void saveCfg({ unit: u }).then(() => onChanged?.())}>{SHORT[u]}</button>
            ))}</div>
            <label className="label mt-1" htmlFor="rl">League ของ poe.ninja</label>
            <input id="rl" className={ctl} value={league} onChange={(e) => setLeague(e.target.value)} onBlur={() => { if (cfg && league.trim() !== (cfg.league || view?.league)) void saveCfg({ league: league.trim() }); }} />
            <span className="text-xs text-mute leading-relaxed">ตั้งต้นจาก default league ใน Master พิมพ์ชื่อตามที่ poe.ninja ใช้ได้เอง (รายชื่อ league ของเขาอาจไม่ครบ) แล้วกด “รีเฟรชอัตรา”</span>
          </div>
          <div className="panel p-3.5 flex flex-col gap-2.5">
            <span className="label">ตรวจอัตโนมัติ</span>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={!!cfg?.auto} onChange={(e) => void saveCfg({ auto: e.target.checked })} />ดึงอัตราตอนเปิดแอป เมื่อข้อมูลเก่ากว่า
            </label>
            <div className="flex items-center gap-2 text-xs">
              <input aria-label="จำนวนชั่วโมง" type="number" min={1} max={168} className={`${ctl} !h-8 w-20 font-mono`} value={cfg?.hours ?? 24} disabled={!cfg?.auto}
                onChange={(e) => void saveCfg({ hours: Number(e.target.value) || 1 })} />
              <span className="text-soft">ชั่วโมง (1–168)</span>
            </div>
            <span className="text-xs text-mute leading-relaxed">ดึงไม่ได้หรือรูปแบบข้อมูลเปลี่ยน แอปใช้อัตราเดิมต่อและบอกเวลาที่ดึงสำเร็จล่าสุด จำกัดไม่เกิน 1 ครั้งต่อ 10 นาที</span>
          </div>
          <div className="panel p-3.5 flex flex-col gap-2">
            <b className="font-semibold">ใช้ที่ไหนต่อ</b>
            <ul className="list-disc pl-4 text-xs text-soft leading-relaxed">
              <li>Library: ราคาในแถวแสดงค่าเทียบเป็น {unit?.name ?? "Divine"}</li><li>Price watch: เทียบราคาข้ามสกุลได้</li><li>Runner: การ์ดแท็บล่าสุดแสดงค่าเทียบ</li>
            </ul>
          </div>
          <div className="border border-dashed border-bone/25 p-3 text-xs text-mute leading-relaxed">ข้อมูลจาก poe.ninja เป็นราคากลางของตลาด แอปไม่ส่งข้อมูลส่วนตัวไปกับคำขอ</div>
        </aside>
      </div>
    </div>
  );
}

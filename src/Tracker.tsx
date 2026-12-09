import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import type { LinkView } from "./types";

import { btnSm, ctl, Empty, Pager, Panel, Stats } from "./ui";
const PER = 25;

export function ago(ts: number, now = Date.now()) {
  if (!ts) return "ยังไม่เคย";
  const s = Math.max(0, Math.floor((now - ts) / 1000));
  if (s < 60) return "เมื่อกี้";
  if (s < 3600) return `${Math.floor(s / 60)} นาทีที่แล้ว`;
  if (s < 86400) return `${Math.floor(s / 3600)} ชม.ที่แล้ว`;
  return `${Math.floor(s / 86400)} วันที่แล้ว`;
}
export const dayKey = (t: number) => {
  const d = new Date(t), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export default function Tracker() {
  const [links, setLinks] = useState<LinkView[]>([]);
  const [days, setDays] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState("all");
  const [hours, setHours] = useState(24);
  const [sort, setSort] = useState("old");
  const [page, setPage] = useState(1);
  const refresh = () => api.get().then((l) => { setLinks(l.links); setDays(l.meta.days ?? {}); });
  useEffect(() => void refresh(), []);

  const now = Date.now();
  const sod = new Date().setHours(0, 0, 0, 0);
  const en = links.filter((l) => l.on && l.kind !== "other");
  const lasts = en.filter((l) => l.last).map((l) => l.last);
  const list = useMemo(() => {
    const idx = new Map(links.map((l, i) => [l.id, i]));
    const r = links.filter((l) => {
      if (!l.on || l.kind === "other") return false;
      if (filter === "never") return !l.last;
      if (filter === "stale") return !l.last || l.last < Date.now() - hours * 3_600_000;
      if (filter === "price") return !!l.price;
      return true;
    });
    const o = (a: LinkView, b: LinkView) => (idx.get(a.id) ?? 0) - (idx.get(b.id) ?? 0);
    const cmp: Record<string, (a: LinkView, b: LinkView) => number> = {
      old: (a, b) => a.last - b.last || o(a, b), new: (a, b) => b.last - a.last, opens: (a, b) => b.opens - a.opens, order: o,
    };
    return [...r].sort(cmp[sort]);
  }, [links, filter, hours, sort]);

  const pages = Math.max(1, Math.ceil(list.length / PER));
  const cur = Math.min(page, pages);
  const chart = Array.from({ length: 14 }, (_, i) => {
    const k = dayKey(now - (13 - i) * 86_400_000);
    return [k, days[k] ?? 0] as const;
  });
  const mx = Math.max(1, ...chart.map((c) => c[1]));

  async function savePrice(l: LinkView, price: string) {
    if (price === l.price) return;
    const { kind: _k, league: _l, ...link } = { ...l, price };
    await api.update(link);
    refresh();
  }

  return (
    <section className="flex flex-col gap-5">
      <Stats items={[["เช็กวันนี้", en.filter((l) => l.last >= sod).length], ["ยังไม่เคยเช็ก", en.filter((l) => !l.last).length],
        ["เก่าสุด", lasts.length ? ago(Math.min(...lasts), now) : "-"], ["มีราคาบันทึก", links.filter((l) => l.price).length]]} />

      <Panel title="เปิด/เช็กต่อวัน" hint="14 วันล่าสุด">
        <div className="flex items-end gap-1.5 h-40" role="img" aria-label="กราฟการเช็กต่อวัน">
          {chart.map(([k, v]) => (
            <div key={k} className="flex-1 flex flex-col items-center justify-end gap-1 font-mono text-[10px] text-mute">
              <em className="not-italic text-bone">{v || ""}</em>
              <i className={`w-full ${v ? "bg-accent" : "bg-bone/15"}`} style={{ height: Math.max(2, Math.round((v / mx) * 100)) }} />
              <span>{k.slice(8)}</span>
            </div>
          ))}
        </div>
      </Panel>

      <div className="flex flex-wrap gap-2 items-center">
        <select className={ctl} value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }} aria-label="ตัวกรอง">
          <option value="all">ทั้งหมด</option><option value="never">ยังไม่เคยเช็ก</option><option value="stale">เก่ากว่า N ชม.</option><option value="price">มีราคา</option>
        </select>
        {filter === "stale" && <input type="number" className={`${ctl} w-24 font-mono`} value={hours} onChange={(e) => setHours(Number(e.target.value) || 24)} aria-label="ชั่วโมง" />}
        <select className={ctl} value={sort} onChange={(e) => setSort(e.target.value)} aria-label="เรียง">
          <option value="old">เช็กนานสุดก่อน</option><option value="new">เช็กล่าสุดก่อน</option><option value="opens">เปิดบ่อยสุด</option><option value="order">ตาม Library</option>
        </select>
        <span className="font-mono text-xs text-mute ml-auto">{list.length} links</span>
      </div>

      <ul className="panel [&>li]:border-t [&>li]:border-bone/10">
        {list.slice((cur - 1) * PER, cur * PER).map((l) => (
          <li key={l.id} className="px-4 py-3 flex items-center gap-4 hover:bg-raise/60" data-testid="trow">
            <div className="min-w-0 flex-1">
              <b className="block truncate font-semibold">{l.title || l.group || l.url}</b>
              <small className="font-mono text-xs text-mute">{l.group || "-"} · {l.kind}</small>
            </div>
            <div className={`font-mono text-xs w-28 ${l.last ? "text-bone/80" : "text-accent"}`}>{ago(l.last, now)}</div>
            <div className="font-mono text-xs w-10 text-mute">×{l.opens}</div>
            <input className={`${ctl} w-40`} defaultValue={l.price} placeholder="ราคาที่เจอ" aria-label="บันทึกราคา" onBlur={(e) => savePrice(l, e.target.value)} />
            <button className={btnSm} onClick={async () => { await api.mark(l.id); refresh(); }}>เช็กแล้ว</button>
            <a className={btnSm} href={l.url} target="_blank" rel="noopener noreferrer">เปิด ↗</a>
          </li>
        ))}
        {!list.length && <Empty>ไม่มีรายการตามตัวกรอง</Empty>}
      </ul>
      <Pager cur={cur} pages={pages} set={setPage} />
    </section>
  );
}

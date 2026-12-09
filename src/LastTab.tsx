import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import type { PriceDelta, PriceReport, WatchCfg } from "./types";
import { api } from "./api";
import { beepEnd } from "./sound";
import { Panel, Field, ctl } from "./ui";

const num = (n: number) => String(Math.round(n * 100) / 100);

export function describeDelta(d: PriceDelta | null, saved: boolean): { text: string; tone: string } {
  if (!saved || !d) return { text: "ไม่พบราคาในหน้านี้ (ไม่ได้บันทึกทับ)", tone: "text-mute" };
  switch (d.kind) {
    case "no_previous": return { text: "ยังไม่เคยมีราคาบันทึกไว้", tone: "text-mute" };
    case "same": return { text: "เท่าเดิม", tone: "text-soft" };
    case "currency_differs": return { text: "คนละสกุลเงินกับราคาเดิม เทียบไม่ได้", tone: "text-mute" };
    case "up": return { text: `แพงขึ้น +${num(d.diff)} (+${d.pct}%)`, tone: "text-danger" };
    case "down": return { text: `ถูกลง −${num(d.diff)} (−${d.pct}%)`, tone: "text-ok" };
  }
}

const KEY = "poe2bench.dropAlertPct";

/** Sound when the new first price is cheaper than the saved one by at least `pct` percent (0 = off). */
export function shouldAlert(r: PriceReport, pct: number): boolean {
  return pct > 0 && r.saved && r.delta?.kind === "down" && r.delta.pct >= pct;
}

const DEFAULT_CFG: WatchCfg = { drop_pct: 20, days: 3, auto_close: true };

/** Sound on a fresh reading when a listing is far below the multi-day baseline and not alerted before. */
export const watchAlerts = (r: PriceReport) => r.watch?.alerts.length ?? 0;

/** Runner card: the tab that was just opened or switched to, its first listing prices, and the change vs the saved price. */
export default function LastTab() {
  const [r, setR] = useState<PriceReport | null>(null);
  const [pct, setPct] = useState(() => Number(localStorage.getItem(KEY)) || 0);
  const pctRef = useRef(pct);
  pctRef.current = pct;
  useEffect(() => { localStorage.setItem(KEY, String(pct)); }, [pct]);

  const [cfg, setCfg] = useState<WatchCfg>(DEFAULT_CFG);
  useEffect(() => { Promise.resolve().then(() => api.watchCfgGet()).then(setCfg).catch(() => {}); }, []);
  const change = (patch: Partial<WatchCfg>) => {
    const next = { ...cfg, ...patch };
    setCfg(next);
    void Promise.resolve().then(() => api.watchCfgSet(next)).catch(() => {});
  };

  useEffect(() => {
    // "price": a tab just finished loading (may sound the alert); "active": the user switched tabs (never does).
    const subs = [
      listen<PriceReport>("price", (e) => {
        setR(e.payload);
        if (shouldAlert(e.payload, pctRef.current) || watchAlerts(e.payload) > 0) {
          api.settingsGet().then((s) => beepEnd(((s as { volume?: number } | null)?.volume ?? 30) / 100)).catch(() => beepEnd(0.3));
        }
      }),
      listen<PriceReport>("active", (e) => setR(e.payload)),
    ];
    return () => { subs.forEach((s) => void s.then((u) => u())); };
  }, []);

  const d = r ? describeDelta(r.delta, r.saved) : null;
  return (
    <Panel title="แท็บล่าสุด" hint="อ่านราคา 3 รายการแรกจากหน้าที่เปิด และบันทึกทับให้อัตโนมัติ · สลับไปแท็บที่แอปเปิดไว้ การ์ดจะเปลี่ยนตาม (ต้องมี extension)">
      <Field label="เสียงเตือนเมื่อถูกกว่าราคาที่บันทึกไว้อย่างน้อย (%) · 0 = ปิด" className="w-72">
        <input className={ctl} type="number" min={0} max={100} step={1} value={pct}
          onChange={(e) => setPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
      </Field>
      <div className="flex gap-4 flex-wrap items-end">
        <Field label="เตือนเมื่อถูกกว่าค่าเฉลี่ยอย่างน้อย (%) · 0 = ปิด" className="w-72">
          <input className={ctl} type="number" min={0} max={100} step={1} value={cfg.drop_pct}
            onChange={(e) => change({ drop_pct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />
        </Field>
        <Field label="ค่าเฉลี่ยย้อนหลัง (วัน)" className="w-44">
          <input className={ctl} type="number" min={0} max={30} step={1} value={cfg.days}
            onChange={(e) => change({ days: Math.max(0, Math.min(30, Number(e.target.value) || 0)) })} />
        </Field>
        <label className="flex items-center gap-2 h-11">
          <input type="checkbox" checked={cfg.auto_close} onChange={(e) => change({ auto_close: e.target.checked })} />
          <span>ปิดแท็บอัตโนมัติถ้าไม่มีของใหม่</span>
        </label>
      </div>
      {!r || !d ? (
        <p className="text-mute">ยังไม่มีข้อมูล · ต้องเชื่อมต่อ extension และเริ่มรันก่อน</p>
      ) : (
        <div className="flex flex-col gap-3" data-testid="last-tab">
          <div>
            <b className="block font-semibold">{r.title || r.group || r.url}</b>
            <span className="font-mono text-xs text-mute">{r.group || "-"} · {new Date(r.at).toLocaleTimeString()}</span>
          </div>
          {r.prices.length > 0 && (
            <ol className="flex gap-px bg-bone/15 border border-bone/15 w-fit">
              {r.prices.map((p, i) => (
                <li key={i} className="bg-panel px-4 py-2">
                  <div className="label">#{i + 1}</div>
                  <div className="font-display text-2xl text-accent leading-tight">{num(p.amount)}</div>
                  <div className="font-mono text-xs text-soft">{p.currency}</div>
                </li>
              ))}
            </ol>
          )}
          {r.watch && <WatchInfo w={r.watch} days={cfg.days} />}
          <div className="flex gap-3 items-baseline flex-wrap font-mono text-sm">
            <span className="text-mute">ราคาเดิม</span>
            <span>{r.previous || "—"}</span>
            <span className="text-mute">→</span>
            <span className={d.tone} role="status">{d.text}</span>
          </div>
        </div>
      )}
    </Panel>
  );
}

function WatchInfo({ w, days }: { w: NonNullable<PriceReport["watch"]>; days: number }) {
  const cur = w.page_avg?.currency ?? "";
  return (
    <div className="flex flex-col gap-1 font-mono text-sm" data-testid="watch-info">
      <div className="flex gap-3 flex-wrap">
        <span className="text-mute">เฉลี่ย 4 ชิ้นแรก</span>
        <b>{w.page_avg ? `${num(w.page_avg.amount)} ${cur}` : "—"}</b>
        <span className="text-mute">· ค่าเฉลี่ย {days} วัน</span>
        <b>{w.baseline ? `${num(w.baseline.amount)} ${cur} (${w.samples} รอบ)` : "ยังไม่มีข้อมูลย้อนหลัง"}</b>
      </div>
      {w.alerts.length > 0 && (
        <p role="alert" className="text-ok">
          🔔 ราคาต่ำกว่าค่าเฉลี่ย: {w.alerts.map((a) => `${num(a.amount)} ${a.currency}`).join(", ")}
        </p>
      )}
      <p className={w.close || !w.first_round && w.new_items === 0 ? "text-mute" : "text-soft"}>
        {w.first_round ? "รอบแรกของลิงก์นี้ จึงยังไม่เทียบของใหม่" : w.new_items > 0 ? `มีของใหม่ ${w.new_items} ชิ้นใน 5 ชิ้นถูกสุด` : "ไม่มีของใหม่"}
        {w.close && " · ปิดแท็บนี้อัตโนมัติแล้ว"}
      </p>
    </div>
  );
}

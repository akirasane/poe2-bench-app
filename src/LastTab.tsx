import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import type { PriceDelta, PriceReport } from "./types";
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

/** Runner card: the tab that was just opened or switched to, its first listing prices, and the change vs the saved price. */
export default function LastTab() {
  const [r, setR] = useState<PriceReport | null>(null);
  const [pct, setPct] = useState(() => Number(localStorage.getItem(KEY)) || 0);
  const pctRef = useRef(pct);
  pctRef.current = pct;
  useEffect(() => { localStorage.setItem(KEY, String(pct)); }, [pct]);

  useEffect(() => {
    // "price": a tab just finished loading (may sound the alert); "active": the user switched tabs (never does).
    const subs = [
      listen<PriceReport>("price", (e) => {
        setR(e.payload);
        if (shouldAlert(e.payload, pctRef.current)) {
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
      <Field label="เสียงเตือนเมื่อถูกกว่าราคาเดิมอย่างน้อย (%) · 0 = ปิด" className="w-72">
        <input className={ctl} type="number" min={0} max={100} step={1} value={pct}
          onChange={(e) => setPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
      </Field>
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

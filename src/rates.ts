import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import type { Rate, RatesView } from "./types";

export const UNIT_IDS = ["divine", "exalted", "chaos"] as const;

/** Number for money: thousands separators when large, 3 significant digits when small. */
export function fmt(n: number): string {
  const a = Math.abs(n);
  if (a >= 1000) return Math.round(n).toLocaleString("en-US");
  if (a >= 100) return n.toFixed(1).replace(/\.0$/, "");
  if (a >= 1) return n.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
  if (a === 0) return "0";
  return String(Number(n.toPrecision(3)));
}

export const SHORT: Record<string, string> = { divine: "Divine", exalted: "Exalted", chaos: "Chaos" };

export function ago(ms: number, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - ms) / 60000));
  if (m < 1) return "เมื่อสักครู่";
  if (m < 60) return `${m} นาทีก่อน`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} ชั่วโมงก่อน`;
  return `${Math.round(h / 24)} วันก่อน`;
}

/** The base unit chosen in settings (falls back to Divine). */
export function unitOf(v: RatesView | null): { id: string; name: string; pv: number } | null {
  const items = v?.rates.items ?? [];
  const r = items.find((x) => x.id === v?.cfg.unit) ?? items.find((x) => x.id === "divine");
  return r ? { id: r.id, name: SHORT[r.id] ?? r.name, pv: r.pv } : null;
}

export function isStale(v: RatesView | null, now = Date.now()): boolean {
  return !!v && v.rates.fetched_at > 0 && v.cfg.warn_stale && now - v.rates.fetched_at > v.cfg.stale_hours * 3_600_000;
}

/** Is the first saved price ("8 Exalted Orb · …") already in this unit? Then no conversion line is needed. */
export function inUnit(price: string, unitName: string): boolean {
  const first = price.split(/[·|;]/)[0].trim().replace(/^[\d.,]+\s*[×xX]?\s*/, "").toLowerCase();
  return first.startsWith(unitName.toLowerCase());
}

export const hasRates = (v: RatesView | null): boolean => !!v && v.rates.items.length > 0;

/** Latest rates view from the backend; tolerates a missing backend (tests, browser preview). */
export function useRates(refreshKey = 0) {
  const [view, setView] = useState<RatesView | null>(null);
  const reload = useCallback(() => {
    void Promise.resolve().then(() => api.ratesGet()).then(setView).catch(() => {});
  }, []);
  useEffect(reload, [reload, refreshKey]);
  return { view, setView, reload };
}

export type { Rate };

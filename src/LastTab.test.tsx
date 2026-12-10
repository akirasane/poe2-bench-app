import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { PriceReport } from "./types";

const handlers: Record<string, (p: PriceReport) => void> = {};
const emit = (p: PriceReport, name = "price") => handlers[name](p);
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (n: string, cb: (e: { payload: PriceReport }) => void) => { handlers[n] = (p) => cb({ payload: p }); return () => {}; }),
}));
vi.mock("./sound", () => ({ beepEnd: vi.fn() }));
vi.mock("./api", () => ({ api: {
  settingsGet: vi.fn(async () => ({ volume: 50 })),
  watchCfgGet: vi.fn(async () => ({ drop_pct: 20, days: 3, auto_close: true })),
  watchCfgSet: vi.fn(async () => {}),
} }));
import { beepEnd } from "./sound";
import LastTab, { describeDelta, shouldAlert } from "./LastTab";

const base: PriceReport = {
  id: "l1", title: "Rare boots", group: "Boots", url: "u", at: Date.now(), saved: true, previous: "8 Exalted Orb", watch: null,
  prices: [{ amount: 6, currency: "Exalted Orb" }, { amount: 7, currency: "Exalted Orb" }, { amount: 9, currency: "Exalted Orb" }],
  delta: { kind: "down", diff: 2, pct: 25 },
};

describe("LastTab", () => {
  it("is empty until a report arrives, then shows 3 prices and the comparison", async () => {
    render(<LastTab />);
    expect(screen.getByText(/ยังไม่มีข้อมูล/)).toBeInTheDocument();
    await act(async () => emit(base));
    expect(screen.getByText("Rare boots")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText("8 Exalted Orb")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("ถูกลง −2 (−25%)");
  });

  it("describes every delta kind", () => {
    expect(describeDelta({ kind: "up", diff: 1.5, pct: 10 }, true).text).toBe("แพงขึ้น +1.5 (+10%)");
    expect(describeDelta({ kind: "same" }, true).text).toBe("เท่าเดิม");
    expect(describeDelta({ kind: "currency_differs" }, true).text).toMatch(/คนละสกุล/);
    expect(describeDelta({ kind: "no_previous" }, true).text).toMatch(/ยังไม่เคย/);
    expect(describeDelta(null, false).text).toMatch(/ไม่พบราคา/);
  });

  it("follows the active tab: an \"active\" event replaces the card", async () => {
    render(<LastTab />);
    await act(async () => emit(base));
    await act(async () => emit({ ...base, title: "Other tab", id: "l2" }, "active"));
    expect(screen.getByText("Other tab")).toBeInTheDocument();
    expect(screen.queryByText("Rare boots")).toBeNull();
  });

  it("shouldAlert needs a saved drop of at least the threshold", () => {
    expect(shouldAlert(base, 25)).toBe(true);
    expect(shouldAlert(base, 26)).toBe(false);
    expect(shouldAlert(base, 0)).toBe(false);
    expect(shouldAlert({ ...base, delta: { kind: "up", diff: 1, pct: 50 } }, 10)).toBe(false);
    expect(shouldAlert({ ...base, saved: false }, 10)).toBe(false);
  });

  it("beeps on a new price drop past the setting, not on tab switch", async () => {
    localStorage.clear();
    render(<LastTab />);
    const box = screen.getByLabelText(/ราคาที่บันทึกไว้/);
    await userEvent.clear(box);
    await userEvent.type(box, "20");
    await act(async () => emit(base, "active"));
    expect(beepEnd).not.toHaveBeenCalled();
    await act(async () => emit(base));
    await vi.waitFor(() => expect(beepEnd).toHaveBeenCalledWith(0.5));
  });

  it("shows watch info, beeps once for a watch alert and saves settings", async () => {
    localStorage.clear();
    vi.mocked(beepEnd).mockClear();
    render(<LastTab />);
    const w = { page_avg: { amount: 5, currency: "Exalted Orb" }, baseline: { amount: 8, currency: "Exalted Orb" }, samples: 3,
      alerts: [{ id: "z", amount: 5, currency: "Exalted Orb" }], new_items: 2, first_round: false, close: false };
    await act(async () => emit({ ...base, watch: w }));
    expect(screen.getByTestId("watch-info")).toHaveTextContent("5 Exalted Orb");
    expect(screen.getByTestId("watch-info")).toHaveTextContent("3 รอบ");
    expect(screen.getByRole("alert")).toHaveTextContent("ต่ำกว่าค่าเฉลี่ย");
    expect(screen.getByTestId("watch-info")).toHaveTextContent("มีของใหม่ 2 ชิ้น");
    await vi.waitFor(() => expect(beepEnd).toHaveBeenCalled());
    await act(async () => emit({ ...base, watch: { ...w, alerts: [], new_items: 0, close: true } }));
    expect(screen.getByTestId("watch-info")).toHaveTextContent("ปิดแท็บนี้อัตโนมัติแล้ว");
    await userEvent.click(screen.getByLabelText("ปิดแท็บอัตโนมัติถ้าไม่มีของใหม่"));
    const { api } = await import("./api");
    expect(api.watchCfgSet).toHaveBeenLastCalledWith({ drop_pct: 20, days: 3, auto_close: false });
  });
});

import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PriceReport } from "./types";

const handlers: Record<string, (p: PriceReport) => void> = {};
const emit = (p: PriceReport, name = "price") => handlers[name](p);
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (n: string, cb: (e: { payload: PriceReport }) => void) => { handlers[n] = (p) => cb({ payload: p }); return () => {}; }),
}));
import LastTab, { describeDelta } from "./LastTab";

const base: PriceReport = {
  id: "l1", title: "Rare boots", group: "Boots", url: "u", at: Date.now(), saved: true, previous: "8 Exalted Orb",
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
});

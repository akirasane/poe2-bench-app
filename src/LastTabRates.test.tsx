import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PriceReport, RatesCfg, RatesView } from "./types";

const handlers: Record<string, (p: PriceReport) => void> = {};
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (n: string, cb: (e: { payload: PriceReport }) => void) => { handlers[n] = (p) => cb({ payload: p }); return () => {}; }),
}));
vi.mock("./sound", () => ({ beepEnd: vi.fn() }));
const cfg0: RatesCfg = { auto: true, hours: 24, league: "", unit: "divine", warn_stale: true, stale_hours: 24 };
let view: RatesView;
vi.mock("./api", () => ({ api: {
  settingsGet: vi.fn(async () => ({ volume: 50 })),
  watchCfgGet: vi.fn(async () => ({ drop_pct: 20, days: 3, auto_close: true })),
  watchCfgSet: vi.fn(async () => {}),
  ratesGet: vi.fn(async () => view),
  ratesCfgSet: vi.fn(async (c: RatesCfg) => { view = { ...view, cfg: c }; return view; }),
} }));
import { api } from "./api";
import LastTab from "./LastTab";

const item = (id: string, name: string, pv: number) => ({ id, name, category: "Currency", pv, volume: 100, spark: [] });
const mkView = (age = 2 * 3_600_000, items = [item("divine", "Divine Orb", 1), item("exalted", "Exalted Orb", 0.0025), item("chaos", "Chaos Orb", 0.1)]): RatesView =>
  ({ cfg: cfg0, league: "Forbidden Rites", due: false, rates: { league: "Forbidden Rites", fetched_at: Date.now() - age, items } });
const report = (over: Partial<PriceReport> = {}): PriceReport => ({
  id: "l1", title: "Wand", group: "CoC", url: "u", at: Date.now(), saved: true, previous: "8 Exalted Orb", watch: null,
  prices: [{ amount: 0.016, currency: "Divine Orb" }, { amount: 6, currency: "Exalted Orb" }, { amount: 7, currency: "Exalted Orb" }],
  delta: { kind: "down", diff: 1.6, pct: 20 }, divine: [0.016, 0.015, 0.0175], low: [false, false, false], converted: true, split: null, ...over,
});
const emit = (p: PriceReport) => act(async () => handlers["price"](p));

beforeEach(() => { vi.clearAllMocks(); view = mkView(); });

describe("LastTab with currency rates", () => {
  it("shows converted values, the cross-currency note and where the rate comes from", async () => {
    render(<LastTab />);
    await emit(report());
    expect(screen.getByRole("status")).toHaveTextContent("ถูกลง −1.6 (−20%) (แปลงตามอัตราสกุลเงิน)");
    const conv = await screen.findAllByTestId("conv"); // the Divine card needs none
    expect(conv).toHaveLength(2);
    expect(conv[0]).toHaveTextContent("≈ 0.015 Divine");
    expect(screen.getByText(/อัตราจาก poe.ninja · Forbidden Rites/)).toBeInTheDocument();
    expect(screen.queryByTestId("stale-rates")).toBeNull();
  });

  it("changing the unit saves it and re-expresses the values", async () => {
    const u = userEvent.setup();
    render(<LastTab />);
    await emit(report());
    await screen.findAllByTestId("conv");
    await u.click(screen.getByRole("button", { name: "Exalted" }));
    expect(api.ratesCfgSet).toHaveBeenCalledWith(expect.objectContaining({ unit: "exalted" }));
    await waitFor(() => expect(screen.getAllByTestId("conv")[0]).toHaveTextContent("≈ 6.4 Exalted"));
  });

  it("warns when rates are old and when there are none", async () => {
    view = mkView(3 * 86_400_000);
    const { unmount } = render(<LastTab />);
    await emit(report());
    expect(await screen.findByTestId("stale-rates")).toHaveTextContent("3 วันก่อน");
    unmount();
    view = mkView(0, []);
    render(<LastTab />);
    await emit(report({ converted: false, divine: [null, null, null], delta: { kind: "currency_differs" } }));
    expect(await screen.findByTestId("no-rates")).toBeInTheDocument();
    expect(screen.queryAllByTestId("conv")).toHaveLength(0);
  });

  it("splits a price move into own price and currency rate, and marks low-volume rates", async () => {
    render(<LastTab />);
    await emit(report({
      prices: [{ amount: 7.2, currency: "Exalted Orb" }], divine: [0.018], low: [true], converted: false,
      delta: { kind: "down", diff: 0.8, pct: 10 }, split: { own_pct: -10, rate_pct: 10, net_pct: -1 },
    }));
    const s = await screen.findByTestId("split");
    expect(s).toHaveTextContent("−10%");
    expect(s).toHaveTextContent("+10%");
    expect(s).toHaveTextContent("สุทธิเป็น Divine −1%");
    expect(screen.getByText("อัตราอาจไม่แม่น")).toBeInTheDocument();
  });
});

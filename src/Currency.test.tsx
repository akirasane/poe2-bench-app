import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RatesCfg, RatesView } from "./types";

const cfg0: RatesCfg = { auto: true, hours: 24, league: "", unit: "divine", warn_stale: true, stale_hours: 24 };
const rate = (id: string, name: string, pv: number, volume: number, category = "Currency") => ({ id, name, category, pv, volume, spark: [1, 2, -3] });
const mkView = (over: Partial<RatesView["rates"]> = {}, cfg = cfg0): RatesView => ({
  cfg, league: "Forbidden Rites", due: false,
  rates: { league: "Forbidden Rites", fetched_at: Date.now() - 2 * 3_600_000, items: [
    rate("divine", "Divine Orb", 1, 5408), rate("exalted", "Exalted Orb", 0.0025, 193), rate("chaos", "Chaos Orb", 0.1, 5408),
    rate("aug", "Orb of Augmentation", 0.0003, 0.167), rate("arch", "Architect's Orb", 12, 1169, "Vaal"),
  ], ...over },
});

let view: RatesView;
vi.mock("./api", () => ({
  api: {
    ratesGet: vi.fn(async () => view),
    ratesCfgSet: vi.fn(async (c: RatesCfg) => { view = { ...view, cfg: c }; return view; }),
    ratesRefresh: vi.fn(async () => view),
  },
}));
import { api } from "./api";
import Currency from "./Currency";

beforeEach(() => { vi.clearAllMocks(); view = mkView(); });

describe("Currency page", () => {
  it("converts through Divine and shows the rate used", async () => {
    const u = userEvent.setup();
    render(<Currency />);
    await screen.findByTestId("conv");
    await u.selectOptions(screen.getByLabelText("สกุลต้นทาง"), "exalted");
    const c = within(screen.getByTestId("conv"));
    await u.clear(screen.getByLabelText("จำนวน"));
    await u.type(screen.getByLabelText("จำนวน"), "8");
    expect(c.getByText("0.02")).toBeInTheDocument(); // 8 Ex = 0.02 Divine
    expect(c.getByText("0.2")).toBeInTheDocument(); // = 0.2 Chaos
    expect(c.getByText("1 Exalted = 0.0025 Divine")).toBeInTheDocument();
  });

  it("flags low volume, filters by category and sorts", async () => {
    const u = userEvent.setup();
    render(<Currency />);
    await screen.findAllByTestId("rate-row");
    const aug = screen.getAllByTestId("rate-row").find((r) => r.textContent?.includes("Orb of Augmentation"))!;
    expect(within(aug).getByText("ปริมาณต่ำ")).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Vaal" }));
    expect(screen.getAllByTestId("rate-row")).toHaveLength(1);
    await u.click(screen.getByRole("button", { name: "ทั้งหมด" }));
    await u.type(screen.getByLabelText("ค้นหาสกุลเงิน"), "chaos");
    expect(screen.getAllByTestId("rate-row")).toHaveLength(1);
  });

  it("compare matrix needs two picks and reads '1 row = n columns'", async () => {
    const u = userEvent.setup();
    render(<Currency />);
    const m = await screen.findByTestId("matrix");
    expect(within(m).getByText("1 Divine").closest("tr")!).toHaveTextContent("400"); // 1 Divine = 400 Exalted
    await u.click(screen.getByRole("button", { name: "ล้างที่เลือก" }));
    expect(screen.queryByTestId("matrix")).toBeNull();
    expect(screen.getByText(/เลือกอย่างน้อย 2 สกุล/)).toBeInTheDocument();
  });

  it("refresh button fetches and failure keeps the old rates on screen", async () => {
    const u = userEvent.setup();
    render(<Currency />);
    await screen.findAllByTestId("rate-row");
    await u.click(screen.getByRole("button", { name: "รีเฟรชอัตรา" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("อัปเดตอัตราแล้ว"));
    vi.mocked(api.ratesRefresh).mockRejectedValueOnce("403");
    await u.click(screen.getByRole("button", { name: "รีเฟรชอัตรา" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("ใช้ของเดิมต่อ"));
    expect(screen.getAllByTestId("rate-row").length).toBeGreaterThan(0);
  });

  it("saves the unit and shows an empty state before the first fetch", async () => {
    const u = userEvent.setup();
    view = mkView({ items: [], fetched_at: 0 });
    render(<Currency />);
    await screen.findByText(/ยังไม่มีอัตราสกุลเงิน/);
    await u.click(screen.getByRole("button", { name: "Exalted" }));
    expect(api.ratesCfgSet).toHaveBeenCalledWith(expect.objectContaining({ unit: "exalted" }));
  });
});

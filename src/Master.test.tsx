import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Master from "./Master";
import type { LinkView, Master as M } from "./types";

const mk = (id: string, league: string, p: Partial<LinkView> = {}): LinkView => ({
  id, url: `https://www.pathofexile.com/trade2/search/${league}?q=${id}`, title: id, group: "", cat: "armour.helmet", tags: ["crit"],
  prio: 2, on: true, notes: "", price: "", last: 0, opens: 0, added: 0, kind: "q", league, ...p,
});
const links = [mk("a", "Forbidden Rites"), mk("b", "Forbidden Rites"), mk("c", "Standard"), mk("n", "", { kind: "other" })];
let master: M;
vi.mock("./api", () => ({
  api: {
    get: vi.fn(async () => ({ links, meta: { dup: 0 } })),
    masterGet: vi.fn(async () => master),
    masterSave: vi.fn(async (m: M) => { master = m; return m; }),
    statsLoad: vi.fn(async () => []),
    changeLeague: vi.fn(async () => ({ changed: 2, added: 2, kept: 0 })),
  },
}));
import { api } from "./api";

beforeEach(() => {
  vi.clearAllMocks();
  master = {
    leagues: [{ name: "Forbidden Rites", kind: "season", archived: false }, { name: "Standard", kind: "permanent", archived: false }, { name: "Old", kind: "season", archived: true }],
    default_league: "Forbidden Rites",
    categories: [{ id: "armour.helmet", label: "Helmet", archived: false }],
    tags: [{ name: "crit", color: "#ff5b1f", archived: false }, { name: "spare", color: "", archived: false }], aliases: [], stats: { auto: true, days: 7 }, rates: { auto: true, hours: 24, league: "", unit: "divine", warn_stale: true, stale_hours: 24 },
  };
});
const row = (t: string) => screen.getAllByTestId("mrow").find((r) => within(r).queryByText(t, { selector: "b" }))!;

describe("Master", () => {
  it("shows leagues with usage, default flag; used ones cannot be deleted", async () => {
    render(<Master />);
    await screen.findAllByTestId("mrow");
    expect(within(row("Forbidden Rites")).getByText("2 ลิงก์")).toBeInTheDocument();
    expect(within(row("Forbidden Rites")).getByText("DEFAULT")).toBeInTheDocument();
    expect(within(row("Forbidden Rites")).getByText("ลบ")).toBeDisabled();
    expect(within(row("Old")).getByText("ลบ")).toBeEnabled();
    expect(within(row("Old")).getByText("เก็บถาวร", { selector: "span" })).toBeInTheDocument();
  });

  it("adds a league, blocks case-insensitive duplicates", async () => {
    const u = userEvent.setup();
    render(<Master />);
    await screen.findAllByTestId("mrow");
    await u.type(screen.getByLabelText("League ใหม่"), "standard");
    await u.click(screen.getByText("เพิ่ม"));
    expect(api.masterSave).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent('มี "standard" อยู่แล้ว');
    await u.clear(screen.getByLabelText("League ใหม่"));
    await u.type(screen.getByLabelText("League ใหม่"), "Dawn 2");
    await u.click(screen.getByText("เพิ่ม"));
    await waitFor(() => expect(api.masterSave).toHaveBeenCalled());
    expect(vi.mocked(api.masterSave).mock.calls[0][0].leagues.map((l) => l.name)).toContain("Dawn 2");
  });

  it("archives and sets default", async () => {
    const u = userEvent.setup();
    render(<Master />);
    await screen.findAllByTestId("mrow");
    await u.click(within(row("Standard")).getByText("ตั้ง default"));
    await waitFor(() => expect(vi.mocked(api.masterSave).mock.calls[0][0].default_league).toBe("Standard"));
    await u.click(within(row("Old")).getByText("คืนค่า"));
    await waitFor(() => expect(vi.mocked(api.masterSave).mock.calls[1][0].leagues[2].archived).toBe(false));
  });

  it("delete of an unused entry needs two clicks", async () => {
    const u = userEvent.setup();
    render(<Master />);
    await screen.findAllByTestId("mrow");
    await u.click(within(row("Old")).getByText("ลบ"));
    expect(api.masterSave).not.toHaveBeenCalled();
    await u.click(within(row("Old")).getByText("กดอีกครั้งเพื่อลบ"));
    await waitFor(() => expect(vi.mocked(api.masterSave).mock.calls[0][0].leagues.map((l) => l.name)).not.toContain("Old"));
  });

  it("new season: moves trade links of one league, keeping a copy, skipping non-trade", async () => {
    const u = userEvent.setup();
    render(<Master />);
    await screen.findAllByTestId("mrow");
    await u.selectOptions(screen.getByLabelText("จาก"), "Forbidden Rites");
    await u.selectOptions(screen.getByLabelText("ไป"), "Standard");
    await u.click(screen.getByRole("button", { name: /ย้าย 2 ลิงก์ ไป Standard/ }));
    await waitFor(() => expect(api.changeLeague).toHaveBeenCalledWith(["a", "b"], ["Standard", "Forbidden Rites"], true));
  });

  it("tag and category tabs list usage", async () => {
    const u = userEvent.setup();
    render(<Master />);
    await screen.findAllByTestId("mrow");
    await u.click(screen.getByRole("tab", { name: /Tag/ }));
    expect(within(row("crit")).getByText("4 ลิงก์")).toBeInTheDocument();
    expect(within(row("spare")).getByText("0 ลิงก์")).toBeInTheDocument();
    await u.click(screen.getByRole("tab", { name: /Category/ }));
    expect(within(row("armour.helmet")).getByText("Helmet")).toBeInTheDocument();
  });
});

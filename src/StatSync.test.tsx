import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderLibrary } from "./testLibrary";
import Master from "./Master";
import type { LinkView, Master as M, StatsStatus } from "./types";

const st = (id: string) => ({ id, role: "req" as const, weight: null, min: null, max: null, group_min: null });
const mk = (id: string, ids: string[]): LinkView => ({
  id, url: `https://www.pathofexile.com/trade2/search/Standard?q=${id}`, title: `T-${id}`, group: "G", cat: "", tags: [],
  prio: 2, on: true, notes: "", price: "", last: 0, opens: 0, added: 0, kind: "q", league: "Standard",
  bd: { stats: ids.map(st), category: "", base_type: "", eq: [] },
});
const links = [mk("ok", ["s1"]), mk("gone", ["s1", "removed_id"]), mk("worded", ["s2"])];

let status: StatsStatus;
let master: M;
vi.mock("./api", () => ({
  api: {
    get: vi.fn(async () => ({ links, meta: { dup: 0 } })),
    masterGet: vi.fn(async () => master),
    masterSave: vi.fn(async (m: M) => { master = m; return m; }),
    statsLoad: vi.fn(async () => [{ id: "s1", text: "+# to maximum Mana", type: "explicit", group: "" }, { id: "s2", text: "#% increased Cast Speed", type: "explicit", group: "" }]),
    statsStatus: vi.fn(async () => status),
    statsRefresh: vi.fn(async () => status),
    statsAck: vi.fn(async () => {}),
  },
}));
import { api } from "./api";

const day = 86_400_000;
beforeEach(() => {
  vi.clearAllMocks();
  master = { leagues: [], default_league: "", categories: [], tags: [], aliases: [{ id: "gone_alias", short: "x" }], stats: { auto: true, days: 7 }, rates: { auto: true, hours: 24, league: "", unit: "divine", warn_stale: true, stale_hours: 24 } };
  status = {
    fetched_at: Date.now() - 3 * day, count: 2, auto: true, days: 7, due: false,
    diff: { at: Date.now(), added: 4, removed: ["removed_id"], changed: [{ id: "s2", old: "#% increased Cast Speed", new: "#% faster Cast Speed" }] },
  };
});

describe("Library flags links whose stats changed", () => {
  it("badges missing and reworded stats, filters to them, and acknowledges", async () => {
    const u = userEvent.setup();
    await renderLibrary();
    await screen.findAllByTestId("row");
    await waitFor(() => expect(screen.getAllByText("stat เปลี่ยน", { selector: "span" })).toHaveLength(2));
    const badge = (t: string) => within(screen.getByText(t).closest<HTMLElement>("[data-testid=row]")!).queryByText("stat เปลี่ยน", { selector: "span" });
    expect(badge("T-ok")).toBeNull();
    expect(badge("T-gone")).toHaveAttribute("title", "1 stat หายจาก stat list");
    expect(badge("T-worded")).toHaveAttribute("title", "1 stat เปลี่ยนข้อความ");
    await u.click(screen.getByText("ดูเฉพาะที่กระทบ"));
    expect(screen.queryAllByTestId("row")).toHaveLength(2);
    expect(screen.queryByText("T-ok")).toBeNull();
    await u.click(screen.getByText("ล้างตัวกรอง"));
    await u.click(screen.getByText(/รับทราบ/));
    expect(api.statsAck).toHaveBeenCalled();
  });

  it("flags nothing while the stat list is not loaded", async () => {
    vi.mocked(api.statsLoad).mockResolvedValueOnce([]);
    status = { ...status, diff: null };
    await renderLibrary();
    await screen.findAllByTestId("row");
    expect(screen.queryByText("stat เปลี่ยน", { selector: "span" })).toBeNull();
  });
});

describe("Master stat list panel", () => {
  async function open() {
    const u = userEvent.setup();
    render(<Master />);
    await screen.findAllByTestId("mrow").catch(() => {});
    await u.click(screen.getByRole("tab", { name: /Stat alias/ }));
    return { u, panel: await screen.findByLabelText("stat list") };
  }
  it("shows fetch time and unacknowledged changes", async () => {
    const { panel } = await open();
    expect(await within(panel).findByText(/3 วันก่อน/)).toBeInTheDocument();
    expect(within(panel).getByText(/เพิ่ม 4 · หาย 1 · เปลี่ยนข้อความ 1/)).toBeInTheDocument();
    expect(within(panel).getByText(/faster Cast Speed/)).toBeInTheDocument();
  });
  it("manual refresh calls the backend and reports the result", async () => {
    const { u, panel } = await open();
    await u.click(within(panel).getByText("รีเฟรช stat list ตอนนี้"));
    await waitFor(() => expect(api.statsRefresh).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("status")).toHaveTextContent("อัปเดต stat list แล้ว · เพิ่ม 4 · หาย 1 · เปลี่ยนข้อความ 1");
  });
  it("a failed refresh keeps the old cache and says so", async () => {
    vi.mocked(api.statsRefresh).mockRejectedValueOnce("ดึง stats ไม่ได้: timeout");
    const { u, panel } = await open();
    await u.click(within(panel).getByText("รีเฟรช stat list ตอนนี้"));
    expect(await screen.findByRole("status")).toHaveTextContent("ใช้ของเดิมต่อ");
  });
  it("saves the auto-check settings and marks aliases whose stat is gone", async () => {
    const { u, panel } = await open();
    await u.click(within(panel).getByLabelText(/ตรวจอัตโนมัติตอนเปิดแอป/));
    await waitFor(() => expect(vi.mocked(api.masterSave).mock.calls[0][0].stats.auto).toBe(false));
    expect(within(panel).getByLabelText("จำนวนวัน")).toBeDisabled();
    expect(screen.getByText("ไม่พบใน stat list")).toBeInTheDocument();
  });
  it("acknowledge clears the notice source", async () => {
    const { u, panel } = await open();
    await u.click(within(panel).getByText("รับทราบ"));
    expect(api.statsAck).toHaveBeenCalled();
  });
});

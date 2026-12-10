import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Library from "./Library";
import { renderLibrary } from "./testLibrary";
import type { LinkView, StatRef } from "./types";

const st = (id: string, role: StatRef["role"], p: Partial<StatRef> = {}): StatRef => ({ id, role, weight: null, min: null, max: null, group_min: null, ...p });
const mk = (id: string, group: string, stats: StatRef[], p: Partial<LinkView> = {}): LinkView => ({
  id, url: `https://www.pathofexile.com/trade2/search/Standard?q=${id}`, title: `T-${id}`, group, cat: "armour.helmet", tags: [],
  prio: 2, on: true, notes: "", price: "", last: 0, opens: 0, added: 0, kind: "q", league: "Standard",
  bd: { stats, category: "armour.helmet", base_type: "", eq: [] }, ...p,
});
const links = [
  mk("a", "CoC / Helmet", [st("s1", "req"), st("s2", "wt", { weight: 2, group_min: 150 }), st("s3", "off")]),
  mk("b", "CoC / Helmet", [st("s1", "req")]),
  mk("c", "CoC / Ring", [st("s2", "cnt")]),
  mk("d", "", []),
];

vi.mock("./api", () => ({
  api: {
    get: vi.fn(async () => ({ links, meta: { dup: 0 } })),
    masterGet: vi.fn(async () => ({ leagues: [{ name: "Standard", kind: "permanent", archived: false }, { name: "Hardcore", kind: "permanent", archived: false }], default_league: "", categories: [{ id: "armour.helmet", label: "Helmet", archived: false }], tags: [], aliases: [{ id: "s2", short: "Cast spd" }] })),
    statsLoad: vi.fn(async () => [{ id: "s1", text: "+# to maximum Mana", type: "explicit", group: "" }, { id: "s2", text: "#% increased Cast Speed", type: "explicit", group: "" }, { id: "s3", text: "+# to Intelligence", type: "explicit", group: "" }]),
    bulk: vi.fn(async () => 1), remove: vi.fn(async () => 2), renameGroup: vi.fn(async () => 2),
    addToGroup: vi.fn(async () => ({ added: 1, dup: 0, total: 5 })), changeLeague: vi.fn(async () => ({ changed: 1, added: 0, kept: 0 })),
    import: vi.fn(), update: vi.fn(), autoName: vi.fn(), clear: vi.fn(), exportJson: vi.fn(), convertGz: vi.fn(), deleteSpec: vi.fn(),
    builderDefault: vi.fn(async () => new Promise(() => {})), builderBuild: vi.fn(), builderFromUrl: vi.fn(),
  },
}));
import { api } from "./api";

beforeEach(() => vi.clearAllMocks());
const rowTitles = () => screen.queryAllByTestId("row").map((r) => within(r).getByText(/^T-/).textContent);

describe("Library grouping and stats", () => {
  it("groups by path with counts; ungrouped last", async () => {
    await renderLibrary();
    await screen.findAllByTestId("row");
    const heads = screen.getAllByRole("region").map((s) => s.getAttribute("aria-label"));
    expect(heads).toEqual(["CoC", "CoC / Helmet", "CoC / Ring", "(ไม่มีกลุ่ม)"]);
    expect(within(screen.getByRole("region", { name: "CoC / Helmet" })).getByText(/2 ลิงก์/)).toBeInTheDocument();
  });

  it("starts collapsed, opens by level, remembers what was opened and auto-opens while filtering", async () => {
    const u = userEvent.setup();
    localStorage.removeItem("poe2bench.libOpen");
    render(<Library />);
    await screen.findByRole("region", { name: "CoC" });
    expect(screen.queryAllByTestId("row")).toHaveLength(0);
    expect(screen.queryByRole("region", { name: "CoC / Helmet" })).toBeNull();
    await u.click(screen.getByRole("button", { name: "2" }));
    expect(screen.getByRole("region", { name: "CoC / Helmet" })).toBeInTheDocument();
    expect(screen.queryAllByTestId("row")).toHaveLength(0);
    await u.click(within(screen.getByRole("region", { name: "CoC / Helmet" })).getAllByRole("button")[0]);
    expect(screen.getAllByTestId("row")).toHaveLength(2);
    cleanup();
    render(<Library />);
    await screen.findByRole("region", { name: "CoC / Helmet" });
    expect(await screen.findAllByTestId("row")).toHaveLength(2);
    await u.click(screen.getByRole("button", { name: "ยุบทั้งหมด" }));
    expect(screen.queryAllByTestId("row")).toHaveLength(0);
    await u.type(screen.getByLabelText("ค้นหา", { exact: true }), "T-");
    expect((await screen.findAllByTestId("row")).length).toBeGreaterThan(0);
  });

  it("shows readable stat names and alias, filters by stat, excludes, and clears", async () => {
    const u = userEvent.setup();
    await renderLibrary();
    await screen.findAllByTestId("row");
    const panel = screen.getByRole("group", { name: "กรองตาม stat" });
    await within(panel).findByText("maximum Mana");
    expect(within(panel).getByText("Cast spd")).toBeInTheDocument(); // alias wins
    await u.click(within(panel).getByText("maximum Mana"));
    expect(rowTitles()).toEqual(["T-a", "T-b"]);
    await u.click(within(panel).getByLabelText("ไม่เอา Cast spd"));
    expect(rowTitles()).toEqual(["T-b"]);
    await u.click(screen.getByText("ล้างตัวกรอง"));
    expect(rowTitles()).toHaveLength(4);
  });

  it("any-mode widens the match; disabled stats count only when asked", async () => {
    const u = userEvent.setup();
    await renderLibrary();
    const panel = await screen.findByRole("group", { name: "กรองตาม stat" });
    await within(panel).findByText("Intelligence").catch(() => {});
    await u.click(within(panel).getByText("maximum Mana"));
    await u.click(within(panel).getByText("Cast spd"));
    expect(rowTitles()).toEqual(["T-a"]);
    await u.click(within(panel).getByText("ตัวใดตัวหนึ่ง"));
    expect(rowTitles()).toEqual(["T-a", "T-b", "T-c"]);
    expect(within(panel).queryByText("Intelligence")).toBeNull();
    await u.click(within(panel).getByLabelText(/นับ stat ที่ปิด/));
    expect(await within(panel).findByText("Intelligence")).toBeInTheDocument();
  });

  it("expands a row into role blocks and a chip click adds a filter", async () => {
    const u = userEvent.setup();
    await renderLibrary();
    await screen.findAllByTestId("row");
    const row = screen.getByText("T-a").closest<HTMLElement>("[data-testid=row]")!;
    await u.click(within(row).getByText("แยก stat"));
    expect(within(row).getByText(/ต้องมี · 1/)).toBeInTheDocument();
    expect(within(row).getByText(/ถ่วงน้ำหนัก \(รวม ≥ 150\)/)).toBeInTheDocument();
    expect(within(row).getByText(/ปิดอยู่ · 1/)).toBeInTheDocument();
  });
});

describe("Group modal", () => {
  async function open() {
    const u = userEvent.setup();
    await renderLibrary();
    await screen.findAllByTestId("row");
    await u.click(within(screen.getByRole("region", { name: "CoC / Helmet" })).getByText("จัดการ URL"));
    return { u, dlg: screen.getByRole("dialog") };
  }
  it("lists the group's URLs and has no manage button for the ungrouped section", async () => {
    const { dlg } = await open();
    expect(within(dlg).getAllByTestId("gm-row")).toHaveLength(2);
    expect(within(screen.getByRole("region", { name: "(ไม่มีกลุ่ม)" })).queryByText("จัดการ URL")).toBeNull();
  });
  it("renames, pastes into the group, removes a URL", async () => {
    const { u, dlg } = await open();
    await u.type(within(dlg).getByLabelText("วาง URL"), "https://www.pathofexile.com/trade2/search/Standard?q=x");
    await u.click(within(dlg).getByText("เพิ่ม"));
    await waitFor(() => expect(api.addToGroup).toHaveBeenCalledWith("CoC / Helmet", expect.stringContaining("?q=x")));
    await u.click(within(within(dlg).getAllByTestId("gm-row")[0]).getByText("เอาออก"));
    await waitFor(() => expect(api.bulk).toHaveBeenCalledWith(["a"], { op: "group", value: "" }));
    const name = within(dlg).getByLabelText(/เปลี่ยนชื่อ/);
    await u.clear(name);
    await u.type(name, "Crit / Helmet");
    await u.click(within(dlg).getByText("เปลี่ยนชื่อ"));
    await waitFor(() => expect(api.renameGroup).toHaveBeenCalledWith("CoC / Helmet", "Crit / Helmet"));
  });
  it("bulk actions need a selection; delete group needs two clicks", async () => {
    const { u, dlg } = await open();
    await u.click(within(dlg).getByText("เอาออกจากกลุ่ม"));
    expect(within(dlg).getByRole("status")).toHaveTextContent("ยังไม่ได้เลือกลิงก์");
    expect(api.bulk).not.toHaveBeenCalled();
    await u.click(within(dlg).getByText("ลบกลุ่ม + ลิงก์"));
    expect(api.remove).not.toHaveBeenCalled();
    await u.click(within(dlg).getByText(/กดอีกครั้งเพื่อลบ 2/));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith(["a", "b"]));
  });
  it("closes on Escape", async () => {
    const { u } = await open();
    await u.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

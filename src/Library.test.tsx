import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderLibrary } from "./testLibrary";
import type { LinkView } from "./types";

const mk = (id: string, p: Partial<LinkView> = {}): LinkView => ({
  id, url: `https://www.pathofexile.com/trade2/search/Standard?q=${id}`, title: `T-${id}`, group: "", cat: "", tags: [],
  prio: 2, on: true, notes: "", price: "", last: 0, opens: 0, added: 0, kind: "q", league: "Standard", ...p,
});

const state = { links: [mk("a"), mk("b", { group: "G" }), mk("c", { kind: "other", league: "" })] };
vi.mock("./api", () => ({
  api: {
    get: vi.fn(async () => ({ links: state.links, meta: { dup: 2 } })),
    import: vi.fn(async () => ({ added: 3, dup: 1, total: 4 })),
    update: vi.fn(async () => true),
    remove: vi.fn(async () => 1),
    bulk: vi.fn(async () => 1),
    autoName: vi.fn(async () => 1),
    clear: vi.fn(async () => 3),
    exportJson: vi.fn(async () => "{}"),
    changeLeague: vi.fn(async () => ({ changed: 1, added: 0, kept: 0 })),
    convertGz: vi.fn(async () => [0, 0]),
    deleteSpec: vi.fn(async () => 2),
    addToGroup: vi.fn(async () => ({ added: 1, dup: 0, total: 4 })),
    renameGroup: vi.fn(async () => 1),
    masterGet: vi.fn(async () => ({ leagues: [{ name: "Standard", kind: "permanent", archived: false }], default_league: "", categories: [], tags: [], aliases: [] })),
    statsLoad: vi.fn(async () => [{ id: "s1", text: "+# to maximum Mana", type: "explicit", group: "" }, { id: "s2", text: "#% increased Cast Speed", type: "explicit", group: "" }]),
  },
}));
import { api } from "./api";

const rowOf = (id: string) => screen.getByText(`T-${id}`).closest<HTMLElement>("[data-testid=row]")!;

beforeEach(() => vi.clearAllMocks());

describe("Library", () => {
  it("shows stats and rows", async () => {
    await renderLibrary();
    expect(await screen.findAllByTestId("row")).toHaveLength(3);
    expect(screen.getByText("ซ้ำที่ตัดออก").nextSibling).toHaveTextContent("2");
    expect(screen.getByText("เปิดใช้งาน").nextSibling).toHaveTextContent("2"); // "other" not counted
  });

  it("filters by search", async () => {
    const u = userEvent.setup();
    await renderLibrary();
    await screen.findAllByTestId("row");
    await u.type(screen.getByLabelText("ค้นหา"), "T-b");
    expect(screen.getAllByTestId("row")).toHaveLength(1);
  });

  it("bulk-sets group on selected rows", async () => {
    const u = userEvent.setup();
    await renderLibrary();
    await screen.findAllByTestId("row");
    await u.click(within(rowOf("a")).getAllByLabelText("เลือก")[0]);
    await u.type(screen.getByLabelText("กลุ่มใหม่"), "X");
    await u.click(screen.getByText("ตั้งกลุ่ม"));
    expect(api.bulk).toHaveBeenCalledWith(["a"], { op: "group", value: "X" });
  });

  it("delete needs two clicks", async () => {
    const u = userEvent.setup();
    await renderLibrary();
    await screen.findAllByTestId("row");
    await u.click(within(rowOf("a")).getByLabelText("เลือก"));
    await u.click(screen.getByText("ลบที่เลือก"));
    expect(api.remove).not.toHaveBeenCalled();
    await u.click(screen.getByText(/กดอีกครั้งเพื่อลบ 1/));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith(["a"]));
  });

  it("delete with nothing selected does not arm", async () => {
    const u = userEvent.setup();
    await renderLibrary();
    await screen.findAllByTestId("row");
    await u.click(screen.getByText("ลบที่เลือก"));
    expect(screen.getByRole("status")).toHaveTextContent("ยังไม่ได้เลือกลิงก์");
    expect(screen.queryByText(/กดอีกครั้ง/)).toBeNull();
  });

  it("pasted text is imported", async () => {
    const u = userEvent.setup();
    await renderLibrary();
    await screen.findAllByTestId("row");
    await u.type(screen.getByPlaceholderText(/วางลิงก์/), "hello");
    await u.click(screen.getByText("เพิ่ม"));
    expect(api.import).toHaveBeenCalledWith("paste", "hello");
    expect(await screen.findByText("เพิ่ม 3 · ซ้ำ 1")).toBeInTheDocument();
  });

  it("edit saves without derived fields", async () => {
    const u = userEvent.setup();
    await renderLibrary();
    await screen.findAllByTestId("row");
    await u.click(within(rowOf("a")).getByText("แก้ไข"));
    await u.type(screen.getByLabelText("โน้ต"), "hi");
    await u.click(screen.getByText("บันทึก"));
    const arg = vi.mocked(api.update).mock.calls[0][0] as Record<string, unknown>;
    expect(arg.notes).toBe("hi");
    expect("kind" in arg || "league" in arg).toBe(false);
  });
});

describe("Library league/convert/range", () => {
  it("changes league for selected, needs selection", async () => {
    const u = userEvent.setup();
    const m = vi.mocked(api) as unknown as { changeLeague: ReturnType<typeof vi.fn>; deleteSpec: ReturnType<typeof vi.fn> };
    await renderLibrary();
    await screen.findAllByTestId("row");
    await u.type(screen.getByLabelText("league ใหม่"), "Hardcore, Standard");
    await u.click(screen.getByText("เปลี่ยน league (ที่เลือก)"));
    expect(screen.getByRole("status")).toHaveTextContent("ยังไม่ได้เลือกลิงก์");
    await u.click(within(rowOf("a")).getByLabelText("เลือก"));
    await u.click(screen.getByText("เพิ่มสำเนาทุก league"));
    expect(m.changeLeague).toHaveBeenCalledWith(["a"], ["Hardcore", " Standard"], true);
  });
  it("range delete needs two clicks and a spec", async () => {
    const u = userEvent.setup();
    await renderLibrary();
    await screen.findAllByTestId("row");
    await u.click(screen.getByText("ลบตามลำดับ"));
    expect(api.deleteSpec).not.toHaveBeenCalled();
    await u.type(screen.getByLabelText("ลำดับที่จะลบ"), "1-2");
    await u.click(screen.getByText("ลบตามลำดับ"));
    expect(api.deleteSpec).not.toHaveBeenCalled();
    await u.click(screen.getByText("กดอีกครั้งเพื่อลบ"));
    await waitFor(() => expect(api.deleteSpec).toHaveBeenCalledWith("1-2"));
  });
});

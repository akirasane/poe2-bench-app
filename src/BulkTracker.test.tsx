import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LinkView } from "./types";

const mk = (id: string, p: Partial<LinkView> = {}): LinkView => ({
  id, url: `https://www.pathofexile.com/trade2/search/Standard?q=${id}`, title: `T-${id}`, group: "G", cat: "", tags: [],
  prio: 2, on: true, notes: "", price: "", last: 0, opens: 0, added: 0, kind: "q", league: "Standard", ...p,
});
const today = Date.now();
const links = [mk("a", { last: today, opens: 2 }), mk("b", { price: "5 ex", last: today - 3 * 86_400_000 }), mk("c", { group: "H" }), mk("d", { kind: "other", league: "" })];
const dk = (t: number) => { const d = new Date(t), p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

vi.mock("./api", () => ({
  api: {
    get: vi.fn(async () => ({ links, meta: { dup: 0, days: { [dk(Date.now())]: 7 } } })),
    update: vi.fn(async () => true),
    mark: vi.fn(async () => true),
    bulkPreview: vi.fn(async () => ({ summary: { scope: 2, will_change: 1, skipped: 1 }, items: [{ id: "a", title: "T-a", kind: "q", changes: ["status → online"], new_url: "x", skip: "" }] })),
    bulkApply: vi.fn(async () => 1),
    bulkUndo: vi.fn(async () => 1),
  },
}));
import { api } from "./api";
import BulkEdit from "./BulkEdit";
import Tracker, { ago } from "./Tracker";

beforeEach(() => vi.clearAllMocks());

describe("BulkEdit", () => {
  it("scope follows filter; preview then apply then undo", async () => {
    const u = userEvent.setup();
    render(<BulkEdit />);
    await waitFor(() => expect(screen.getByText("In scope").nextSibling).toHaveTextContent("4"));
    await u.selectOptions(screen.getByLabelText("Group"), "G");
    expect(screen.getByText("In scope").nextSibling).toHaveTextContent("3");
    expect(screen.getByText("Apply")).toBeDisabled();
    await u.selectOptions(screen.getByLabelText("Seller status"), "online");
    await u.click(screen.getByText("ดูตัวอย่าง"));
    const [ids, ops] = vi.mocked(api.bulkPreview).mock.calls[0];
    expect(ids).toEqual(["a", "b", "d"]);
    expect(ops).toMatchObject({ status: "online", scale_stats: true, fmt: "keep" });
    expect(await screen.findAllByTestId("prev-row")).toHaveLength(1);
    await u.click(screen.getByText("Apply"));
    await waitFor(() => expect(api.bulkApply).toHaveBeenCalled());
    await u.click(await screen.findByText("Undo", { selector: "button" }));
    expect(api.bulkUndo).toHaveBeenCalled();
  });
  it("changing an operation invalidates the preview", async () => {
    const u = userEvent.setup();
    render(<BulkEdit />);
    await screen.findByText("In scope");
    await u.click(screen.getByText("ดูตัวอย่าง"));
    await screen.findAllByTestId("prev-row");
    await u.type(screen.getByLabelText("Scale min values"), "9");
    expect(screen.queryAllByTestId("prev-row")).toHaveLength(0);
    expect(screen.getByText("Apply")).toBeDisabled();
  });
});

describe("Tracker", () => {
  it("shows stats, chart value, and filters never-checked", async () => {
    const u = userEvent.setup();
    render(<Tracker />);
    expect(await screen.findAllByTestId("trow")).toHaveLength(3); // 'other' excluded
    expect(screen.getByText("เช็กวันนี้").nextSibling).toHaveTextContent("1");
    expect(screen.getAllByText("ยังไม่เคยเช็ก")[0].nextSibling).toHaveTextContent("1"); // [0] = stat card, [1] = filter option
    expect(screen.getByRole("img", { name: /กราฟ/ })).toHaveTextContent("7");
    await u.selectOptions(screen.getByLabelText("ตัวกรอง"), "never");
    expect(screen.getAllByTestId("trow")).toHaveLength(1);
  });
  it("mark checked and price save call the backend", async () => {
    const u = userEvent.setup();
    render(<Tracker />);
    const rows = await screen.findAllByTestId("trow");
    await u.click(within(rows[0]).getByText("เช็กแล้ว"));
    expect(api.mark).toHaveBeenCalled();
    const price = within(rows[0]).getByLabelText("บันทึกราคา");
    await u.type(price, "9 ex");
    await u.tab();
    const arg = vi.mocked(api.update).mock.calls[0][0] as Record<string, unknown>;
    expect(arg.price).toBe("9 ex");
    expect("kind" in arg).toBe(false);
  });
  it("ago()", () => {
    const n = 1_000_000_000;
    expect(ago(0, n)).toBe("ยังไม่เคย");
    expect(ago(n - 30_000, n)).toBe("เมื่อกี้");
    expect(ago(n - 7_200_000, n)).toBe("2 ชม.ที่แล้ว");
    expect(ago(n - 3 * 86_400_000, n)).toBe("3 วันที่แล้ว");
  });
});

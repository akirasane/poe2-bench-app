import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AutoPreview } from "./types";

const preview: AutoPreview = {
  summary: { total: 5, will_move: 3, skipped: 2, groups: [["Helmet / Minion / ES · Minion Lv", 2], ["Boots / Any / ES", 1]], skips: [["ไม่มีหมวดของไอเทมใน URL", 2]] },
  items: [
    { id: "a", title: "Helm 1", old: "", new: "Helmet / Minion / ES · Minion Lv", why: "build Minion", skip: "" },
    { id: "b", title: "Helm 2", old: "Old", new: "Helmet / Minion / ES · Minion Lv", why: "build Minion", skip: "" },
    { id: "c", title: "Boots", old: "", new: "Boots / Any / ES", why: "build Any", skip: "" },
  ],
};
vi.mock("./api", () => ({
  api: {
    autogroupPreview: vi.fn(async () => preview),
    autogroupApply: vi.fn(async () => 2),
    autogroupUndo: vi.fn(async () => 2),
  },
}));
import { api } from "./api";
import AutoGroup from "./AutoGroup";

beforeEach(() => vi.clearAllMocks());

describe("AutoGroup", () => {
  it("previews first, lets single links be unticked, applies the rest and can undo", async () => {
    const u = userEvent.setup();
    const changed = vi.fn();
    render(<AutoGroup ids={["a", "b", "c"]} onChanged={changed} />);
    expect(api.autogroupPreview).not.toHaveBeenCalled();
    await u.click(screen.getByRole("button", { name: "ดูตัวอย่างการจัดกลุ่ม" }));
    const p = await screen.findByTestId("auto-preview");
    expect(within(p).getAllByTestId("auto-row")).toHaveLength(3);
    expect(screen.getByRole("status")).toHaveTextContent("จะย้าย 3 จาก 5 ลิงก์ → 2 กลุ่ม (ข้าม 2)");
    expect(within(p).getByText(/ไม่มีหมวดของไอเทมใน URL 2/)).toBeInTheDocument();
    await u.click(within(within(p).getAllByTestId("auto-row")[1]).getByRole("checkbox"));
    await u.click(screen.getByRole("button", { name: "จัดกลุ่ม 2 ลิงก์" }));
    await waitFor(() => expect(api.autogroupApply).toHaveBeenCalledWith(["a", "b", "c"], { levels: 3, build: "guess", only_ungrouped: false }, ["b"]));
    expect(changed).toHaveBeenCalled();
    await u.click(await screen.findByRole("button", { name: "ย้อนการจัดล่าสุด" }));
    expect(api.autogroupUndo).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "ย้อนการจัดล่าสุด" })).toBeNull();
  });

  it("changing an option drops the stale preview; build source needs depth 2+", async () => {
    const u = userEvent.setup();
    render(<AutoGroup ids={["a"]} onChanged={() => {}} />);
    await u.click(screen.getByRole("button", { name: "ดูตัวอย่างการจัดกลุ่ม" }));
    await screen.findByTestId("auto-preview");
    await u.selectOptions(screen.getByLabelText("ความลึกของกลุ่ม"), "1");
    expect(screen.queryByTestId("auto-preview")).toBeNull();
    expect(screen.getByLabelText("ชื่อ Build")).toBeDisabled();
    await u.click(screen.getByRole("checkbox", { name: /เฉพาะลิงก์ที่ยังไม่มีกลุ่ม/ }));
    await u.click(screen.getByRole("button", { name: "ดูตัวอย่างการจัดกลุ่ม" }));
    await waitFor(() => expect(api.autogroupPreview).toHaveBeenLastCalledWith(["a"], { levels: 1, build: "guess", only_ungrouped: true }));
  });

  it("shows the backend's reason when there is no stat list", async () => {
    vi.mocked(api.autogroupPreview).mockRejectedValueOnce("ยังไม่มี stat list: เปิด Master");
    render(<AutoGroup ids={["a"]} onChanged={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "ดูตัวอย่างการจัดกลุ่ม" }));
    expect(await screen.findByRole("status")).toHaveTextContent("ยังไม่มี stat list");
  });
});

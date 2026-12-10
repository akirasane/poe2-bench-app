import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LinkView } from "./types";

const mk = (id: string, group: string, on = true): LinkView => ({
  id, url: `https://www.pathofexile.com/trade2/search/Standard?q=${id}`, title: id, group, cat: "", tags: [],
  prio: 2, on, notes: "", price: "", last: 0, opens: 0, added: 0, kind: "q", league: "Standard",
});
const links = [mk("a", "Helmet / Minion / ES"), mk("b", "Helmet / Any / ES"), mk("c", "Boots / Minion / ES"), mk("d", "Boots / Spell / ES", false), mk("e", "")];
vi.mock("./api", () => ({ api: { get: vi.fn(async () => ({ links, meta: { dup: 0 } })) } }));
import RunScope, { type Preset } from "./RunScope";

beforeEach(() => vi.clearAllMocks());
function Host({ init = [] as string[], onG = (_: string[]) => {} }) {
  const [g, setG] = useState(init);
  const [p, setP] = useState<Preset[]>([]);
  return <RunScope groups={g} onChange={(x) => { setG(x); onG(x); }} presets={p} onPresets={setP} />;
}

describe("RunScope", () => {
  it("runs everything when nothing is selected, and counts only enabled links", async () => {
    render(<Host />);
    expect(await screen.findByTestId("scope-count")).toHaveTextContent("ทั้งหมด 4 ลิงก์");
  });

  it("a parent selects its whole subtree; a build chip selects that build across slots", async () => {
    const u = userEvent.setup();
    const seen = vi.fn();
    render(<Host onG={seen} />);
    await u.click(await screen.findByRole("button", { name: "เลือกกลุ่ม" }));
    await u.click(screen.getByRole("checkbox", { name: "Helmet" }));
    expect(screen.getByTestId("scope-count")).toHaveTextContent("2 ลิงก์ จาก 1 กลุ่ม");
    await u.click(screen.getByRole("button", { name: "Minion" }));
    expect(seen).toHaveBeenLastCalledWith(["Helmet", "Boots / Minion"]);
    expect(screen.getByTestId("scope-count")).toHaveTextContent("3 ลิงก์");
    await u.click(screen.getByRole("button", { name: "Minion" }));
    expect(seen).toHaveBeenLastCalledWith(["Helmet"]);
  });

  it("a group under a selected parent cannot be toggled alone; selecting a parent absorbs its children", async () => {
    const u = userEvent.setup();
    const seen = vi.fn();
    render(<Host init={["Helmet / Minion"]} onG={seen} />);
    await u.click(await screen.findByRole("button", { name: "เลือกกลุ่ม" }));
    await u.click(screen.getByRole("checkbox", { name: "Helmet" }));
    expect(seen).toHaveBeenLastCalledWith(["Helmet"]);
    await u.click(screen.getAllByRole("button", { name: "ขยาย" })[1]);
    expect(screen.getByRole("checkbox", { name: "Helmet / Minion" })).toBeDisabled();
  });

  it("warns about a selected group that no longer exists, and saves presets", async () => {
    const u = userEvent.setup();
    render(<Host init={["Gone / Group", "Boots"]} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Gone / Group");
    await u.click(screen.getByRole("button", { name: "เลือกกลุ่ม" }));
    await u.type(screen.getByLabelText("ชื่อ preset"), "Boots only");
    await u.click(screen.getByRole("button", { name: "บันทึกที่เลือก" }));
    expect(screen.getByRole("button", { name: "Boots only" })).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "ล้าง (รันทั้งหมด)" }));
    await u.click(screen.getByRole("button", { name: "Boots only" }));
    expect(screen.getByTestId("scope-count")).toHaveTextContent("จาก 2 กลุ่ม");
  });
});

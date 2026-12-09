import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const base = {
  league: "Standard", status: "securable", fmt: "classic", category: "", custom_category: "", rarity: "", name: "", type: "",
  ilvl: { min: null, max: null }, qual: { min: null, max: null }, req_lvl: { min: null, max: null }, eq: {},
  price: { min: null, max: null }, price_cur: "", indexed: "", corrupted: "", identified: "", sort: "asc",
  groups: [{ type: "and", min: null, disabled: false, filters: [] }], extra: {}, extra_query: {},
};
vi.mock("./api", () => ({
  api: {
    builderDefault: vi.fn(async () => structuredClone(base)),
    builderBuild: vi.fn(async (st: { league: string }) => ({ url: `https://x/${st.league}`, query: {}, len: 10 })),
    builderFromUrl: vi.fn(async () => ({ ...structuredClone(base), league: "Imported" })),
    statsLoad: vi.fn(async () => [{ id: "explicit.stat_1", text: "# to maximum Life", type: "explicit", group: "Explicit" }]),
    import: vi.fn(async () => ({ added: 1 })),
  },
}));
import Builder from "./Builder";
import { api } from "./api";

beforeEach(() => vi.clearAllMocks());

describe("Builder", () => {
  it("builds url from state and reacts to league edit", async () => {
    render(<Builder />);
    const url = await screen.findByLabelText("result url");
    await waitFor(() => expect((url as HTMLTextAreaElement).value).toBe("https://x/Standard"));
    fireEvent.change(screen.getByLabelText("League"), { target: { value: "Rites" } });
    await waitFor(() => expect((url as HTMLTextAreaElement).value).toBe("https://x/Rites"));
  });

  it("adds a stat through search and passes it to build", async () => {
    render(<Builder />);
    fireEvent.change(await screen.findByLabelText("stat search"), { target: { value: "maximum life" } });
    fireEvent.click(await screen.findByText("# to maximum Life"));
    await waitFor(() => {
      const last = vi.mocked(api.builderBuild).mock.calls.slice(-1)[0][0];
      expect(last.groups[0].filters[0].id).toBe("explicit.stat_1");
    });
  });

  it("imports a link into the form", async () => {
    render(<Builder />);
    fireEvent.change(await screen.findByLabelText("import url"), { target: { value: "https://www.pathofexile.com/trade2/search/poe2/Standard?q=%7B%7D" } });
    fireEvent.click(screen.getByText("แกะลิงก์"));
    await waitFor(() => expect((screen.getByLabelText("League") as HTMLInputElement).value).toBe("Imported"));
  });

  it("weight group shows weight inputs", async () => {
    render(<Builder />);
    fireEvent.change(await screen.findByLabelText("stat search"), { target: { value: "maximum life" } });
    fireEvent.click(await screen.findByText("# to maximum Life"));
    fireEvent.change(screen.getByLabelText("ชนิดกลุ่ม"), { target: { value: "weight" } });
    expect(await screen.findByLabelText("filter weight")).toBeTruthy();
  });
});

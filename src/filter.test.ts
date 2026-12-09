import { describe, expect, it } from "vitest";
import { emptyFilters, filterLinks } from "./filter";
import type { LinkView } from "./types";

const mk = (id: string, p: Partial<LinkView> = {}): LinkView => ({
  id, url: `https://www.pathofexile.com/trade2/search/Standard?q=${id}`, title: "", group: "", cat: "", tags: [],
  prio: 2, on: true, notes: "", price: "", last: 0, opens: 0, added: 0, kind: "q", league: "Standard", ...p,
});

describe("filterLinks", () => {
  const L = [
    mk("a", { title: "Wand", group: "G2", prio: 3, last: 50 }),
    mk("b", { title: "Bow", group: "", prio: 1, on: false, league: "Hardcore", kind: "gz", opens: 9 }),
    mk("c", { title: "", group: "G1", tags: ["fire"], price: "5 ex" }),
  ];
  const f = (p: Partial<typeof emptyFilters>) => filterLinks(L, { ...emptyFilters, ...p }).map((l) => l.id);

  it("filters by field", () => {
    expect(f({ league: "Hardcore" })).toEqual(["b"]);
    expect(f({ kind: "q" })).toEqual(["a", "c"]);
    expect(f({ state: "off" })).toEqual(["b"]);
    expect(f({ state: "new" })).toEqual(["b", "c"]);
  });
  it("searches title, tags and price", () => {
    expect(f({ q: "wand" })).toEqual(["a"]);
    expect(f({ q: "#fire" })).toEqual([]);
    expect(f({ q: "fire" })).toEqual(["c"]);
    expect(f({ q: "5 ex" })).toEqual(["c"]);
  });
  it("sorts; empty title/group last, stable by library order", () => {
    expect(f({ sort: "title" })).toEqual(["b", "a", "c"]);
    expect(f({ sort: "group" })).toEqual(["c", "a", "b"]);
    expect(f({ sort: "prio" })).toEqual(["b", "c", "a"]);
    expect(f({ sort: "opens" })[0]).toBe("b");
  });
});

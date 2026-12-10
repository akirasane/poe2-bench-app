import { describe, expect, it } from "vitest";
import { emptyFilters, filterLinks, groupLinks, statCounts, UNGROUPED } from "./filter";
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

describe("stat filters and grouping", () => {
  const st = (id: string, role: "req" | "wt" | "cnt" | "not" | "off") => ({ id, role, weight: null, min: null, max: null, group_min: null });
  const bd = (...s: ReturnType<typeof st>[]) => ({ stats: s, category: "", base_type: "", eq: [] });
  const L = [
    mk("a", { group: "CoC / Helmet", bd: bd(st("s1", "req"), st("s2", "wt")) }),
    mk("b", { group: "CoC / Ring", bd: bd(st("s1", "req"), st("s3", "off")) }),
    mk("c", { group: "", bd: bd(st("s2", "cnt"), st("s4", "not")) }),
    mk("d", { kind: "other", league: "" }),
  ];
  const f = (p: Partial<typeof emptyFilters>) => filterLinks(L, { ...emptyFilters, ...p }).map((l) => l.id);

  it("include all / any, exclude", () => {
    expect(f({ inc: ["s1"] })).toEqual(["a", "b"]);
    expect(f({ inc: ["s1", "s2"] })).toEqual(["a"]);
    expect(f({ inc: ["s1", "s2"], mode: "any" })).toEqual(["a", "b", "c"]);
    expect(f({ exc: ["s2"] })).toEqual(["b", "d"]);
  });
  it("disabled stats count only with incOff; not-role never counts", () => {
    expect(f({ inc: ["s3"] })).toEqual([]);
    expect(f({ inc: ["s3"], incOff: true })).toEqual(["b"]);
    expect(f({ inc: ["s4"] })).toEqual([]);
  });
  it("facet counts follow the other filters but not the stat ones", () => {
    const c = statCounts(L, { ...emptyFilters, inc: ["s2"], q: "" });
    expect(c.get("s1")).toBe(2);
    expect(c.get("s3")).toBeUndefined();
    const only = statCounts(L, { ...emptyFilters, group: "CoC / Ring" });
    expect([...only.keys()]).toEqual(["s1"]);
  });
  it("groups by path, variant, none; ungrouped last", () => {
    expect(groupLinks(L, "group").map(([n, v]) => [n, v.length])).toEqual([["CoC / Helmet", 1], ["CoC / Ring", 1], [UNGROUPED, 2]]);
    expect(groupLinks(L, "variant").map(([n]) => n)).toEqual(["CoC", UNGROUPED]);
    expect(groupLinks(L, "none")).toHaveLength(1);
  });
});

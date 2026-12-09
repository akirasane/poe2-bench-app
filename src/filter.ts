import type { LinkView } from "./types";

export type Filters = {
  q: string; league: string; kind: string; cat: string; group: string;
  state: "" | "on" | "off" | "new";
  sort: "order" | "title" | "prio" | "group" | "last" | "opens";
};

export const emptyFilters: Filters = { q: "", league: "", kind: "", cat: "", group: "", state: "", sort: "order" };

/** Port of `filtered()` in workbench/wb.js. Empty title/group sort last (JS used "~"). */
export function filterLinks(links: LinkView[], f: Filters): LinkView[] {
  const q = f.q.trim().toLowerCase();
  const idx = new Map(links.map((l, i) => [l.id, i]));
  const r = links.filter((l) => {
    if (f.league && l.league !== f.league) return false;
    if (f.kind && l.kind !== f.kind) return false;
    if (f.cat && l.cat !== f.cat) return false;
    if (f.group && l.group !== f.group) return false;
    if (f.state === "on" && !l.on) return false;
    if (f.state === "off" && l.on) return false;
    if (f.state === "new" && l.last) return false;
    if (q) {
      const h = `${l.title} ${l.group} ${l.cat} ${l.tags.join(" ")} ${l.notes} ${l.price} ${l.url}`.toLowerCase();
      if (!h.includes(q)) return false;
    }
    return true;
  });
  const i = (l: LinkView) => idx.get(l.id) ?? 0;
  // Empty sorts last (the JS "~" trick sorted empties FIRST under localeCompare).
  const s = (a: string, b: string) => (a ? (b ? a.localeCompare(b) : -1) : b ? 1 : 0);
  const cmp: Record<string, (a: LinkView, b: LinkView) => number> = {
    title: (a, b) => s(a.title, b.title),
    prio: (a, b) => a.prio - b.prio || i(a) - i(b),
    group: (a, b) => s(a.group, b.group) || i(a) - i(b),
    last: (a, b) => a.last - b.last,
    opens: (a, b) => b.opens - a.opens,
  };
  return f.sort in cmp ? [...r].sort(cmp[f.sort]) : r;
}

export const uniq = (links: LinkView[], k: (l: LinkView) => string) =>
  [...new Set(links.map(k).filter(Boolean))].sort();

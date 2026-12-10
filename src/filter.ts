import type { LinkView } from "./types";

export type GroupBy = "group" | "variant" | "cat" | "league" | "none";

export type Filters = {
  q: string; league: string; kind: string; cat: string; group: string;
  state: "" | "on" | "off" | "new" | "stale";
  sort: "order" | "title" | "prio" | "group" | "last" | "opens";
  /** Stat ids a link must have (all or any, see `mode`) / must not have. */
  inc: string[]; exc: string[]; mode: "all" | "any";
  /** Count stats whose filter is disabled in the link. */
  incOff: boolean;
  by: GroupBy;
};

/** Single-select filter fields (shown as <select>). */
export type FieldKey = "league" | "kind" | "cat" | "group" | "state" | "sort";

export const emptyFilters: Filters = {
  q: "", league: "", kind: "", cat: "", group: "", state: "", sort: "order",
  inc: [], exc: [], mode: "all", incOff: false, by: "group",
};

export const UNGROUPED = "(ไม่มีกลุ่ม)";

/** Does the link use this stat? Disabled and `not` stats do not count unless `incOff` (disabled only). */
export const hasStat = (l: LinkView, id: string, incOff: boolean): boolean =>
  !!l.bd?.stats.some((s) => s.id === id && (s.role === "req" || s.role === "wt" || s.role === "cnt" || (incOff && s.role === "off")));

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
    if (f.state === "stale" && !l.stale) return false;
    if (f.exc.some((id) => hasStat(l, id, f.incOff))) return false;
    if (f.inc.length) {
      const has = (id: string) => hasStat(l, id, f.incOff);
      if (!(f.mode === "all" ? f.inc.every(has) : f.inc.some(has))) return false;
    }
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

/** How many of `links` use each stat, counted over the links that pass every filter except the stat ones. */
export function statCounts(links: LinkView[], f: Filters): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of filterLinks(links, { ...f, inc: [], exc: [] })) {
    const ids = new Set((l.bd?.stats ?? []).filter((s) => s.role !== "not" && (f.incOff || s.role !== "off")).map((s) => s.id));
    ids.forEach((id) => out.set(id, (out.get(id) ?? 0) + 1));
  }
  return out;
}

/** Section name for a link under the chosen grouping. `catLabel` maps a category id to its display name. */
export function groupName(l: LinkView, by: GroupBy, catLabel: (id: string) => string = (x) => x): string {
  switch (by) {
    case "group": return l.group || UNGROUPED;
    case "variant": return l.group.split(" / ")[0] || UNGROUPED;
    case "cat": return l.cat ? catLabel(l.cat) : "-";
    case "league": return l.league || "-";
    default: return "ทุกลิงก์";
  }
}

/** Sections sorted by name; links keep their (already sorted) order inside each. */
export function groupLinks(rows: LinkView[], by: GroupBy, catLabel?: (id: string) => string): [string, LinkView[]][] {
  const m = new Map<string, LinkView[]>();
  for (const l of rows) {
    const k = groupName(l, by, catLabel);
    const a = m.get(k);
    if (a) a.push(l); else m.set(k, [l]);
  }
  return [...m.entries()].sort(([a], [b]) => (a === UNGROUPED ? 1 : b === UNGROUPED ? -1 : a.localeCompare(b)));
}

export const uniq = (links: LinkView[], k: (l: LinkView) => string) =>
  [...new Set(links.map(k).filter(Boolean))].sort();

/** One folder of the group tree. `links` are the links whose group is exactly this path. */
export interface GroupNode { path: string; name: string; depth: number; links: LinkView[]; kids: GroupNode[]; total: number; enabled: number }

const SEP = " / ";

/** Group tree for the Library. By "group" the path is split on " / "; any other grouping is one flat level. Folders sort by name, ungrouped last. */
export function buildTree(rows: LinkView[], by: GroupBy, catLabel?: (id: string) => string): GroupNode[] {
  const roots: GroupNode[] = [];
  const find = (list: GroupNode[], path: string, name: string, depth: number) => {
    let n = list.find((x) => x.path === path);
    if (!n) { n = { path, name, depth, links: [], kids: [], total: 0, enabled: 0 }; list.push(n); }
    return n;
  };
  for (const l of rows) {
    const g = groupName(l, by === "group" ? "group" : by, catLabel);
    const parts = by === "group" && g !== UNGROUPED ? g.split(SEP) : [g];
    let list = roots, path = "", node: GroupNode | null = null;
    parts.forEach((p, i) => {
      path = i ? path + SEP + p : p;
      node = find(list, path, p, i);
      node.total += 1;
      if (l.on) node.enabled += 1;
      list = node.kids;
    });
    (node as GroupNode | null)?.links.push(l);
  }
  const sort = (a: GroupNode[]) => {
    a.sort((x, y) => (x.path === UNGROUPED ? 1 : y.path === UNGROUPED ? -1 : x.name.localeCompare(y.name)));
    a.forEach((n) => sort(n.kids));
  };
  sort(roots);
  return roots;
}

/** Every node of the tree, parents first. */
export function flattenTree(nodes: GroupNode[]): GroupNode[] {
  return nodes.flatMap((n) => [n, ...flattenTree(n.kids)]);
}

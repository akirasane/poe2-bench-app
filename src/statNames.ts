import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import type { MAlias, StatEntry, StatsStatus } from "./types";

/** `+# to maximum Mana` -> `maximum Mana`: drop the value placeholder and filler words. */
export function shorten(text: string): string {
  const t = text.replace(/^[+\-]?#%?\s*/, "").replace(/^(to|increased|reduced|more|less)\s+/i, "").trim();
  return t || text;
}

/**
 * Stat id -> readable names. Full text comes from the cached trade stats list, short names from master aliases.
 * `missing(id)`: the list is loaded and no longer has this id. `changed(id)`: its text changed in a refresh nobody acknowledged yet.
 * Bump `reload` to read the cache again (after a refresh).
 */
export function useStatNames(aliases: MAlias[], reload = 0) {
  const [stats, setStats] = useState<StatEntry[]>([]);
  const [status, setStatus] = useState<StatsStatus | null>(null);
  useEffect(() => {
    let dead = false;
    try { api.statsLoad(false).then((x) => { if (!dead) setStats(x); }).catch(() => {}); } catch { /* no backend */ }
    try { api.statsStatus().then((x) => { if (!dead) setStatus(x); }).catch(() => {}); } catch { /* no backend */ }
    return () => { dead = true; };
  }, [reload]);
  return useMemo(() => {
    const text = new Map(stats.map((s) => [s.id, s.text]));
    const alias = new Map(aliases.map((a) => [a.id, a.short]));
    const changed = new Map((status?.diff?.changed ?? []).map((c) => [c.id, c]));
    return {
      stats,
      status,
      full: (id: string) => text.get(id) ?? id,
      short: (id: string) => alias.get(id) ?? (text.has(id) ? shorten(text.get(id)!) : id),
      missing: (id: string) => text.size > 0 && !text.has(id),
      changed: (id: string) => changed.get(id),
    };
  }, [stats, status, aliases]);
}

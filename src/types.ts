export type Kind = "gz" | "q" | "other";

export type Link = {
  id: string;
  url: string;
  title: string;
  group: string;
  cat: string;
  tags: string[];
  prio: number;
  on: boolean;
  notes: string;
  price: string;
  last: number;
  opens: number;
  added: number;
};

/** `stale`: set by the Library when one of its stats is gone from, or reworded in, the trade stat list. */
export type LinkView = Link & { kind: Kind; league: string; bd?: Breakdown | null; stale?: boolean; price_div?: number | null; price_low?: boolean };
export type Library = { links: LinkView[]; meta: { dup: number; days: Record<string, number> } };
export type ImportResult = { added: number; dup: number; total: number };

export type Bulk =
  | { op: "group"; value: string }
  | { op: "tag"; value: string }
  | { op: "prio"; value: number }
  | { op: "on"; value: boolean };

export type PlanSettings = { delay: number; rand: number; bs: number; ps: number; brk: number; alert: number; shuffle: number };
export type BrowserProfile = {
  id: string; name: string; exe: string; family: "chromium" | "firefox" | "custom";
  profile?: string | null; args_template?: string | null;
};
export type RunArgs = {
  settings: PlanSettings; target: number; start: number; order: string; max: number;
  skip_hours: number; delay_start: number; browser: BrowserProfile | null; script: string | null;
  groups: string[];
};
export type Preview = { n: number; batches: number; secs: number; manual: number };

export type RunEvent =
  | { type: "started"; total: number }
  | { type: "opened"; title: string; url: string; group: string; pos: number; total: number; opened: number; batch_no: number; batches: number; in_batch: number; batch_len: number; since_break: number }
  | { type: "wait"; secs: number; kind: "start" | "delay" | "batch" | "restart" }
  | { type: "alert"; at: number }
  | { type: "break"; opened: number }
  | { type: "finish"; opened: number; loops: number }
  | { type: "stopped"; opened: number; resume_from: number }
  | { type: "error"; msg: string }
  | { type: "schedule"; state: string }
  | { type: "log"; msg: string };

export type BulkOps = {
  league: string; status: string; scale: number; scale_stats: boolean; scale_eq: boolean;
  drop_off: boolean; fmt: "keep" | "q" | "gz";
};
export type BulkItem = { id: string; title: string; kind: Kind; changes: string[]; new_url: string; skip: string };
export type BulkPreview = { summary: { scope: number; will_change: number; skipped: number }; items: BulkItem[] };

export interface BRange { min: number | null; max: number | null }
export interface BFilt { id: string; min: number | null; max: number | null; weight: number | null; option: unknown; disabled: boolean }
export interface BGroup { type: "and" | "not" | "count" | "weight"; min: number | null; disabled: boolean; filters: BFilt[] }
export interface BuilderState {
  league: string; status: string; fmt: string; category: string; custom_category: string; rarity: string;
  name: string; type: string; ilvl: BRange; qual: BRange; req_lvl: BRange; eq: Record<string, BRange>;
  price: BRange; price_cur: string; indexed: string; corrupted: string; identified: string; sort: string;
  groups: BGroup[]; extra: Record<string, unknown>; extra_query: Record<string, unknown>;
}
export interface StatEntry { id: string; text: string; type: string; group: string }
export interface Built { url: string; query: unknown; len: number }

export type PriceDelta =
  | { kind: "no_previous" } | { kind: "same" } | { kind: "currency_differs" }
  | { kind: "up"; diff: number; pct: number } | { kind: "down"; diff: number; pct: number };
export interface WatchOutcome {
  page_avg: { amount: number; currency: string } | null;
  baseline: { amount: number; currency: string } | null;
  samples: number;
  alerts: { id: string; amount: number; currency: string }[];
  new_items: number; first_round: boolean; close: boolean;
  converted?: boolean; prev_rate?: number | null;
}
export interface WatchCfg { drop_pct: number; days: number; auto_close: boolean }
export interface PriceReport {
  id: string; title: string; group: string; url: string;
  prices: { amount: number; currency: string }[];
  previous: string; saved: boolean; delta: PriceDelta | null; at: number; watch: WatchOutcome | null;
  divine?: (number | null)[]; low?: boolean[]; converted?: boolean;
  split?: { own_pct: number; rate_pct: number; net_pct: number } | null;
}
export interface BridgeInfo { port: number; token: string; connected: boolean; seen: number; expected: number; ext_version: string; last_reject: string }

export type Role = "req" | "wt" | "cnt" | "not" | "off";
export interface StatRef { id: string; role: Role; weight: number | null; min: number | null; max: number | null; group_min: number | null }
export interface Breakdown { stats: StatRef[]; category: string; base_type: string; eq: { key: string; min: number | null; max: number | null }[] }

export interface MLeague { name: string; kind: "season" | "permanent" | string; archived: boolean }
export interface MCategory { id: string; label: string; archived: boolean }
export interface MTag { name: string; color: string; archived: boolean }
export interface MAlias { id: string; short: string }
export interface StatsCfg { auto: boolean; days: number }
export interface Master { leagues: MLeague[]; default_league: string; categories: MCategory[]; tags: MTag[]; aliases: MAlias[]; stats: StatsCfg; rates: RatesCfg }
export interface StatsDiff { at: number; added: number; removed: string[]; changed: { id: string; old: string; new: string }[] }
export interface StatsStatus { fetched_at: number; count: number; auto: boolean; days: number; due: boolean; diff: StatsDiff | null }
export interface StatsAuto { refreshed: boolean; error: string; status: StatsStatus }

export interface RatesCfg { auto: boolean; hours: number; league: string; unit: string; warn_stale: boolean; stale_hours: number }
export interface Rate { id: string; name: string; category: string; pv: number; volume: number; spark: (number | null)[] }
export interface Rates { league: string; fetched_at: number; items: Rate[] }
export interface RatesView { rates: Rates; cfg: RatesCfg; league: string; due: boolean }
export interface RatesAuto { refreshed: boolean; error: string; view: RatesView }

export interface AutoOpts { levels: number; build: "guess" | "keep_group"; only_ungrouped: boolean }
export interface AutoProposal { id: string; title: string; old: string; new: string; why: string; skip: string }
export interface AutoPreview { summary: { total: number; will_move: number; skipped: number; groups: [string, number][]; skips: [string, number][] }; items: AutoProposal[] }

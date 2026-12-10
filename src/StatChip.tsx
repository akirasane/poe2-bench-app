import type { Role, StatRef } from "./types";

const BASE = "px-2 py-0.5 text-xs text-left border cursor-pointer transition-colors";
const TONE: Record<Role, string> = {
  req: "border-accent bg-accent/10 text-bone",
  wt: "border-bone/25 text-bone",
  cnt: "border-dashed border-bone/25 text-bone",
  not: "border-danger/60 text-danger",
  off: "border-bone/20 text-mute line-through",
};

export const ROLE_LABEL: Record<Role, string> = { req: "ต้องมี", wt: "ถ่วงน้ำหนัก", cnt: "อย่างน้อย 1", not: "ห้ามมี", off: "ปิดอยู่" };

/** One stat of a link. `hit` = it is in the active include filter. Click adds/removes it from that filter. */
export function StatChip({ s, name, title, hit, onPick, block = false }: {
  s: StatRef; name: string; title?: string; hit: boolean; onPick: (id: string) => void; block?: boolean;
}) {
  const extra = s.role === "wt" && s.weight != null && s.weight !== 1 ? ` ×${s.weight}` : "";
  return (
    <button type="button" title={title ?? `${ROLE_LABEL[s.role]} · คลิกเพื่อกรอง`} onClick={() => onPick(s.id)}
      className={`${BASE} ${hit ? "bg-accent border-accent text-ink" : TONE[s.role]} ${block ? "w-full" : ""}`}>
      {name}{extra}
    </button>
  );
}

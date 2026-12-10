import { useEffect, useRef, useState, type ReactNode } from "react";

/** Shared class names (defined in App.css @layer components). */
export const ctl = "ctl";
export const btn = "btn";
export const btnPrimary = "btn btn-primary";
export const btnDanger = "btn btn-danger";
export const btnSm = "btn btn-sm";

export function Panel({ title, hint, actions, children, className = "" }: {
  title?: ReactNode; hint?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <div className={`panel p-4 flex flex-col gap-3 ${className}`}>
      {(title || actions) && (
        <div className="flex items-center gap-3">
          {title && <h2 className="font-display text-lg leading-normal tracking-[.03em] uppercase">{title}</h2>}
          {hint && <span className="text-xs text-mute">{hint}</span>}
          {actions && <div className="ml-auto flex gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

export function Field({ label, children, className = "" }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`flex flex-col gap-1.5 ${className}`}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

export function Stats({ items }: { items: [string, ReactNode][] }) {
  return (
    <div className="grid grid-cols-4 gap-px bg-bone/15 border border-bone/15">
      {items.map(([k, v]) => (
        <div key={k} className="bg-panel px-4 py-3">
          <div className="label">{k}</div>
          <div className="font-display text-[32px] text-accent leading-[1.2]">{v}</div>
        </div>
      ))}
    </div>
  );
}

export function Pager({ cur, pages, set }: { cur: number; pages: number; set: (n: number) => void }) {
  return (
    <div className="flex items-center justify-center gap-3 font-mono text-xs">
      <button className={btnSm} disabled={cur <= 1} onClick={() => set(cur - 1)}>ก่อนหน้า</button>
      <span>หน้า {cur} / {pages}</span>
      <button className={btnSm} disabled={cur >= pages} onClick={() => set(cur + 1)}>ถัดไป</button>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <li className="py-10 text-center text-mute list-none">{children}</li>;
}

export function Status({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "accent" | "danger" }) {
  const c = tone === "danger" ? "text-danger" : tone === "accent" ? "text-accent" : "text-bone/80";
  return <p role="status" className={`font-mono text-xs min-h-4 ${c}`}>{children}</p>;
}

/** Two-click guard for destructive buttons: first click arms for 3 s, second confirms. */
export function useArm(): [boolean, () => boolean] {
  const [armed, setArmed] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  return [armed, () => {
    if (armed) { clearTimeout(t.current); setArmed(false); return true; }
    setArmed(true);
    t.current = setTimeout(() => setArmed(false), 3000);
    return false;
  }];
}

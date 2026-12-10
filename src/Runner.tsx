import BridgePanel from "./BridgePanel";
import ExtensionInstall from "./ExtensionInstall";
import LastTab from "./LastTab";
import RunScope, { type Preset } from "./RunScope";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { api } from "./api";
import { initialRun, reduce } from "./runState";
import { beep, startAlarm } from "./sound";
import type { BrowserProfile, PlanSettings, Preview, RunArgs, RunEvent } from "./types";

import { btn, btnDanger, btnPrimary, ctl, Field, Panel } from "./ui";

type Form = PlanSettings & {
  target: number; start: number; order: string; max: number; skip_hours: number; delay_start: number;
  volume: number; browserId: string; customExe: string; customArgs: string; profile: string;
  groups: string[]; presets: Preset[];
  schedTime: string; schedRepeat: boolean; strategy: "builtin" | "script"; script: string;
};
const defaults: Form = {
  delay: 10, rand: 5, bs: 20, ps: 60, brk: 100, alert: 40, shuffle: 0,
  target: 0, start: 1, order: "library", max: 0, skip_hours: 0, delay_start: 5,
  groups: [], presets: [], volume: 30, browserId: "default", customExe: "", customArgs: "{url}", profile: "", schedTime: "", schedRepeat: false, strategy: "builtin", script: "",
};

export function fmtDur(sec: number) {
  const s = Math.round(sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h} ชม. ${m} น.` : m ? `${m} น. ${s % 60} วิ` : `${s} วิ`;
}

export default function Runner() {
  const [f, setF] = useState<Form>(defaults);
  const [loaded, setLoaded] = useState(false);
  const [browsers, setBrowsers] = useState<BrowserProfile[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [run, dispatch] = useReducer((s: typeof initialRun, a: { e: RunEvent; now: number }) => reduce(s, a.e, a.now), initialRun);
  const [now, setNow] = useState(Date.now());
  const [msg, setMsg] = useState("");
  const mute = useRef<(() => void) | null>(null);
  const [alarm, setAlarm] = useState(false);
  const [templates, setTemplates] = useState<[string, string][]>([]);
  const [scriptMsg, setScriptMsg] = useState("");
  const volRef = useRef(f.volume);
  volRef.current = f.volume;

  // load settings + browsers once
  useEffect(() => {
    api.settingsGet().then((v) => { if (v && typeof v === "object") setF({ ...defaults, ...(v as Partial<Form>) }); setLoaded(true); });
    api.browsers().then(setBrowsers);
    api.scriptTemplates().then(setTemplates);
  }, []);
  // persist settings
  useEffect(() => { if (loaded) void api.settingsSave(f); }, [f, loaded]);
  // runner events
  useEffect(() => {
    const un = listen<RunEvent>("runner", (ev) => {
      const e = ev.payload, t = Date.now();
      dispatch({ e, now: t });
      if (e.type === "alert") beep(volRef.current / 100);
      if (e.type === "break" || e.type === "finish") { mute.current?.(); mute.current = startAlarm(volRef.current / 100); setAlarm(true); }
    });
    return () => { void un.then((u) => u()); mute.current?.(); };
  }, []);
  // countdown ticker
  useEffect(() => {
    if (!run.waitUntil) return;
    const iv = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(iv);
  }, [run.waitUntil]);

  const browser: BrowserProfile | null = useMemo(() => {
    if (f.browserId === "default") return null;
    if (f.browserId === "custom")
      return { id: "custom", name: "Custom", exe: f.customExe, family: "custom", args_template: f.customArgs, profile: null };
    const b = browsers.find((x) => x.id === f.browserId);
    return b ? { ...b, profile: f.profile || null } : null;
  }, [f, browsers]);

  const args = (start = f.start): RunArgs => ({
    settings: { delay: f.delay, rand: f.rand, bs: f.bs, ps: f.ps, brk: f.brk, alert: f.alert, shuffle: f.shuffle },
    target: f.target, start, order: f.order, max: f.max, skip_hours: f.skip_hours, delay_start: f.delay_start, browser,
    script: f.strategy === "script" ? f.script : null,
    groups: f.groups,
  });

  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => api.runPreview(args(1)).then(setPreview).catch(() => setPreview(null)), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f, loaded, browsers]);

  const num = (k: keyof Form, label: string, step = 1) => (
    <Field label={label}>
      <input type="number" step={step} className={`${ctl} font-mono`} value={f[k] as number} aria-label={label}
        disabled={run.phase === "running" || run.phase === "break"}
        onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} />
    </Field>
  );

  const busy = run.phase === "running" || run.phase === "break";
  const go = (start: number) => { setMsg(""); mute.current?.(); setAlarm(false); api.runStart(args(start)).catch((e) => setMsg(String(e))); };
  const stopAlarm = () => { mute.current?.(); mute.current = null; setAlarm(false); };
  const left = run.waitUntil ? Math.max(0, (run.waitUntil - now) / 1000) : 0;
  const pct = run.total ? Math.min(100, Math.round(((f.target > 0 ? run.opened / f.target : run.pos / run.total)) * 100)) : 0;
  const status =
    run.phase === "idle" ? "พร้อม" :
    run.phase === "break" ? `🛑 หยุดพัก ครบ ${f.brk} tabs (รวม ${run.opened})` :
    run.phase === "finished" ? `✅ เสร็จแล้ว เปิด ${run.opened} tabs (วน ${run.loops} รอบ)` :
    run.phase === "stopped" ? `⏹ หยุด เปิดแล้ว ${run.opened} tabs · เริ่มต่อที่ #${run.resumeFrom}` :
    run.waitKind === "start" ? "⏳ รอเริ่ม…" :
    `เปิด #${run.pos}/${run.total} (รวม ${run.opened}) ชุด ${run.batchNo}/${run.batches} (${run.inBatch}/${run.batchLen})`;

  const running = busy && run.phase === "running";
  const tone = run.phase === "break" ? "text-accent" : run.phase === "finished" ? "text-ok" : run.phase === "stopped" ? "text-danger" : "text-bone";

  return (
    <section className="flex flex-col gap-5">
      {/* Control bar: primary actions + live status first */}
      <Panel className="sticky top-0 z-10">
        <div className="flex flex-wrap gap-2 items-center">
          <button className={btnPrimary} disabled={busy} onClick={() => go(f.start)}>▶ Start</button>
          {run.phase === "stopped" && <button className={btnPrimary} onClick={() => go(run.resumeFrom)}>▶ เริ่มต่อที่ #{run.resumeFrom}</button>}
          <button className={btnDanger} disabled={!busy} onClick={() => api.runStop()}>⏹ Stop</button>
          {run.phase === "break" && <button className={btnPrimary} onClick={() => { stopAlarm(); api.runContinue(); }}>▶ ทำต่อ</button>}
          {alarm && <button className={btn} onClick={stopAlarm}>🔇 ปิดเสียง</button>}
          <div className="ml-auto flex items-center gap-2" role="group" aria-label="ตั้งเวลา">
            <span className="label">ตั้งเวลา</span>
            <input type="time" className={`${ctl} font-mono`} value={f.schedTime} onChange={(e) => setF({ ...f, schedTime: e.target.value })} aria-label="เวลาเริ่ม" />
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={f.schedRepeat} onChange={(e) => setF({ ...f, schedRepeat: e.target.checked })} aria-label="ทุกวัน" /> ทุกวัน</label>
            <button className={btn} disabled={!f.schedTime} onClick={() => api.scheduleSet(f.schedTime, f.schedRepeat, args()).catch((e) => setMsg(String(e)))}>ตั้งเวลา</button>
            <button className={btn} onClick={() => api.scheduleCancel()}>ยกเลิก</button>
          </div>
        </div>
        {run.sched && <p className="font-mono text-xs text-accent">{run.sched}</p>}
        {(msg || run.error) && <p role="alert" className="font-mono text-xs text-danger">{msg || run.error}</p>}
        <div className="flex items-baseline gap-4 flex-wrap">
          <div className={`font-mono text-sm ${tone}`} role="status">{status}</div>
          {left > 0 && <div className="font-display text-3xl text-accent leading-none">{run.waitKind === "batch" ? "⏳ พักชุด" : "⏱"} {left.toFixed(1)}s</div>}
          {run.alert && <div className="text-accent font-mono text-xs">🔔 ครบ {f.alert} tabs แล้ว</div>}
        </div>
        {run.title && <div className="truncate text-bone/80">{run.title}</div>}
        <div className="h-1.5 bg-bone/15"><div className={`h-1.5 ${running ? "bg-accent" : "bg-accent/70"} transition-[width]`} style={{ width: `${pct}%` }} /></div>
      </Panel>

      <Panel title="Scope" hint="เลือกกลุ่มใหญ่หรือกลุ่มย่อย · ไม่เลือก = รันทุกลิงก์ที่เปิดใช้งาน · ใช้กับตั้งเวลาด้วย">
        <RunScope groups={f.groups} onChange={(groups) => setF({ ...f, groups })} presets={f.presets} onPresets={(presets) => setF({ ...f, presets })} disabled={busy} />
      </Panel>

      <LastTab />

      <div className="grid xl:grid-cols-2 gap-5 items-start">
        <Panel title="เบราว์เซอร์" hint="แอปรู้แค่ว่าส่งคำสั่งเปิดแล้ว ยืนยัน/ปิด tab ต้องใช้ extension (Browser bridge ด้านล่าง)">
          <div className="grid grid-cols-2 gap-3 items-end">
            <Field label="เบราว์เซอร์" className="col-span-2">
              <select className={ctl} value={f.browserId} onChange={(e) => setF({ ...f, browserId: e.target.value })} aria-label="เบราว์เซอร์" disabled={busy}>
                <option value="default">เบราว์เซอร์เริ่มต้นของ Windows</option>
                {browsers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                <option value="custom">อื่นๆ (กำหนดเอง)</option>
              </select>
            </Field>
            {f.browserId !== "default" && f.browserId !== "custom" && (
              <Field label="Profile (ไม่บังคับ)" className="col-span-2">
                <input className={ctl} value={f.profile} onChange={(e) => setF({ ...f, profile: e.target.value })} aria-label="Profile" placeholder="เช่น Profile 1" />
              </Field>
            )}
            {f.browserId === "custom" && (<>
              <Field label="ไฟล์ .exe" className="col-span-2">
                <input className={ctl} value={f.customExe} onChange={(e) => setF({ ...f, customExe: e.target.value })} aria-label="ไฟล์ exe" placeholder="C:\path\browser.exe" />
              </Field>
              <Field label={<>Arguments (ต้องมี {"{url}"})</>} className="col-span-2">
                <input className={ctl} value={f.customArgs} onChange={(e) => setF({ ...f, customArgs: e.target.value })} aria-label="Arguments" />
              </Field>
            </>)}
            <button className={btn} onClick={() => api.testOpen(browser).then(() => setMsg("ส่งคำสั่งเปิดหน้าทดสอบแล้ว")).catch((e) => setMsg(String(e)))}>ทดสอบเปิด</button>
          </div>
        </Panel>

        <Panel title="กลยุทธ์">
          <div className="grid grid-cols-2 gap-px bg-bone/15 border border-bone/15">
            {([["builtin", "Built-in", "ตั้งค่าด้านล่าง"], ["script", "สคริปต์ Rune", "ขั้นสูง"]] as const).map(([k, t, d]) => (
              <label key={k} className={`p-3 cursor-pointer flex items-start gap-3 ${f.strategy === k ? "bg-accent/10" : "bg-panel hover:bg-raise"}`}>
                <input type="radio" name="strategy" className="mt-0.5" checked={f.strategy === k} disabled={busy} onChange={() => setF({ ...f, strategy: k })} aria-label={k === "builtin" ? "built-in" : "สคริปต์"} />
                <span><b className="block">{t}</b><span className="text-xs text-mute">{d}</span></span>
              </label>
            ))}
          </div>
          {f.strategy === "script" && (<>
            <div className="flex gap-2 items-center flex-wrap">
              <select className={ctl} value="" aria-label="เทมเพลต" disabled={busy}
                onChange={(e) => { const t = templates.find(([n]) => n === e.target.value); if (t) { setF({ ...f, script: t[1] }); setScriptMsg(""); } }}>
                <option value="">โหลดเทมเพลต…</option>
                {templates.map(([n]) => <option key={n} value={n}>{n}</option>)}
              </select>
              <button className={btn} onClick={() => api.scriptCheck(f.script).then(() => setScriptMsg("✓ สคริปต์ถูกต้อง")).catch((e) => setScriptMsg(String(e)))}>ตรวจสคริปต์</button>
            </div>
            <textarea className={`${ctl} h-72 font-mono text-xs w-full`} spellCheck={false} aria-label="เนื้อหาสคริปต์" value={f.script} disabled={busy}
              onChange={(e) => { setF({ ...f, script: e.target.value }); setScriptMsg(""); }} placeholder="pub fn main() { ... }" />
            {scriptMsg && <pre className="font-mono text-xs text-accent whitespace-pre-wrap" role="status">{scriptMsg}</pre>}
            <p className="text-xs text-mute">ฟังก์ชัน: links() count() open(l) sleep(วิ) rand(a,b) wait_user(ข้อความ) alarm(ข้อความ) log(ข้อความ) · เขียน pub fn main() ไม่ต้อง .await · เว้นระยะเปิดอย่างน้อย 1 วิ<br />โหมดสคริปต์ใช้ลำดับ/จำนวน/ข้ามที่เปิดภายใน/เริ่มที่ # จากช่องด้านล่าง ส่วนดีเลย์/ชุด/พักเอง ให้เขียนในสคริปต์</p>
          </>)}
        </Panel>
      </div>

      <Panel title="ตั้งค่าการเปิด" actions={
        <span className="font-mono text-xs text-accent" data-testid="preview">
          {preview ? `${preview.n} ลิงก์ · ${preview.batches} ชุด · ~${fmtDur(preview.secs)} · พักเอง ~${preview.manual} ครั้ง` : "—"}
        </span>}>
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3">
          {num("delay", "ดีเลย์ (วิ)")}{num("rand", "สุ่มเพิ่ม (วิ)", 0.5)}{num("bs", "ขนาดชุด")}
          {num("ps", "พักระหว่างชุด (วิ)")}{num("brk", "พักเองทุก (tab)")}{num("alert", "แจ้งเตือนที่ (tab)")}
          {num("shuffle", "สุ่มเรียงทีละ (0=ปิด)")}{num("target", "เป้าหมายรวม (0=ผ่านเดียว)")}{num("start", "เริ่มที่ #")}
          {num("max", "จำกัดจำนวน (0=ไม่จำกัด)")}{num("skip_hours", "ข้ามที่เปิดภายใน (ชม.)", 0.5)}{num("delay_start", "เริ่มหลัง (วิ)")}
          <Field label="เรียงลำดับ">
            <select className={ctl} value={f.order} onChange={(e) => setF({ ...f, order: e.target.value })} aria-label="เรียงลำดับ" disabled={busy}>
              <option value="library">ตาม Library</option><option value="prio">Priority</option><option value="group">กลุ่ม</option>
              <option value="oldest">เช็กนานสุดก่อน</option><option value="random">สุ่ม</option>
            </select>
          </Field>
          {num("volume", "เสียง (0-100)")}
        </div>
      </Panel>

      <Panel title="Log">
        <pre className="bg-ink border border-bone/15 p-3 h-48 overflow-auto font-mono text-xs text-bone/80" aria-label="log">{run.log.join("\n")}</pre>
      </Panel>
      <BridgePanel />
      <ExtensionInstall />
    </section>
  );
}

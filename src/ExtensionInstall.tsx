import { useEffect, useState } from "react";
import { api } from "./api";
import type { BrowserProfile } from "./types";
import { btn, btnPrimary, btnSm, Field, Panel, ctl } from "./ui";

const SUPPORTED = ["chrome", "edge", "opera", "operagx", "brave", "vivaldi", "firefox"];

/** Guided install of the bridge extension: prepare files, open the browser's extensions page, show the steps. */
export default function ExtensionInstall() {
  const [browsers, setBrowsers] = useState<BrowserProfile[]>([]);
  const [id, setId] = useState("");
  const [path, setPath] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    try {
      api.browsers().then((b) => {
        const ok = b.filter((x) => SUPPORTED.includes(x.id));
        setBrowsers(ok);
        setId((cur) => cur || ok[0]?.id || "");
      }).catch(() => {});
    } catch { /* no backend */ }
  }, []);

  const firefox = id === "firefox";

  async function install() {
    setMsg("");
    try {
      setPath(await api.extensionPrepare());
      await api.extensionOpenPage(id);
    } catch (e) { setMsg(String(e)); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(path); setMsg("คัดลอกที่อยู่โฟลเดอร์แล้ว"); }
    catch { setMsg("คัดลอกไม่ได้ ก๊อปจากช่องด้านบนเอง"); }
  }

  return (
    <Panel title="ติดตั้ง extension" hint="ไม่บังคับ · ใช้ยืนยันแท็บที่เปิดและปิดแท็บให้">
      {browsers.length === 0 ? (
        <p className="text-mute">ไม่พบเบราว์เซอร์ที่รองรับในเครื่อง (Chrome, Edge, Opera, Brave, Vivaldi, Firefox)</p>
      ) : (
        <div className="flex gap-2 items-end flex-wrap">
          <Field label="เบราว์เซอร์ที่จะติดตั้ง">
            <select className={ctl} value={id} onChange={(e) => { setId(e.target.value); setMsg(""); }} aria-label="เบราว์เซอร์สำหรับ extension">
              {browsers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
          <button className={btnPrimary} onClick={install} disabled={!id}>เตรียมไฟล์และเปิดหน้า extensions</button>
          {path && <button className={btn} onClick={() => api.extensionReveal().catch((e) => setMsg(String(e)))}>เปิดโฟลเดอร์</button>}
        </div>
      )}
      {path && (
        <ol className="list-decimal pl-5 flex flex-col gap-1.5 text-soft" aria-label="ขั้นตอนติดตั้ง">
          {firefox ? (<>
            <li>หน้า <b>This Firefox</b> เปิดให้แล้ว กด <b>Load Temporary Add-on…</b></li>
            <li>เลือกไฟล์ <code className="font-mono text-xs">manifest.json</code> ในโฟลเดอร์ด้านล่าง</li>
            <li className="text-mute">Firefox ติดตั้งแบบชั่วคราว ต้องทำใหม่ทุกครั้งที่ปิด Firefox</li>
          </>) : (<>
            <li>หน้า extensions เปิดให้แล้ว เปิดสวิตช์ <b>Developer mode</b> (มุมขวาบนหรือแถบซ้าย)</li>
            <li>กด <b>Load unpacked</b> แล้วเลือกโฟลเดอร์ด้านล่าง</li>
          </>)}
          <li>กดไอคอน extension วาง token จากกล่อง Browser bridge ด้านบน แล้ว Save</li>
        </ol>
      )}
      {path && (
        <div className="flex gap-2 items-center">
          <input readOnly className={`${ctl} flex-1 font-mono text-xs`} value={path} aria-label="โฟลเดอร์ extension" />
          <button className={btnSm} onClick={copy}>คัดลอก</button>
        </div>
      )}
      {msg && <p role="status" className="font-mono text-xs text-accent">{msg}</p>}
    </Panel>
  );
}

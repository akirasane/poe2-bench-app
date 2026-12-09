import { useEffect, useState } from "react";
import { api } from "./api";
import type { BridgeInfo } from "./types";
import { btnDanger, Panel } from "./ui";


/** Browser bridge: shows extension link state and closes the tabs the app opened. */
export default function BridgePanel() {
  const [i, setI] = useState<BridgeInfo | null>(null);
  const [msg, setMsg] = useState("");
  const [armed, setArmed] = useState(false); // two-click, no confirm()
  useEffect(() => {
    const poll = () => api.bridgeInfo().then(setI).catch(() => {});
    poll();
    const t = setInterval(poll, 2000);
    return () => clearInterval(t);
  }, []);
  if (!i) return null;
  async function close() {
    if (!armed) { setArmed(true); return; }
    setArmed(false);
    try { await api.bridgeCloseAll(); setMsg("สั่งปิดแท็บแล้ว"); } catch (e) { setMsg(String(e)); }
  }
  return (
    <Panel title="Browser bridge">
      <p className="text-sm">
        สถานะ: <b className={i.connected ? "text-ok" : "text-mute"}>{i.connected ? "เชื่อมต่อแล้ว" : "ยังไม่เชื่อมต่อ"}</b>
        {i.connected && ` · แท็บที่ยืนยันแล้ว ${i.seen}/${i.expected}`}
      </p>
      {!i.connected && i.last_reject && (
        <p role="alert" className="text-sm text-danger border-l-2 border-danger pl-3">
          มีเบราว์เซอร์พยายามเชื่อมต่อแต่ถูกปฏิเสธ: <span className="font-mono">{i.last_reject}</span> · ถ้าเป็น token ให้คัดลอกจากด้านล่างไปวางใน extension อีกครั้ง
        </p>
      )}
      {i.connected && !i.ext_version && (
        <p role="alert" className="text-sm text-danger border-l-2 border-danger pl-3">
          extension ที่เชื่อมต่ออยู่เป็นเวอร์ชันเก่า จึงยังอ่านราคาไม่ได้ · เปิดหน้า extensions ของเบราว์เซอร์ แล้วกดรีโหลด (ปุ่มลูกศรวน) ที่ PoE2 Bench Bridge
        </p>
      )}
      <p className="text-xs font-mono text-mute break-all">token: {i.token} (ใส่ใน extension ครั้งเดียว — ดู extension/README.md)</p>
      <div className="flex gap-2 items-center">
        <button className={btnDanger} disabled={!i.connected} onClick={close}>{armed ? "กดอีกครั้งเพื่อปิดแท็บทั้งหมด" : "ปิดแท็บที่แอปเปิด"}</button>
        {msg && <span className="text-sm text-soft">{msg}</span>}
      </div>
    </Panel>
  );
}

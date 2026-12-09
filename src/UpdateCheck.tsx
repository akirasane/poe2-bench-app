import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { useCallback, useEffect, useState } from "react";
import { btnSm } from "./ui";

type State =
  | { s: "idle" }
  | { s: "checking" }
  | { s: "latest" }
  | { s: "found"; u: Update }
  | { s: "installing"; pct: number }
  | { s: "error"; msg: string };

/** Sidebar footer: current version, update check on start, manual check, download + restart. */
export default function UpdateCheck() {
  const [ver, setVer] = useState("");
  const [st, setSt] = useState<State>({ s: "idle" });

  const run = useCallback(async (quiet: boolean) => {
    setSt({ s: "checking" });
    try {
      const u = await check();
      setSt(u ? { s: "found", u } : quiet ? { s: "idle" } : { s: "latest" });
    } catch (e) {
      setSt(quiet ? { s: "idle" } : { s: "error", msg: String(e) });
    }
  }, []);

  useEffect(() => {
    getVersion().then(setVer).catch(() => {});
    void run(true); // silent check at startup
  }, [run]);

  async function install(u: Update) {
    let total = 0, got = 0;
    setSt({ s: "installing", pct: 0 });
    try {
      await u.downloadAndInstall((e) => {
        if (e.event === "Started") total = e.data.contentLength ?? 0;
        if (e.event === "Progress") { got += e.data.chunkLength; setSt({ s: "installing", pct: total ? Math.round((got / total) * 100) : 0 }); }
      });
      await relaunch();
    } catch (e) {
      setSt({ s: "error", msg: String(e) });
    }
  }

  return (
    <div className="px-5 py-4 border-t border-bone/15 flex flex-col gap-2 text-[11px] font-mono text-mute">
      <div>เวอร์ชัน {ver || "—"}</div>
      {st.s === "found" && (
        <>
          <div className="text-accent">มีเวอร์ชันใหม่ {st.u.version}</div>
          <button className={`${btnSm} btn-primary`} onClick={() => install(st.u)}>อัปเดตและรีสตาร์ต</button>
        </>
      )}
      {st.s === "installing" && <div className="text-accent" role="status">กำลังดาวน์โหลด {st.pct}%</div>}
      {st.s === "latest" && <div role="status">เป็นเวอร์ชันล่าสุดแล้ว</div>}
      {st.s === "error" && <div className="text-danger break-words" role="alert">ตรวจอัปเดตไม่ได้: {st.msg}</div>}
      {(st.s === "idle" || st.s === "latest" || st.s === "error") && (
        <button className={btnSm} onClick={() => run(false)}>ตรวจสอบอัปเดต</button>
      )}
      {st.s === "checking" && <div role="status">กำลังตรวจสอบ…</div>}
    </div>
  );
}

const ext = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
ext.storage.local.get("token").then(({ token }) => { if (token) $("t").value = token; });
$("s").onclick = async () => {
  await ext.storage.local.set({ token: $("t").value.trim() });
  $("m").textContent = "บันทึกแล้ว";
};

async function refresh() {
  try {
    const r = await ext.runtime.sendMessage({ type: "status" });
    $("st").textContent = r ? `สถานะ: ${r.status} · extension ${r.version}` : "สถานะ: ไม่มีคำตอบจาก background";
  } catch { $("st").textContent = "สถานะ: background ไม่ทำงาน (ลองรีโหลด extension)"; }
}
refresh();
setInterval(refresh, 1000);

const ext = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
ext.storage.local.get("token").then(({ token }) => { if (token) $("t").value = token; });
$("s").onclick = async () => {
  await ext.storage.local.set({ token: $("t").value.trim() });
  $("m").textContent = "บันทึกแล้ว";
};

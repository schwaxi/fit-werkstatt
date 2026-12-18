// Verbindung zur Browser-Erweiterung "FIT-Werkstatt Garmin-Link" (Ordner extension/).
// Eine normale Webseite darf Garmin Connect nicht abfragen; die Erweiterung darf es mit deiner Anmeldung.
let n = 0;
function ask(msg, timeout) {
  return new Promise((resolve) => {
    const rid = "r" + ++n + Date.now();
    const on = (e) => {
      if (e.source !== window || e.data?.fitw !== "res" || e.data.rid !== rid) return;
      window.removeEventListener("message", on); clearTimeout(to); resolve(e.data);
    };
    const to = setTimeout(() => { window.removeEventListener("message", on); resolve({ ok: false, error: "timeout" }); }, timeout);
    window.addEventListener("message", on);
    window.postMessage({ fitw: "req", rid, ...msg }, "*");
  });
}
/** true, wenn die Erweiterung installiert ist. */
export async function hasExtension() {
  if (document.documentElement.dataset.fitwExt) return true;
  return (await ask({ op: "ping" }, 600)).ok === true;
}
/** Aktivitaetsnummer aus Link oder Zahl, sonst null. */
export function activityId(text) {
  const s = String(text).trim();
  const m = s.match(/activity\/(\d{5,15})/) ?? s.match(/^(\d{5,15})$/);
  return m ? m[1] : null;
}
/** Aktivitaetsdetails (JSON) ueber die Erweiterung holen. */
export const fetchDetails = (id) => ask({ op: "details", id }, 60000);

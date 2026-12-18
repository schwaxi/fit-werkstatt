// Bruecke zwischen der FIT-Werkstatt-Seite und dem Hintergrund der Erweiterung.
// Die Seite fragt per window.postMessage, die Antwort kommt auf demselben Weg zurueck.
window.addEventListener("message", (e) => {
  if (e.source !== window || !e.data || e.data.fitw !== "req") return;
  const { op, id, rid } = e.data;
  if (op === "ping") { window.postMessage({ fitw: "res", rid, ok: true, version: chrome.runtime.getManifest().version }, "*"); return; }
  if ((op !== "details" && op !== "fit") || !/^\d{5,15}$/.test(String(id))) return;
  chrome.runtime.sendMessage({ op, id: String(id) }, (r) => {
    const err = chrome.runtime.lastError;
    window.postMessage({ fitw: "res", rid, ...(err ? { ok: false, error: err.message } : r) }, "*");
  });
});
document.documentElement.dataset.fitwExt = chrome.runtime.getManifest().version;

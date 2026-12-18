// Holt die Aktivitaetsdetails in einem Garmin-Connect-Tab, damit die bestehende Anmeldung gilt.
// Es wird nur dieser eine Abruf gemacht (nur Ziffern als Aktivitaetsnummer); nichts wird gespeichert.
const GC = "https://connect.garmin.com/";

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.op !== "details" || !/^\d{5,15}$/.test(msg.id)) return;
  details(msg.id).then(reply, (e) => reply({ ok: false, error: String(e?.message ?? e) }));
  return true; // Antwort kommt asynchron
});

async function details(id) {
  let [tab] = await chrome.tabs.query({ url: GC + "*" });
  let created = false;
  if (!tab) {
    tab = await chrome.tabs.create({ url: GC + "modern/", active: false });
    created = true;
    await loaded(tab.id);
  }
  try {
    const t = await chrome.tabs.get(tab.id);
    if (!t.url?.startsWith(GC)) return { ok: false, error: "login" };
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: fetchInPage, args: [id] });
    return res?.result ?? { ok: false, error: "no-result" };
  } finally {
    if (created) chrome.tabs.remove(tab.id).catch(() => {});
  }
}

function loaded(tabId) {
  return new Promise((resolve) => {
    const done = () => { chrome.tabs.onUpdated.removeListener(on); clearTimeout(to); setTimeout(resolve, 1500); };
    const on = (id, info) => { if (id === tabId && info.status === "complete") done(); };
    const to = setTimeout(done, 20000);
    chrome.tabs.onUpdated.addListener(on);
  });
}

// Laeuft IN der Garmin-Connect-Seite (eigene Funktion, keine Variablen von aussen).
async function fetchInPage(id) {
  const q = `activity-service/activity/${id}/details?maxChartSize=100000&maxPolylineSize=100000&maxHeatMapSize=2000`;
  const csrf = document.querySelector('meta[name="csrf-token"]')?.content;
  let bearer = null;
  try { const tk = JSON.parse(localStorage.getItem("token") ?? "null"); bearer = tk?.access_token ?? null; } catch {}
  const tries = [
    ["/gc-api/" + q, csrf ? { "connect-csrf-token": csrf } : {}],
    ["/modern/proxy/" + q, { NK: "NT", "DI-Backend": "connectapi.garmin.com", ...(bearer ? { Authorization: "Bearer " + bearer } : {}) }],
  ];
  if (bearer) tries.push(["https://connectapi.garmin.com/" + q, { Authorization: "Bearer " + bearer }]);
  let last = "";
  for (const [url, headers] of tries) {
    try {
      const r = await fetch(url, { headers: { Accept: "application/json", ...headers }, credentials: "include" });
      if (r.status === 401 || r.status === 403) { last = "login"; continue; }
      if (r.status === 404) { last = "not-found"; continue; }
      if (!r.ok) { last = "http-" + r.status; continue; }
      const json = await r.json();
      if (json?.metricDescriptors) return { ok: true, json, via: url.split("/")[1] || url };
      last = "unknown-format";
    } catch (e) { last = String(e?.message ?? e); }
  }
  return { ok: false, error: last || "failed" };
}

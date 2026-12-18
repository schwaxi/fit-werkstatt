// Holt die Aktivitaetsdetails von Garmin Connect mit deiner bestehenden Anmeldung (Cookies).
// Es wird nur dieser eine Abruf gemacht (nur Ziffern als Aktivitaetsnummer); nichts wird gespeichert.
const GC = "https://connect.garmin.com";
const Q = (id) => `activity-service/activity/${id}/details?maxChartSize=100000&maxPolylineSize=100000&maxHeatMapSize=2000`;

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.op !== "details" || !/^\d{5,15}$/.test(msg.id)) return;
  details(msg.id).then(reply, (e) => reply({ ok: false, error: String(e?.message ?? e) }));
  return true; // Antwort kommt asynchron
});

async function details(id) {
  const log = [];
  // 1) Direkt aus der Erweiterung (kein Tab noetig)
  const direct = await directFetch(id, log);
  if (direct.ok) return direct;
  // 2) Rueckfall: in einem offenen Garmin-Connect-Tab abrufen
  try {
    const tabs = await chrome.tabs.query({ url: GC + "/*" });
    for (const tab of tabs) {
      try {
        const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: fetchInPage, args: [id] });
        if (res?.result?.ok) return res.result;
        log.push("tab:" + (res?.result?.error ?? "leer"));
      } catch (e) { log.push("tab:" + String(e?.message ?? e).slice(0, 60)); }
    }
  } catch (e) { log.push("tabs:" + String(e?.message ?? e).slice(0, 60)); }
  const login = log.some((l) => /login|401|403/.test(l));
  const nf = log.some((l) => /404/.test(l));
  return { ok: false, error: login ? "login" : nf ? "not-found" : log.join(" | ") || "failed" };
}

async function directFetch(id, log) {
  let csrf = null;
  try {
    for (const page of ["/app/", "/modern/"]) {
      const r = await fetch(GC + page, { credentials: "include" });
      if (!r.url.startsWith(GC)) { log.push("seite:login"); return { ok: false }; }
      const html = await r.text();
      csrf = html.match(/<meta[^>]+name="csrf-token"[^>]+content="([^"]+)"/)?.[1] ?? html.match(/content="([^"]+)"[^>]+name="csrf-token"/)?.[1] ?? null;
      if (csrf) break;
    }
  } catch (e) { log.push("seite:" + String(e?.message ?? e).slice(0, 60)); }
  if (!csrf) log.push("csrf:keins");
  const tries = [
    [GC + "/gc-api/" + Q(id), csrf ? { "connect-csrf-token": csrf } : {}],
    [GC + "/modern/proxy/" + Q(id), { NK: "NT", "DI-Backend": "connectapi.garmin.com" }],
  ];
  for (const [url, headers] of tries) {
    try {
      const r = await fetch(url, { headers: { Accept: "application/json", ...headers }, credentials: "include" });
      const tag = url.includes("gc-api") ? "gc-api" : "proxy";
      if (!r.ok) { log.push(`${tag}:${r.status}`); continue; }
      const json = await r.json().catch(() => null);
      if (json?.metricDescriptors) return { ok: true, json, via: tag };
      log.push(`${tag}:format`);
    } catch (e) { log.push("direkt:" + String(e?.message ?? e).slice(0, 60)); }
  }
  return { ok: false };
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
      if (!r.ok) { last = String(r.status); continue; }
      const json = await r.json();
      if (json?.metricDescriptors) return { ok: true, json, via: "tab" };
      last = "format";
    } catch (e) { last = String(e?.message ?? e); }
  }
  return { ok: false, error: last || "failed" };
}

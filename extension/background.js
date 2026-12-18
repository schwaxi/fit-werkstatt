// Holt Daten einer Garmin-Connect-Aktivitaet mit deiner bestehenden Anmeldung (Cookies):
//  - "details": Aktivitaetsdetails (JSON), auch fuer sichtbare Aktivitaeten anderer
//  - "fit":     Original-Datei (ZIP mit FIT), nur fuer eigene Aktivitaeten
// Nur diese zwei Abrufe, nur Ziffern als Aktivitaetsnummer; nichts wird gespeichert.
const GC = "https://connect.garmin.com";
const PATH = {
  details: (id) => `activity-service/activity/${id}/details?maxChartSize=100000&maxPolylineSize=100000&maxHeatMapSize=2000`,
  fit: (id) => `download-service/files/activity/${id}`,
};

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!PATH[msg?.op] || !/^\d{5,15}$/.test(msg.id)) return;
  get(msg.op, msg.id).then(reply, (e) => reply({ ok: false, error: String(e?.message ?? e) }));
  return true; // Antwort kommt asynchron
});

async function get(op, id) {
  const log = [];
  const direct = await directFetch(op, id, log);
  if (direct.ok) return direct;
  // Rueckfall: in einem offenen Garmin-Connect-Tab abrufen
  try {
    for (const tab of await chrome.tabs.query({ url: GC + "/*" })) {
      try {
        const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: fetchInPage, args: [PATH[op](id), op] });
        if (res?.result?.ok) return res.result;
        log.push("tab:" + (res?.result?.error ?? "leer"));
      } catch (e) { log.push("tab:" + String(e?.message ?? e).slice(0, 60)); }
    }
  } catch (e) { log.push("tabs:" + String(e?.message ?? e).slice(0, 60)); }
  const login = log.some((l) => /login|401/.test(l));
  const nf = log.some((l) => /403|404/.test(l));
  return { ok: false, error: login ? "login" : nf ? "not-found" : log.join(" | ") || "failed", log: log.join(" | ") };
}

function b64(buf) {
  const u = new Uint8Array(buf); let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}

async function directFetch(op, id, log) {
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
    ["gc-api", GC + "/gc-api/" + PATH[op](id), csrf ? { "connect-csrf-token": csrf } : {}],
    ["proxy", GC + "/modern/proxy/" + PATH[op](id), { NK: "NT", "DI-Backend": "connectapi.garmin.com" }],
  ];
  for (const [tag, url, headers] of tries) {
    try {
      const r = await fetch(url, { headers: { Accept: op === "fit" ? "*/*" : "application/json", ...headers }, credentials: "include" });
      if (!r.ok) { log.push(`${tag}:${r.status}`); continue; }
      if (op === "fit") {
        const buf = await r.arrayBuffer();
        if (buf.byteLength > 100) return { ok: true, b64: b64(buf), via: tag };
        log.push(`${tag}:leer`); continue;
      }
      const json = await r.json().catch(() => null);
      if (json?.metricDescriptors) return { ok: true, json, via: tag };
      log.push(`${tag}:format`);
    } catch (e) { log.push(`${tag}:` + String(e?.message ?? e).slice(0, 60)); }
  }
  return { ok: false };
}

// Laeuft IN der Garmin-Connect-Seite (eigene Funktion, keine Variablen von aussen).
async function fetchInPage(q, op) {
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
      const r = await fetch(url, { headers, credentials: "include" });
      if (!r.ok) { last = String(r.status); continue; }
      if (op === "fit") {
        const u = new Uint8Array(await r.arrayBuffer()); let s = "";
        for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
        if (u.length > 100) return { ok: true, b64: btoa(s), via: "tab" };
        last = "leer"; continue;
      }
      const json = await r.json();
      if (json?.metricDescriptors) return { ok: true, json, via: "tab" };
      last = "format";
    } catch (e) { last = String(e?.message ?? e); }
  }
  return { ok: false, error: last || "failed" };
}

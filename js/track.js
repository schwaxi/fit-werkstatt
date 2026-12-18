// Einheitliche Spur ("track") aus FIT oder GPX.
// Punkt: { t (Sek. seit 1970), lat, lon (Grad), alt (m), dist (m), speed (m/s), hr, cad (Kadenz wie FIT: Doppelschritte/min, inkl. Nachkomma) }
import { readFit } from "./fit-io.js";

const SC = 180 / 2 ** 31; // Semicircles -> Grad

export function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371008.8, r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export const toDeg = (sc) => (sc == null ? null : sc * SC);
export const toSc = (deg) => (deg == null ? null : Math.round(deg / SC));

/** Spur aus einer bereits gelesenen FIT-Datei (readFit-Ergebnis). */
export function trackFromFit(fit) {
  const recs = (fit.by.recordMesgs ?? []).filter((r) => r.timestamp);
  const pts = recs.map((r) => ({
    t: r.timestamp.getTime() / 1000,
    lat: toDeg(r.positionLat),
    lon: toDeg(r.positionLong),
    alt: r.enhancedAltitude ?? r.altitude ?? null,
    dist: r.distance ?? null,
    speed: r.enhancedSpeed ?? r.speed ?? null,
    hr: r.heartRate ?? null,
    cad: r.cadence != null ? r.cadence + (r.fractionalCadence ?? 0) : null,
  }));
  pts.sort((a, b) => a.t - b.t);
  fillDistanceAndSpeed(pts);
  const fid = fit.by.fileIdMesgs?.[0] ?? {};
  return { kind: "fit", device: fid.garminProduct ?? fid.product ?? fid.manufacturer ?? "", pts };
}

/** Spur aus GPX-Text (z. B. Strava-Export mit Zeitstempeln). Ohne DOM, laeuft auch in Node. */
export function trackFromGpx(text) {
  const pts = [];
  const re = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g;
  const num = (s) => (s == null ? null : Number(s));
  const tag = (body, name) => {
    const m = body.match(new RegExp(`<(?:\\w+:)?${name}>([^<]*)</(?:\\w+:)?${name}>`));
    return m ? m[1].trim() : null;
  };
  let m;
  while ((m = re.exec(text))) {
    const attrs = m[1], body = m[2];
    const lat = num(attrs.match(/lat="([^"]+)"/)?.[1]);
    const lon = num(attrs.match(/lon="([^"]+)"/)?.[1]);
    const time = tag(body, "time");
    if (lat == null || lon == null) continue;
    pts.push({
      t: time ? Date.parse(time) / 1000 : null,
      lat, lon,
      alt: num(tag(body, "ele")),
      dist: null, speed: null,
      hr: num(tag(body, "hr")),
      cad: num(tag(body, "cad")),
    });
  }
  const creator = text.match(/<gpx\b[^>]*creator="([^"]*)"/)?.[1] ?? "GPX";
  const timed = pts.filter((p) => p.t != null && Number.isFinite(p.t));
  if (timed.length > pts.length * 0.9 && timed.length > 1) {
    timed.sort((a, b) => a.t - b.t);
    fillDistanceAndSpeed(timed, true);
    return { kind: "gpx", device: creator, pts: timed };
  }
  // Keine Zeitstempel (z. B. Strava-Route): nur die Strecke, Distanz entlang der Route
  if (pts.length < 2) throw new Error("gpx-empty");
  let d = 0;
  pts.forEach((p, i) => { if (i) d += haversine(pts[i - 1].lat, pts[i - 1].lon, p.lat, p.lon); p.t = null; p.dist = d; p.hr = null; p.cad = null; });
  return { kind: "route", device: creator, pts };
}

/**
 * Spur aus den Aktivitaetsdetails von Garmin Connect (JSON, wie es die Webseite laedt:
 * activity-service/activity/<id>/details). Felder werden ueber metricDescriptors zugeordnet.
 */
export function trackFromGarminDetails(json) {
  const desc = json.metricDescriptors, rows = json.activityDetailMetrics;
  if (!Array.isArray(desc) || !Array.isArray(rows)) throw new Error("json-unknown");
  const ix = {}; for (const d of desc) ix[d.key] = d.metricsIndex;
  const get = (m, k) => (ix[k] != null && m[ix[k]] != null ? m[ix[k]] : null);
  if (ix.directTimestamp == null) throw new Error("gpx-no-time");
  const pts = rows.map(({ metrics: m }) => {
    const dbl = get(m, "directDoubleCadence"), run = get(m, "directRunCadence");
    return {
      t: get(m, "directTimestamp") / 1000,
      lat: get(m, "directLatitude"), lon: get(m, "directLongitude"),
      alt: get(m, "directElevation"), dist: get(m, "sumDistance"), speed: get(m, "directSpeed"),
      hr: get(m, "directHeartRate"),
      cad: dbl != null ? dbl / 2 : run != null ? run + (get(m, "directFractionalCadence") ?? 0) : null,
    };
  }).filter((p) => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
  if (pts.length < 2) throw new Error("json-unknown");
  fillDistanceAndSpeed(pts);
  return { kind: "garmin-json", device: "Garmin Connect", pts };
}

/** Datei (Name + Bytes) automatisch als FIT, GPX oder Garmin-Connect-JSON erkennen. */
export function trackFromFile(name, bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const head = new TextDecoder().decode(u8.slice(0, 200));
  if (/\.json$/i.test(name) || /^\s*[{[]/.test(head)) {
    let json;
    try { json = JSON.parse(new TextDecoder().decode(u8)); } catch { throw new Error("json-unknown"); }
    return trackFromGarminDetails(json);
  }
  if (/\.gpx$/i.test(name) || head.includes("<?xml") || head.includes("<gpx")) {
    return trackFromGpx(new TextDecoder().decode(u8));
  }
  return trackFromFit(readFit(u8));
}

// Fehlende Distanz aus GPS berechnen, fehlende Geschwindigkeit aus der Distanz.
function fillDistanceAndSpeed(pts, forceDist = false) {
  const needDist = forceDist || pts.every((p) => p.dist == null);
  if (needDist) {
    let d = 0;
    pts.forEach((p, i) => {
      if (i > 0) {
        const q = pts[i - 1];
        if (p.lat != null && q.lat != null) {
          const step = haversine(q.lat, q.lon, p.lat, p.lon);
          // Sprung bei Pausen/GPS-Ausreissern begrenzen (max. 12 m/s)
          if (step <= 12 * Math.max(1, p.t - q.t)) d += step;
        }
      }
      p.dist = d;
    });
  }
  if (pts.every((p) => p.speed == null)) {
    // Geschwindigkeit ueber +-5 s geglaettet
    let j0 = 0, j1 = 0;
    pts.forEach((p, i) => {
      while (pts[j0].t < p.t - 5) j0++;
      while (j1 < pts.length - 1 && pts[j1 + 1].t <= p.t + 5) j1++;
      const dt = pts[j1].t - pts[j0].t;
      p.speed = dt > 0 ? (pts[j1].dist - pts[j0].dist) / dt : 0;
    });
  }
}

/** Wert eines Feldes zur Zeit t linear interpoliert (null, wenn Nachbarn > maxGap auseinander). */
export function makeSampler(pts, maxGap = 15) {
  const ts = pts.map((p) => p.t);
  const idx = (t) => {
    let lo = 0, hi = ts.length - 1;
    if (t < ts[0] || t > ts[hi]) return -1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ts[mid] <= t) lo = mid; else hi = mid; }
    return lo;
  };
  return function at(t, field) {
    const i = idx(t);
    if (i < 0) return null;
    const a = pts[i], b = pts[Math.min(i + 1, pts.length - 1)];
    if (a.t === t || a === b) return a[field];
    if (b.t - a.t > maxGap) return null;
    if (a[field] == null || b[field] == null) return a[field] ?? null;
    const f = (t - a.t) / (b.t - a.t);
    return a[field] + (b[field] - a[field]) * f;
  };
}

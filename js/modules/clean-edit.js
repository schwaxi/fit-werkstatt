// Messwerte bereinigen: auffaellige Stellen im Puls finden und korrigieren (ohne DOM).
//
// Zustand: recs = [{ t (Sek.), hr (bpm oder null), d (Meter oder null) }] je Messpunkt,
// Indizes genau wie in der FIT-Datei. ops = [{ a, b, mode: "invalid" | "interp" | "set", value? }]
// (Indexbereich in recs, inklusive), in der Reihenfolge angewandt.
// Die wirksamen Werte kommen immer aus applyOps(recs, ops).

const sec = (d) => (d instanceof Date ? d.getTime() / 1000 : d);
const r3 = (v) => Math.round(v * 1000) / 1000;

// Grenzen wie bei OpenAthlete: darunter/darueber ist der Wert ein Sensorfehler
export const HR_MIN = 30, HR_MAX = 230;
// Spitze: Abweichung vom Median der 10 gueltigen Nachbarn davor und danach (wie OpenAthlete)
export const HR_JUMP = 30, HR_HALF = 10;
// Stillstand: gleicher Wert ueber mindestens so viele Sekunden
export const HR_FLAT_S = 60;
// Puls-Sprung: kurzer, schneller Anstieg weit ueber die Umgebung, der schnell wieder abfaellt
// (Gurt setzt aus / springt). Basis = Median der 90 s davor und danach ohne die 15 s direkt daneben.
// Lang: anhaltend hoch, aber nur wenn der Anstieg extrem steil ist (>= longRate bpm/s) und
// die Spitze weit ueber der Basis liegt (z. B. Sprung auf 230 bpm fuer zwei Minuten).
export const HR_SURGE = {
  win: 90, gap: 15, trig: 20, band: 10, min: 35, rise: 15, recover: 30, maxDur: 90, minBase: 8,
  longMin: 70, longRise: 60, longRate: 3, longDur: 600, longRecover: 60,
};

/** Liest die Messpunkte einer gelesenen FIT-Datei (readFit). */
export function cleanFromFit(fit) {
  const R = fit.by.recordMesgs ?? [];
  if (!R.length) throw new Error("no-records");
  const ts = R.map((r) => (r.timestamp ? sec(r.timestamp) : null));
  const fi = ts.findIndex((t) => t != null);
  if (fi < 0) throw new Error("no-time");
  for (let i = fi - 1; i >= 0; i--) ts[i] = ts[i + 1] - 1;
  for (let i = fi + 1; i < ts.length; i++) if (ts[i] == null) ts[i] = ts[i - 1] + 1;
  const recs = R.map((r, i) => ({ t: ts[i], hr: r.heartRate > 0 ? r.heartRate : null, d: r.distance ?? null, pow: Number.isFinite(r.power) ? r.power : null, cad: Number.isFinite(r.cadence) ? r.cadence : null, alt: Number.isFinite(r.enhancedAltitude) ? r.enhancedAltitude : Number.isFinite(r.altitude) ? r.altitude : null, spd: Number.isFinite(r.enhancedSpeed) ? Math.round(r.enhancedSpeed * 36) / 10 : Number.isFinite(r.speed) ? Math.round(r.speed * 36) / 10 : null, lat: r.positionLat != null ? r.positionLat * SC : null, lon: r.positionLong != null ? r.positionLong * SC : null }));
  return { recs, t0: recs[0].t, t1: recs.at(-1).t };
}

// Abstand zweier GPS-Punkte in Metern (Haversine, wie in track.js)
const SC = 180 / 2 ** 31; // Semicircles -> Grad
const havM = (la1, lo1, la2, lo2) => {
  const R = 6371008.8, r = Math.PI / 180;
  const dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
};

// Pause: Luecke zwischen zwei Messpunkten ab dieser Laenge; im Diagramm wird sie auf pauseW
// Anzeige-Sekunden zusammengezogen (nur Anzeige, an den Daten aendert sich nichts).
export const PAUSE_S = 60, PAUSE_W = 90;

// Kanaele: Schluessel im Messpunkt, Einheit, Grenzen, Spitzen-Schwelle, Stillstand, FIT-Felder.
// min/max = unmoegliche Werte; jump = Abweichung vom Median der Nachbarn (Spitze), dir "up" =
// nur zu hohe Werte sind Spitzen (bei Leistung/Kadenz ist 0 = rollen/leerlauf normal);
// flatMin = Werte darunter gelten nicht als "steht still".
export const CHANNELS = {
  hr:  { key: "hr",  unit: "bpm", def: [40, 200], min: HR_MIN, max: HR_MAX, jump: HR_JUMP, dir: "both", half: HR_HALF, flatS: HR_FLAT_S, flatMin: 0, surge: true, high: true,
         field: "heartRate", avgField: "avgHeartRate", maxField: "maxHeartRate" },
  pow: { key: "pow", unit: "W",   def: [0, 600],  min: 0, max: 2500, jump: 600, dir: "up", half: 10, flatS: 60, flatMin: 1, surge: false, high: false,
         field: "power", avgField: "avgPower", maxField: "maxPower" },
  cad: { key: "cad", unit: "rpm", def: [0, 120],  min: 0, max: 230, jump: 45, dir: "up", half: 10, flatS: 60, flatMin: 1, surge: false, high: false,
         field: "cadence", avgField: "avgCadence", maxField: "maxCadence" },
  alt: { key: "alt", unit: "m",   def: [0, 800],  min: -500, max: 9000, jump: 30, dir: "both", half: 10, flatS: 0, flatMin: -1000, surge: false, high: false, smooth: true,
         field: "altitude", fieldE: "enhancedAltitude", avgField: "avgAltitude", maxField: "maxAltitude", minField: "minAltitude",
         avgFieldE: "enhancedAvgAltitude", maxFieldE: "enhancedMaxAltitude", minFieldE: "enhancedMinAltitude" },
  // Geschwindigkeit in km/h (im FIT in m/s); Schwelle 29 km/h = 8 m/s Abweichung vom Median
  spd: { key: "spd", unit: "km/h", def: [0, 60],  min: 0, max: 108, jump: 29, dir: "both", half: 10, flatS: 60, flatMin: 2, surge: false, high: false,
         field: "speed", fieldE: "enhancedSpeed", avgField: "avgSpeed", maxField: "maxSpeed", avgFieldE: "enhancedAvgSpeed", maxFieldE: "enhancedMaxSpeed" },
  // Distanz in m (Anzeige in km, Eingabe in km); keine Median-Spitze/Stillstand, stattdessen eigene Regeln
  d:   { key: "d",   unit: "km", def: [0, 10000], min: 0, max: 300000, jump: Infinity, dir: "both", half: 10, flatS: 0, flatMin: -1000, surge: false, high: false,
         field: "distance", totalField: "totalDistance" },
};
export const CHANNEL_ORDER = ["hr", "pow", "cad", "alt", "spd", "d"];

/**
 * Anzeige-Achse: Messpunkte mit Anzeigezeit (disp), Luecken > pauseS und die Abschnitte (segs)
 * fuer die Rueckrechnung Anzeige -> echte Uhrzeit [{ d0, r0, len }].
 * Ohne compress sind disp und die Zeiten identisch mit recs.
 */
export function axisFromRecs(recs, { compress = false, pauseS = PAUSE_S, pauseW = PAUSE_W } = {}) {
  const gaps = [], segs = [];
  if (!recs.length) return { disp: recs, gaps, segs };
  const disp = compress ? new Array(recs.length) : recs;
  let prevReal = null, prevD = null, segD0 = recs[0].t, segR0 = recs[0].t;
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    let d;
    if (i === 0) d = r.t;
    else {
      const gap = r.t - prevReal;
      if (gap > pauseS) {
        segs.push({ d0: segD0, r0: segR0, len: prevD - segD0 });
        const dd = compress ? pauseW : gap;
        gaps.push({ d0: prevD, d1: prevD + dd, dur: gap, i });
        d = prevD + dd;
        segD0 = d; segR0 = r.t;
      } else d = prevD + gap;
    }
    if (compress) disp[i] = { ...r, t: d, br: i > 0 && r.t - prevReal > 30 };
    prevReal = r.t; prevD = d;
  }
  segs.push({ d0: segD0, r0: segR0, len: prevD - segD0 });
  return { disp, gaps, segs };
}

/** Wirksame Werte eines Kanals ("hr" | "pow" | "cad"): recs mit den ops dieses Kanals (null = kein Wert). */
export function applyOps(recs, ops, ch = "hr") {
  const spec = CHANNELS[ch] ?? CHANNELS.hr;
  const eff = recs.map((r) => r[spec.key] ?? null);
  for (const op of ops) {
    if ((op.ch ?? "hr") !== ch) continue;
    const a = Math.max(0, Math.floor(op.a)), b = Math.min(eff.length - 1, Math.floor(op.b));
    if (!(b >= a)) continue;
    if (op.mode === "invalid" || op.mode === "gps") { for (let i = a; i <= b; i++) eff[i] = null; continue; }
    if (op.mode === "set") {
      const v = rd(spec, Number(op.value));
      for (let i = a; i <= b; i++) eff[i] = Number.isFinite(v) ? v : null;
      continue;
    }
    if (op.mode === "interp") {
      let i0 = a - 1; while (i0 >= 0 && eff[i0] == null) i0--;
      let i1 = b + 1; while (i1 < eff.length && eff[i1] == null) i1++;
      for (let i = a; i <= b; i++) {
        if (i0 < 0 && i1 >= eff.length) eff[i] = null;
        else if (i0 < 0) eff[i] = eff[i1];
        else if (i1 >= eff.length) eff[i] = eff[i0];
        else eff[i] = rd(spec, eff[i0] + ((eff[i1] - eff[i0]) * (recs[i].t - recs[i0].t)) / ((recs[i1].t - recs[i0].t) || 1));
      }
      continue;
    }
    if (op.mode === "smooth") {
      // gleitender Mittelwert ueber +-win Sekunden (Standard 15 s); Werte davor gelten als Quelle
      const W = Number(op.win) > 0 ? Number(op.win) : 15;
      const src = eff.slice();
      for (let i = a; i <= b; i++) {
        if (src[i] == null) continue;
        const t = recs[i].t;
        let sum = 0, k = 0;
        for (let j = i; j >= 0 && t - recs[j].t <= W; j--) if (src[j] != null) { sum += src[j]; k++; }
        for (let j = i + 1; j < eff.length && recs[j].t - t <= W; j++) if (src[j] != null) { sum += src[j]; k++; }
        eff[i] = k ? rd(spec, sum / k) : src[i];
      }
    }
  }
  return eff;
}

// Rundung je Kanal: Hoehe und Tempo auf 0,1, sonst ganze Zahlen
const rd = (spec, x) => (spec.key === "alt" || spec.key === "spd" ? Math.round(x * 10) / 10 : Math.round(x));

const median = (v) => {
  if (!v.length) return 0;
  const s = [...v].sort((p, q) => p - q), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Auffaellige Stellen in den wirksamen Werten eines Kanals (ch: "hr" | "pow" | "cad").
 * Liefert [{ kind: "range" | "spike" | "surge" | "high" | "flat", a, b, action: "invalid" | "interp",
 *            t0, t1, n, min, max }], nach Zeit sortiert; ueberlappende Stellen nur einmal.
 * hrMax > 0 (nur Puls): alles darueber wird als "high" gemeldet.
 */
export function detect(recs, eff, { hrMax = 0, ch = "hr" } = {}) {
  const spec = CHANNELS[ch] ?? CHANNELS.hr;
  const n = eff.length, out = [];
  const taken = new Uint8Array(n);
  const take = (f) => {
    for (let i = f.a; i <= f.b; i++) if (taken[i]) return;
    for (let i = f.a; i <= f.b; i++) taken[i] = 1;
    out.push(f);
  };
  const ok = (v) => v != null && v >= spec.min && v <= spec.max;
  // kein Lauf ueber eine Aufzeichnungsluecke hinweg
  const close = (a, b) => recs[b].t - recs[a].t <= 30;

  // 1. unmoegliche Werte
  for (let i = 0; i < n;) {
    if (eff[i] != null && !ok(eff[i])) {
      let j = i; while (j + 1 < n && eff[j + 1] != null && !ok(eff[j + 1]) && close(j, j + 1)) j++;
      take({ kind: "range", a: i, b: j, action: "invalid" });
      i = j + 1;
    } else i++;
  }

  // 2. Spitzen: Abweichung vom Median der Nachbarn (je 10 gueltige davor und danach),
  //    Nachbarn innerhalb 60 s; gibt es dort zu wenige (Aufzeichnungsluecke), zaehlen wie
  //    bei OpenAthlete die 10 gueltigen Nachbarn in der Liste, auch ueber die Luecke hinweg.
  //    Bei Leistung/Kadenz zaehlen nur Werte > flatMin mit (0 = rollen/leerlauf verfaelscht sonst).
  const nbOk = (v) => ok(v) && v > spec.flatMin;
  const flagged = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!nbOk(eff[i])) continue;
    const nb = [];
    for (let j = i - 1; j >= 0 && nb.length < spec.half && recs[i].t - recs[j].t <= 60; j--) if (nbOk(eff[j])) nb.push(eff[j]);
    for (let j = i + 1, k = 0; j < n && k < spec.half && recs[j].t - recs[i].t <= 60; j++) if (nbOk(eff[j])) { nb.push(eff[j]); k++; }
    if (nb.length < 4) {
      nb.length = 0;
      for (let j = i - 1; j >= 0 && nb.length < spec.half; j--) if (nbOk(eff[j])) nb.push(eff[j]);
      for (let j = i + 1, k = 0; j < n && k < spec.half; j++) if (nbOk(eff[j])) { nb.push(eff[j]); k++; }
    }
    if (nb.length < 4) continue;
    const dev = eff[i] - median(nb);
    if (spec.dir === "up" ? dev > spec.jump : Math.abs(dev) > spec.jump) flagged[i] = 1;
  }
  for (let i = 0; i < n;) {
    if (flagged[i]) {
      let j = i; while (j + 1 < n && flagged[j + 1] && close(j, j + 1)) j++;
      take({ kind: "spike", a: i, b: j, action: "interp" });
      i = j + 1;
    } else i++;
  }

  // 3. Puls-Sprung (nur Puls): kurzer, schneller Anstieg weit ueber die Umgebung, schnell wieder unten
  if (spec.surge) {
  const baseAt = (i) => {
    const t = recs[i].t, vals = [];
    for (let j = i - 1; j >= 0 && t - recs[j].t <= HR_SURGE.win; j--) if (t - recs[j].t >= HR_SURGE.gap && ok(eff[j])) vals.push(eff[j]);
    for (let j = i + 1; j < n && recs[j].t - t <= HR_SURGE.win; j++) if (recs[j].t - t >= HR_SURGE.gap && ok(eff[j])) vals.push(eff[j]);
    return vals.length >= HR_SURGE.minBase ? median(vals) : null;
  };
  const seen = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const v = eff[i];
    if (!ok(v) || seen[i]) continue;
    const b = baseAt(i);
    if (b == null || v < b + HR_SURGE.trig) continue;
    let a = i, j = i;
    while (a - 1 >= 0 && !seen[a - 1] && ok(eff[a - 1]) && eff[a - 1] >= b + HR_SURGE.trig && close(a - 1, a)) a--;
    while (j + 1 < n && ok(eff[j + 1]) && eff[j + 1] >= b + HR_SURGE.trig && close(j, j + 1)) j++;
    let peak = -Infinity, pi = a;
    for (let k = a; k <= j; k++) if (eff[k] > peak) { peak = eff[k]; pi = k; }
    // Schultern: alles ueber Basis + band gehoert zur Kurve
    let sa = a, sb = j;
    while (sa - 1 >= 0 && ok(eff[sa - 1]) && eff[sa - 1] > b + HR_SURGE.band && close(sa - 1, sa)) sa--;
    while (sb + 1 < n && ok(eff[sb + 1]) && eff[sb + 1] > b + HR_SURGE.band && close(sb, sb + 1)) sb++;
    let s = pi;
    while (s - 1 >= sa && eff[s - 1] > b + HR_SURGE.band) s--;
    const rise = recs[pi].t - recs[s].t;
    let rec = null;
    for (let k = sb + 1; k < n && recs[k].t - recs[sb].t <= HR_SURGE.longRecover; k++)
      if (eff[k] != null && eff[k] <= b + HR_SURGE.band) { rec = recs[k].t - recs[sb].t; break; }
    const dur = recs[sb].t - recs[sa].t;
    const amp = peak - b, rate = rise > 0 ? amp / rise : Infinity;
    const shortOk = amp >= HR_SURGE.min && rise <= HR_SURGE.rise && dur <= HR_SURGE.maxDur && rec != null && rec <= HR_SURGE.recover;
    const longOk = amp >= HR_SURGE.longMin && rise <= HR_SURGE.longRise && rate >= HR_SURGE.longRate && dur <= HR_SURGE.longDur && rec != null;
    if (shortOk || longOk) take({ kind: "surge", a: sa, b: sb, action: "invalid" });
    for (let k = a; k <= j; k++) seen[k] = 1;
    i = j;
  }
  }

  // 4. ueber Maximalpuls (nur Puls, und nur wenn einer gesetzt ist)
  if (spec.high && hrMax > 0) {
    for (let i = 0; i < n;) {
      if (eff[i] != null && eff[i] > hrMax) {
        let j = i; while (j + 1 < n && eff[j + 1] != null && eff[j + 1] > hrMax && close(j, j + 1)) j++;
        take({ kind: "high", a: i, b: j, action: "invalid" });
        i = j + 1;
      } else i++;
    }
  }

  // 5. Stillstand: derselbe Wert ueber laengere Zeit (0/kleine Werte zaehlen nicht: Rollen, Leerlauf)
  for (let i = 0; i < n;) {
    const v = eff[i];
    if (v == null || v <= spec.flatMin) { i++; continue; }
    let j = i; while (j + 1 < n && eff[j + 1] === v && close(j, j + 1)) j++;
    if (spec.flatS > 0 && recs[j].t - recs[i].t >= spec.flatS) take({ kind: "flat", a: i, b: j, action: "invalid" });
    i = j + 1;
  }

  // 6. Distanz: Sprung/Rueckschritt zwischen zwei Messpunkten, GPS-Ausreisser (nur Kanal d)
  if (ch === "d") {
    const jump = new Uint8Array(n);
    for (let i = 1; i < n; i++) {
      if (eff[i] == null || eff[i - 1] == null) continue;
      const dt = recs[i].t - recs[i - 1].t;
      if (dt <= 0 || dt > 30) continue;
      const dd = eff[i] - eff[i - 1];
      if (dd < -0.5 || dd > 30 * dt + 2) jump[i] = 1; // > 108 km/h Schritt oder Rueckschritt
    }
    for (let i = 1; i < n;) {
      if (jump[i]) {
        let j = i; while (j + 1 < n && jump[j + 1]) j++;
        // Stand die Distanz davor still (gleicher Wert, z. B. GPS weg und wird beim Wiederkommen
        // nachgeholt)? Dann die ganze Standphase interpolieren statt nur den Sprungpunkt.
        let s = i - 1;
        while (s > 0 && eff[s] != null && eff[s] === eff[s - 1]) s--;
        if (i - s >= 2) take({ kind: "jump", a: s, b: i - 1, action: "interp" });
        else take({ kind: "jump", a: i, b: j, action: "interp" });
        i = j + 1;
      } else i++;
    }
    // GPS-Ausreisser: ein Punkt ist von beiden Nachbarn aus unmoeglich weit weg und kehrt zurueck
    for (let i = 1; i < n - 1; i++) {
      const p = recs[i - 1], q = recs[i], r = recs[i + 1];
      if (q.lat == null || q.lon == null || p.lat == null || p.lon == null || r.lat == null || r.lon == null) continue;
      const dt1 = q.t - p.t, dt2 = r.t - q.t;
      if (dt1 <= 0 || dt2 <= 0 || dt1 > 30 || dt2 > 30) continue;
      const s1 = havM(p.lat, p.lon, q.lat, q.lon), s2 = havM(q.lat, q.lon, r.lat, r.lon);
      if (s1 > Math.max(40, 30 * dt1) && s2 > Math.max(40, 30 * dt2)) take({ kind: "gps", a: i, b: i, action: "gps" });
    }
  }

  out.sort((p, q) => p.a - q.a);
  return out.map((f) => {
    const vals = eff.slice(f.a, f.b + 1).filter((v) => v != null);
    return { ...f, n: f.b - f.a + 1, t0: recs[f.a].t, t1: recs[f.b].t, min: Math.min(...vals), max: Math.max(...vals) };
  });
}

/** Kennzahlen ueber die Messpunkte: zeitgewichteter Mittelwert (Luecken zaehlen nicht), Maximum. */
export function stats(recs, eff) {
  let sum = 0, w = 0, max = null, n = 0;
  for (let i = 0; i < recs.length; i++) {
    const v = eff[i];
    if (v == null) continue;
    const dt = i + 1 < recs.length ? recs[i + 1].t - recs[i].t : 1;
    const wt = Math.max(1, Math.min(dt, 10));
    sum += v * wt; w += wt; n++;
    if (max == null || v > max) max = v;
  }
  return { avg: w ? Math.round(sum / w) : null, max, n, missing: recs.length - n };
}

/** Messpunkt-Bereich [a, b] zu einem Zeitfenster (Sekunden, inklusive), oder null. */
export function rangeOf(recs, a, b) {
  let i0 = -1, i1 = -1;
  for (let i = 0; i < recs.length; i++) {
    const tt = recs[i].t;
    if (tt < a || tt > b) continue;
    if (i0 < 0) i0 = i;
    i1 = i;
  }
  return i0 < 0 ? null : { a: i0, b: i1 };
}

/** Puls einer Runde oder Sitzung aus den wirksamen Werten (Zeitfenster a..b). */
function windowStats(recs, eff, a, b) {
  let sum = 0, w = 0, max = null, min = null;
  for (let i = 0; i < recs.length; i++) {
    const v = eff[i];
    if (v == null) continue;
    const tt = recs[i].t;
    if (tt < a || tt > b) continue;
    const dt = i + 1 < recs.length ? recs[i + 1].t - tt : 1;
    const wt = Math.max(1, Math.min(dt, 10));
    sum += v * wt; w += wt;
    if (max == null || v > max) max = v;
    if (min == null || v < min) min = v;
  }
  return w ? { avg: Math.round(sum / w), max, min } : null;
}

/** Zeit in den Pulszonen (Sekunden je Zone) aus den wirksamen Werten; bounds = obere Grenzen. */
export function zoneTimes(recs, eff, a, b, bounds) {
  const out = new Array(bounds.length).fill(0);
  for (let i = 0; i < recs.length; i++) {
    const v = eff[i];
    if (v == null) continue;
    const tt = recs[i].t;
    if (tt < a || tt > b) continue;
    let k = bounds.findIndex((lim) => v <= lim);
    if (k < 0) k = bounds.length - 1;
    const dt = i + 1 < recs.length ? recs[i + 1].t - tt : 1;
    out[k] += Math.max(1, Math.min(dt, 10));
  }
  return out.map(r3);
}

/**
 * Baut die Nachrichtenliste der neuen FIT-Datei: Messpunkte mit den wirksamen Werten je Kanal
 * (fehlender Wert = Feld weggelassen), Ø/Max von Runden und Sitzungen neu, Pulszonen neu
 * (falls die Datei welche hat). Alles andere bleibt wie aufgezeichnet.
 * ops: [{ ch?, a, b, mode, value? }] – ohne ch gilt "hr".
 */
export function buildClean(fit, recs, ops, { markNew = true } = {}) {
  const S0 = fit.by.sessionMesgs ?? [], L0 = fit.by.lapMesgs ?? [];
  const effs = {}, orig = {}, dirty = {};
  for (const ch of CHANNEL_ORDER) {
    const spec = CHANNELS[ch];
    orig[ch] = recs.map((r) => r[spec.key] ?? null);
    effs[ch] = applyOps(recs, ops, ch);
    dirty[ch] = effs[ch].some((v, i) => v !== orig[ch][i]);
  }
  // Hoehe/Tempo: neuere Dateien fuehren enhanced*-Felder, aeltere die einfachen
  const altE = (fit.by.recordMesgs ?? []).some((r) => r.enhancedAltitude !== undefined);
  const spdE = (fit.by.recordMesgs ?? []).some((r) => r.enhancedSpeed !== undefined);
  const nm = (ch) => {
    const s = CHANNELS[ch];
    const e = ch === "alt" ? altE : ch === "spd" ? spdE : false;
    return e ? { field: s.fieldE, avg: s.avgFieldE, max: s.maxFieldE, min: s.minFieldE }
      : { field: s.field, avg: s.avgField, max: s.maxField, min: s.minField };
  };
  const win = (o) => {
    if (!o.startTime) return null;
    const a = sec(o.startTime);
    return [a, a + (o.totalElapsedTime ?? o.totalTimerTime ?? 0)];
  };

  const fix = (o) => {
    const w = win(o);
    if (!w) return { ...o };
    const m = { ...o };
    let touched = false;
    for (const ch of CHANNEL_ORDER) {
      if (!dirty[ch]) continue;
      const spec = CHANNELS[ch];
      // Nur neu rechnen, wenn in diesem Zeitfenster wirklich ein Wert geaendert wurde
      let any = false;
      for (let i = 0; i < recs.length; i++) {
        if (recs[i].t >= w[0] && recs[i].t <= w[1] && effs[ch][i] !== orig[ch][i]) { any = true; break; }
      }
      if (!any) continue;
      touched = true;
      const n2 = nm(ch);
      if (ch === "d") {
        // totalDistance = letzter gueltiger Distanzwert der Runde/Sitzung
        let last = null;
        for (let i = 0; i < recs.length; i++) {
          if (recs[i].t >= w[0] && recs[i].t <= w[1] && effs.d[i] != null) last = effs.d[i];
        }
        if (last != null) m[spec.totalField] = Math.round(last * 100) / 100; else delete m[spec.totalField];
        continue;
      }
      const st = windowStats(recs, effs[ch], w[0], w[1]);
      // Tempo fuehren wir in km/h, im FIT stehen Geschwindigkeiten in m/s
      const conv = ch === "spd" ? (x) => Math.round((x / 3.6) * 1000) / 1000 : (x) => x;
      if (st) {
        m[n2.avg] = conv(st.avg); m[n2.max] = conv(st.max);
        if (n2.min && st.min != null) m[n2.min] = st.min;
      } else { delete m[n2.avg]; delete m[n2.max]; if (n2.min) delete m[n2.min]; }
      if (ch === "hr" && Array.isArray(o.timeInHrZone) && Array.isArray(o.hrZoneHighBoundary) && o.hrZoneHighBoundary.length)
        m.timeInHrZone = zoneTimes(recs, effs.hr, w[0], w[1], o.hrZoneHighBoundary);
    }
    return touched ? m : { ...o };
  };
  const sessions = S0.map(fix), laps = L0.map(fix);
  // GPS-Ausreisser: betroffene Messpunkte verlieren ihre Position (positionLat/positionLong)
  const gpsDrop = new Uint8Array(recs.length);
  for (const op of ops) if (op.mode === "gps") {
    const a = Math.max(0, Math.floor(op.a)), b = Math.min(recs.length - 1, Math.floor(op.b));
    for (let i = a; i <= b; i++) gpsDrop[i] = 1;
  }

  const list = [];
  let k = 0, si = 0, li = 0;
  for (const x of fit.list) {
    if (x.name === "record") {
      const i = k++;
      let m = null;
      for (const ch of CHANNEL_ORDER) {
        if (!dirty[ch]) continue;
        const v = effs[ch][i], fld = nm(ch).field;
        if (v === orig[ch][i]) continue;
        if (!m) m = { ...x.m };
        if (v == null) delete m[fld];
        else if (ch === "alt") m[fld] = Math.round(v * 10) / 10;
        else if (ch === "spd") m[fld] = Math.round((v / 3.6) * 1000) / 1000; // FIT speichert m/s
        else if (ch === "d") m[fld] = Math.round(v * 100) / 100; // FIT speichert cm
        else m[fld] = Math.round(v);
      }
      if (gpsDrop[i]) { if (!m) m = { ...x.m }; delete m.positionLat; delete m.positionLong; }
      list.push(m ? { ...x, m } : x);
      continue;
    }
    if (x.name === "session") { list.push({ ...x, m: sessions[si++] ?? x.m }); continue; }
    if (x.name === "lap") { list.push({ ...x, m: laps[li++] ?? x.m }); continue; }
    if (x.name === "fileId" && markNew && x.m.timeCreated instanceof Date) {
      list.push({ ...x, m: { ...x.m, timeCreated: new Date(x.m.timeCreated.getTime() + 1000) } });
      continue;
    }
    list.push(x);
  }
  return { list, sessions, laps };
}

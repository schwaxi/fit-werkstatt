// Baustein "Lauf ergaenzen": fehlende Teile der eigenen Aktivitaet mit der
// Aufzeichnung einer Begleitperson (FIT oder GPX) fuellen.
// Reine Logik ohne DOM, damit sie auch in Node getestet werden kann.
import { trackFromFit, makeSampler, toSc, haversine } from "../track.js";

const FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z in Unix-Sekunden
const sec = (d) => d.getTime() / 1000;
const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------- Pulsquellen

/** Einzelne Herzschlaege eines Brustgurts aus hr-Nachrichten (in der eigenen FIT-Datei). */
export function heartbeatsFromFit(fit) {
  const out = [];
  let aT = null, aE = null;
  for (const h of fit.full?.hrMesgs ?? []) {
    const ev = [].concat(h.eventTimestamp ?? []), bpm = [].concat(h.filteredBpm ?? []);
    if (h.timestamp) { aT = sec(h.timestamp) + (h.fractionalTimestamp ?? 0); aE = ev[0]; }
    if (aT == null || ev.length !== bpm.length) continue;
    ev.forEach((e, i) => { if (bpm[i] > 0) out.push({ t: aT + e - aE, hr: bpm[i] }); });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Alltagspuls aus Monitor-Dateien der Uhr (GARMIN/Monitor/*.fit). */
export function monitorHrFromFit(fit) {
  const out = [];
  let last = null;
  for (const { name, m } of fit.list) {
    let t = m.timestamp instanceof Date ? sec(m.timestamp) : null;
    if (t == null && m.timestamp16 != null && last != null) {
      const lastFit = last - FIT_EPOCH;
      t = last + ((m.timestamp16 - (lastFit & 0xffff)) & 0xffff);
    }
    if (t != null) last = t;
    if (name === "monitoring" && m.heartRate > 0 && t != null) out.push({ t, hr: m.heartRate });
  }
  return out.sort((a, b) => a.t - b.t);
}

function beatSampler(beats) {
  const ts = beats.map((b) => b.t);
  const lower = (t) => { let lo = 0, hi = ts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m] < t) lo = m + 1; else hi = m; } return lo; };
  const avg = (t0, t1) => { let s = 0, n = 0; for (let i = lower(t0); i < ts.length && ts[i] <= t1; i++) { s += beats[i].hr; n++; } return n ? s / n : null; };
  return (t) => (beats.length ? avg(t - 1, t) ?? avg(t - 2.5, t + 1.5) : null);
}

// ---------------------------------------------------------------- Analyse

function timerPauses(fit, pts) {
  const ev = (fit.by.eventMesgs ?? []).filter((e) => e.event === "timer").sort((a, b) => a.timestamp - b.timestamp);
  const pauses = [];
  let stop = null;
  for (const e of ev) {
    if (e.eventType === "stopAll" || e.eventType === "stop" || e.eventType === "stopDisableAll") stop = sec(e.timestamp);
    else if (e.eventType === "start" && stop != null) { if (sec(e.timestamp) - stop >= 1) pauses.push({ p1: stop, p2: sec(e.timestamp) }); stop = null; }
  }
  if (!pauses.length) { // Fallback ohne Timer-Events: Luecken in den Aufzeichnungen
    for (let i = 1; i < pts.length; i++) if (pts[i].t - pts[i - 1].t > 10) pauses.push({ p1: pts[i - 1].t, p2: pts[i].t });
  }
  return pauses;
}

function estimateOffset(mine, colRaw) {
  const at = makeSampler(colRaw, 15);
  const sample = mine.filter((p, i) => p.lat != null && i % 10 === 0);
  if (sample.length < 20 || colRaw.every((p) => p.lat == null)) return 0;
  const cost = (o) => {
    let s = 0, n = 0;
    for (const p of sample) {
      const lat = at(p.t + o, "lat"), lon = at(p.t + o, "lon");
      if (lat == null) continue;
      const dy = (lat - p.lat) * 111195, dx = (lon - p.lon) * 111195 * Math.cos(p.lat * Math.PI / 180);
      s += Math.min(Math.hypot(dx, dy), 200); n++;
    }
    return n >= 20 ? s / n : Infinity;
  };
  let best = 0, bestC = cost(0);
  const c0 = bestC;
  for (let o = -180; o <= 180; o++) { const c = cost(o); if (c < bestC) { bestC = c; best = o; } }
  // Uhrzeit der Uhren ist GPS-genau: nur verschieben, wenn es deutlich besser passt
  // Nur verschieben, wenn wir dann wirklich beisammen sind (sonst Zufallstreffer bei getrennten Laeufen)
  return c0 - bestC > 2 && bestC < 20 ? best : 0;
}

function linreg(pairs) {
  const n = pairs.length;
  if (n < 30) return null;
  let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
  for (const [x, y] of pairs) { sx += x; sy += y; sxx += x * x; sxy += x * y; syy += y * y; }
  const vx = sxx - sx * sx / n, vy = syy - sy * sy / n, cxy = sxy - sx * sy / n;
  if (vx <= 0) return null;
  const a = cxy / vx, b = (sy - a * sx) / n;
  const r2 = vy > 0 ? (cxy * cxy) / (vx * vy) : 0;
  return { a, b, r2, n };
}

/**
 * Vergleicht beide Aufzeichnungen und schlaegt Abschnitte zum Fuellen vor.
 * mineFit: readFit-Ergebnis der eigenen Datei, colTrack: Spur der Begleitperson.
 */
export function analyze(mineFit, colTrack, opts = {}) {
  if (colTrack.kind === "route") return analyzeRoute(mineFit, colTrack);
  const mine = trackFromFit(mineFit).pts;
  if (mine.length < 2) throw new Error("mine-empty");
  if (colTrack.pts.length < 2) throw new Error("col-empty");
  const offset = opts.offset ?? estimateOffset(mine, colTrack.pts);
  const col = colTrack.pts.map((p) => ({ ...p, t: p.t - offset })); // in meine Zeitachse
  const colAt = makeSampler(col, 15);
  const pauses = timerPauses(mineFit, mine);
  const beats = heartbeatsFromFit(mineFit);

  // Nur vergleichen, wo wir wirklich zusammen gelaufen sind (gleiche Uhrzeit, < 30 m Abstand)
  const hasPos = col.some((p) => p.lat != null);
  const sep = (t, p) => {
    if (!p || p.lat == null || !hasPos) return null;
    const la = colAt(t, "lat"), lo = colAt(t, "lon");
    return la == null ? null : haversine(p.lat, p.lon, la, lo);
  };
  const together = mine.map((p) => { const d = sep(p.t, p); return d == null ? (!hasPos && colAt(p.t, "dist") != null) : d < 30; });
  const hrPairs = [], cadM = [], cadC = [], altDiff = [];
  let togetherSec = 0;
  mine.forEach((p, i) => {
    if (!together[i]) return;
    togetherSec++;
    const h = colAt(p.t, "hr"), c = colAt(p.t, "cad"), a = colAt(p.t, "alt");
    if (p.hr > 40 && h > 40) hrPairs.push([h, p.hr]);
    if (p.cad > 50 && c > 50) { cadM.push(p.cad); cadC.push(c); }
    if (p.alt != null && a != null) altDiff.push(p.alt - a);
  });
  // Distanzfaktor: Sekunde fuer Sekunde, nur gemeinsam gelaufene Stuecke
  let sumM = 0, sumC = 0;
  for (let i = 1; i < mine.length; i++) {
    const a = mine[i - 1], b = mine[i];
    if (!together[i] || !together[i - 1] || b.t - a.t > 3 || a.dist == null || b.dist == null) continue;
    const ca = colAt(a.t, "dist"), cb = colAt(b.t, "dist");
    if (ca == null || cb == null) continue;
    sumM += b.dist - a.dist; sumC += cb - ca;
  }
  const factor = sumC > 500 ? clamp(sumM / sumC, 0.9, 1.1) : 1;

  let hrModel = linreg(hrPairs);
  if (!hrModel || hrModel.a < 0.4 || hrModel.a > 1.6) {
    hrModel = hrPairs.length ? { a: 1, b: median(hrPairs.map(([x, y]) => y - x)), r2: null, n: hrPairs.length, offsetOnly: true } : null;
  }
  const cadRatio = cadM.length > 30 ? cadM.reduce((x, y) => x + y) / cadC.reduce((x, y) => x + y) : 1;
  const altOffset = median(altDiff);

  // Abschnitte vorschlagen
  const distBetween = (a, b) => {
    const da = colAt(clamp(a, col[0].t, col.at(-1).t), "dist"), db = colAt(clamp(b, col[0].t, col.at(-1).t), "dist");
    return da != null && db != null ? Math.max(0, db - da) * factor : 0;
  };
  const beatAt = beatSampler(beats);
  const strapCoverage = (a, b) => {
    let n = 0, k = 0;
    for (let t = Math.ceil(a); t < b; t += 5) { n++; if (beatAt(t) != null) k++; }
    return n ? k / n : 0;
  };
  const segments = [];
  const t0 = mine[0].t, t1 = mine.at(-1).t;
  const posNear = (t) => { let b = null; for (const p of mine) { if (p.lat == null) continue; if (!b || Math.abs(p.t - t) < Math.abs(b.t - t)) b = p; } return b; };
  const edge = (t) => { const d = sep(t, posNear(t)); return d == null ? null : Math.round(d); };
  if (col[0].t < t0 - 10) {
    const a = col[0].t, b = t0;
    segments.push({ kind: "before", min: a, max: b, a, b, dist: distBetween(a, b), selected: false, strap: strapCoverage(a, b), edge: edge(b) });
  }
  const posAt = (t, dir) => { const c = mine.filter((p) => p.lat != null && (dir < 0 ? p.t <= t : p.t >= t)); return dir < 0 ? c.at(-1) : c[0]; };
  const vRun = mine.filter((p) => p.speed > 1.8).map((p) => p.speed);
  const vMine = vRun.length ? median(vRun) : 3;
  for (const q of pauses) {
    const n = col.filter((p) => p.t > q.p1 && p.t < q.p2).length;
    const e1 = edge(q.p1), e2 = edge(q.p2);
    const edgeMax = e1 == null && e2 == null ? null : Math.max(e1 ?? 0, e2 ?? 0);
    const spatial = hasPos ? findSpatial(col, posAt(q.p1, -1), posAt(q.p2, 1), q.p2 - q.p1, vMine) : null;
    if (!n && !spatial) continue;
    const timeOk = n > 0 && (edgeMax == null || edgeMax < 50);
    const sg = { kind: "gap", min: q.p1, max: q.p2, a: q.p1, b: q.p2, strap: strapCoverage(q.p1, q.p2), edge: edgeMax, spatial,
      mode: timeOk || !spatial ? "time" : "spatial" };
    sg.dist = sg.mode === "spatial" ? spatial.dist * factor : distBetween(q.p1, q.p2);
    if (!spatial && sg.dist < 20) continue; // Begleitung stand auch / keine Daten: nichts zu ergaenzen
    // vorauswaehlen nur, wenn wir an beiden Raendern beisammen waren oder die Strecke raeumlich gefunden wurde
    sg.selected = sg.dist >= 100 && (timeOk || sg.mode === "spatial");
    segments.push(sg);
  }
  if (col.at(-1).t > t1 + 10) {
    const a = t1, b = col.at(-1).t;
    segments.push({ kind: "after", min: a, max: b, a, b, dist: distBetween(a, b), selected: false, strap: strapCoverage(a, b), edge: edge(a) });
  }
  segments.forEach((sg, i) => (sg.id = i));
  const anTmp = { col, colAt };
  segments.forEach((sg) => { if (sg.mode === "spatial") synthSpatial(anTmp, sg); });

  return {
    mine, col, colAt, colDevice: colTrack.device, colKind: colTrack.kind,
    offset, pauses, beats, factor, hrModel, cadRatio, altOffset, segments,
    overlapSeconds: togetherSec,
    hasColHr: col.some((p) => p.hr > 0), hasColCad: col.some((p) => p.cad > 0),
  };
}

// ---------------------------------------------------------------- Raeumliche Zuordnung
// Wenn wir nicht gemeinsam gelaufen sind: Strecke der Begleitung zwischen MEINEM Stopp-
// und Wiederstart-Punkt nehmen und ihren Tempoverlauf auf meine Lueckendauer stauchen/strecken.

function findSpatial(col, A, B, gapDur, vMine) {
  if (!A || !B) return null;
  let best = null;
  for (const a of routeMatches(col, A)) for (const b of routeMatches(col, B)) {
    if (b.i <= a.i) continue;
    const dist = col[b.i].dist - col[a.i].dist, colDur = col[b.i].t - col[a.i].t;
    if (dist < 50 || colDur <= 0) continue;
    const v = dist / gapDur;
    if (v < 0.5 || v > 7) continue;
    let jump = false;
    for (let i = a.i + 1; i <= b.i && !jump; i++) jump = col[i].dist - col[i - 1].dist > 200;
    if (jump) continue;
    const score = Math.abs(Math.log(v / vMine)) + 0.5 * Math.abs(Math.log(colDur / gapDur));
    if (!best || score < best.score) best = { i1: a.i, i2: b.i, dist, colDur, score };
  }
  return best;
}

function synthSpatial(an, s) {
  const { col, colAt } = an, c = s.spatial;
  const p1 = s.min, p2 = s.max, k = c.colDur / (p2 - p1), ta = col[c.i1].t;
  const mk = (tt) => {
    const t = ta + (tt - p1) * k;
    const lat = colAt(t, "lat");
    if (lat == null) return null; // Begleitung hatte hier selbst Pause
    const sp = colAt(t, "speed");
    return { t: tt, lat, lon: colAt(t, "lon"), alt: colAt(t, "alt"), dist: colAt(t, "dist"), speed: sp != null ? sp * k : null, hr: colAt(t, "hr"), cad: colAt(t, "cad") };
  };
  const pts = [mk(p1)];
  for (let t = Math.floor(p1) + 1; t < p2; t++) pts.push(mk(t));
  pts.push(mk(p2));
  s.pts = pts.filter(Boolean);
  s.at = makeSampler(s.pts, 1e9);
  s.paceRatio = k; // > 1: ich war schneller als die Begleitung
}

/** Zuordnung eines Abschnitts umschalten: "time" (gleiche Uhrzeit) oder "spatial" (nach Strecke). */
export function setSegMode(an, s, mode) {
  if (mode === "spatial" && s.spatial) {
    s.mode = "spatial"; s.a = s.min; s.b = s.max;
    synthSpatial(an, s);
    s.dist = s.spatial.dist * (an.factor ?? 1);
  } else {
    s.mode = "time"; delete s.pts; delete s.at; delete s.paceRatio;
    const ca = an.colAt(s.a, "dist"), cb = an.colAt(s.b, "dist");
    s.dist = ca != null && cb != null ? Math.max(0, cb - ca) * an.factor : 0;
  }
}

// ---------------------------------------------------------------- Routen-Modus
// Begleitung liefert nur eine Strecke ohne Zeitstempel (z. B. Strava-Route).
// Fuer jede eigene Pause wird die Route zwischen Stopp- und Wiederstart-Punkt
// gesucht und die Zeit gleichmaessig verteilt (optional mit Stehzeit am Anfang).

function routeMatches(route, q, maxOff = 40) {
  const out = []; let g = null;
  route.forEach((p, i) => {
    const d = haversine(p.lat, p.lon, q.lat, q.lon);
    if (d >= maxOff) return;
    if (g && i - g.last <= 30) { if (d < g.d) { g.d = d; g.i = i; } g.last = i; }
    else { g = { i, d, last: i }; out.push(g); }
  });
  return out;
}

// Energiekosten des Laufens je nach Steigung g (Anteil, 0.05 = 5 %), Minetti et al. 2002, J/(kg*m)
const minetti = (g) => { g = clamp(g, -0.35, 0.35); return 155.4 * g ** 5 - 30.4 * g ** 4 - 43.3 * g ** 3 + 46.3 * g ** 2 + 19.5 * g + 3.6; };
const GRADE_DEFAULT = 0.6;   // Standard-Einfluss (gedaempft, aehnlich steigungsbereinigtem Tempo)
const GRADE_WIN = 40;        // Steigung ueber +-40 m geglaettet
/** Tempo-Faktor (>1 = langsamer) fuer Steigung g bei Einfluss alpha. */
export const paceFactor = (g, alpha) => clamp(1 + alpha * (minetti(g) / 3.6 - 1), 0.7, 2.5);

/** Hoehe nach Distanz (linear interpoliert, an den Raendern geklemmt). */
function altByDist(pts) {
  const P = pts.filter((p) => p.alt != null && p.dist != null).sort((a, b) => a.dist - b.dist);
  if (P.length < 2) return null;
  return (d) => {
    if (d <= P[0].dist) return P[0].alt;
    if (d >= P.at(-1).dist) return P.at(-1).alt;
    let lo = 0, hi = P.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m].dist <= d) lo = m; else hi = m; }
    const a = P[lo], b = P[hi];
    return b.dist > a.dist ? a.alt + (b.alt - a.alt) * (d - a.dist) / (b.dist - a.dist) : a.alt;
  };
}
const gradeAt = (altAt, d) => (altAt(d + GRADE_WIN) - altAt(d - GRADE_WIN)) / (2 * GRADE_WIN);

/**
 * Wie stark beeinflusst die Steigung dein Tempo? Aus den eigenen Laufabschnitten gelernt:
 * alpha so, dass Tempo/Median-Tempo - 1 ~ alpha * (Kosten(g)/Kosten(0) - 1).
 */
export function learnGradeAlpha(mine, pauses) {
  const altAt = altByDist(mine);
  if (!altAt) return { alpha: GRADE_DEFAULT, source: "default", n: 0 };
  const run = mine.filter((p) => p.dist != null && p.speed > 1.8 && !pauses.some((q) => p.t > q.p1 - 20 && p.t < q.p2 + 20));
  if (run.length < 300) return { alpha: GRADE_DEFAULT, source: "default", n: 0 };
  // Tempo ueber +-15 s glaetten
  const sm = run.map((p, i) => { let s = 0, n = 0; for (let j = Math.max(0, i - 15); j <= Math.min(run.length - 1, i + 15); j++) if (Math.abs(run[j].t - p.t) <= 15) { s += 1000 / run[j].speed; n++; } return s / n; });
  const med = median(sm);
  let smy = 0, smm = 0, steep = 0;
  run.forEach((p, i) => {
    if (i % 5) return;
    const g = gradeAt(altAt, p.dist), m = minetti(g) / 3.6 - 1, y = sm[i] / med - 1;
    if (Math.abs(y) > 0.6) return; // Ausreisser (Ampel, Gehen)
    smy += m * y; smm += m * m; if (Math.abs(g) > 0.03) steep++;
  });
  if (steep < 40 || smm <= 0) return { alpha: GRADE_DEFAULT, source: "default", n: steep };
  return { alpha: clamp(smy / smm, 0.2, 1.2), source: "mine", n: steep };
}

function synthRoute(an, s) {
  const route = an.routePts, gr = an.grade;
  const { i1, i2, min: p1, max: p2 } = s;
  const stand = clamp(s.stand ?? 0, 0, (p2 - p1) - 1);
  const t0 = p1 + stand, dur = p2 - t0;
  // Gewicht (relative Zeit pro Meter) je Routenschritt
  const D = [], W = [];
  for (let i = i1; i <= i2; i++) D.push(route[i].dist);
  for (let j = 0; j < D.length - 1; j++) {
    W.push(gr?.on && an.routeAltAt ? paceFactor(gradeAt(an.routeAltAt, (D[j] + D[j + 1]) / 2), gr.alpha) : 1);
  }
  const T = [0];
  for (let j = 0; j < W.length; j++) T.push(T[j] + (D[j + 1] - D[j]) * W[j]);
  const scale = T.at(-1) > 0 ? dur / T.at(-1) : 1;
  const pts = [];
  let j = 0;
  const at = (t) => {
    const tau = (t - t0) / scale;
    while (j < W.length - 1 && T[j + 1] < tau) j++;
    const segT = T[j + 1] - T[j];
    const ft = segT > 0 ? clamp((tau - T[j]) / segT, 0, 1) : 0;
    const d = D[j] + (D[j + 1] - D[j]) * ft;
    const a = route[i1 + j], b = route[i1 + j + 1] ?? a;
    const f = b.dist > a.dist ? clamp((d - a.dist) / (b.dist - a.dist), 0, 1) : 0;
    const alt = a.alt != null && b.alt != null ? a.alt + (b.alt - a.alt) * f + s.altOffset : null;
    const speed = segT > 0 ? (D[j + 1] - D[j]) / (segT * scale) : 0;
    return { t, lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, alt, dist: d, speed, hr: null, cad: null };
  };
  pts.push(at(t0));
  for (let t = Math.floor(t0) + 1; t < p2; t++) pts.push(at(t));
  pts.push(at(p2));
  // Geschwindigkeit leicht glaetten (Routenpunkte liegen unregelmaessig)
  const v = pts.map((p) => p.speed);
  pts.forEach((p, i) => { let s2 = 0, n = 0; for (let k = Math.max(0, i - 5); k <= Math.min(v.length - 1, i + 5); k++) { s2 += v[k]; n++; } p.speed = s2 / n; });
  s.stand = stand; s.pts = pts; s.at = makeSampler(pts, 1e9);
}

function analyzeRoute(mineFit, route) {
  const mine = trackFromFit(mineFit).pts;
  if (mine.length < 2) throw new Error("mine-empty");
  const R = route.pts;
  const pauses = timerPauses(mineFit, mine);
  const beats = heartbeatsFromFit(mineFit);
  const beatAt = beatSampler(beats);
  const posAt = (t, dir) => {
    const c = mine.filter((p) => p.lat != null && (dir < 0 ? p.t <= t : p.t >= t));
    return dir < 0 ? c.at(-1) : c[0];
  };
  const vRun = mine.filter((p) => p.speed > 1.8).map((p) => p.speed);
  const vMine = vRun.length ? median(vRun) : 3;
  const segments = [];
  const ctx = { routePts: R, routeAltAt: altByDist(R), grade: { on: true, ...learnGradeAlpha(mine, pauses) } };
  for (const q of pauses) {
    const A = posAt(q.p1, -1), B = posAt(q.p2, 1);
    if (!A || !B) continue;
    const cands = [];
    for (const a of routeMatches(R, A)) for (const b of routeMatches(R, B)) {
      if (b.i <= a.i) continue;
      const dist = R[b.i].dist - R[a.i].dist, v = dist / (q.p2 - q.p1);
      if (dist < 50 || v < 0.5 || v > 7) continue;
      let jump = false; // Route selbst hat dort eine GPS-Luecke (Luftlinie) -> nicht verwenden
      for (let i = a.i + 1; i <= b.i && !jump; i++) jump = R[i].dist - R[i - 1].dist > 200;
      if (jump) continue;
      // Bei sich kreuzenden Routen gibt es mehrere Moeglichkeiten: nach passendem Tempo sortieren
      const alts = [A.alt != null && R[a.i].alt != null ? A.alt - R[a.i].alt : null, B.alt != null && R[b.i].alt != null ? B.alt - R[b.i].alt : null].filter((x) => x != null);
      cands.push({ i1: a.i, i2: b.i, dist, v, score: Math.abs(Math.log(v / vMine)), altOffset: alts.length ? alts.reduce((x, y) => x + y) / alts.length : 0 });
    }
    if (!cands.length) continue;
    cands.sort((x, y) => x.score - y.score);
    const best = cands[0];
    let n = 0, k = 0;
    for (let t = Math.ceil(q.p1); t < q.p2; t += 5) { n++; if (beatAt(t) != null) k++; }
    const s = {
      kind: "gap", mode: "route", min: q.p1, max: q.p2, a: q.p1, b: q.p2, ...best,
      cands, cand: 0, stand: 0, standMax: Math.min(900, Math.floor((q.p2 - q.p1) * 0.5)),
      selected: best.dist >= 100, strap: n ? k / n : 0,
    };
    synthRoute(ctx, s);
    segments.push(s);
  }
  if (!segments.length) throw new Error("route-no-match");
  segments.forEach((sg, i) => (sg.id = i));
  const cads = mine.filter((p) => p.speed > 2 && p.cad > 50).map((p) => p.cad);
  const an = {
    mode: "route", mine, ...ctx, colDevice: route.device, colKind: "route",
    offset: 0, pauses, beats, factor: 1, hrModel: null, cadRatio: 1, altOffset: 0, segments,
    cadFallback: cads.length ? median(cads) : null, overlapSeconds: 0, hasColHr: false, hasColCad: false,
  };
  refreshRouteCol(an);
  return an;
}

function refreshRouteCol(an) {
  an.col = an.segments.flatMap((s) => s.pts).sort((a, b) => a.t - b.t);
  an.colAt = makeSampler(an.col, 1e9);
}

/** Stehzeit am Anfang eines Routen-Abschnitts aendern (Sekunden). */
export function setStand(an, seg, stand) {
  seg.stand = stand;
  synthRoute(an, seg);
  refreshRouteCol(an);
}

/** Andere Routenvariante fuer einen Abschnitt waehlen (bei sich kreuzenden Routen). */
export function setRouteCandidate(an, seg, k) {
  const c = seg.cands[k];
  if (!c) return;
  Object.assign(seg, { i1: c.i1, i2: c.i2, dist: c.dist, altOffset: c.altOffset, cand: k });
  synthRoute(an, seg);
  refreshRouteCol(an);
}

/** Tempo nach Steigung ein-/ausschalten (Routen-Modus). */
export function setGradeMode(an, on) {
  an.grade.on = on;
  an.segments.forEach((s) => synthRoute(an, s));
  refreshRouteCol(an);
}

// ---------------------------------------------------------------- Zusammenfuehren

const DROP = new Set(["record", "event", "lap", "session", "activity", "split", "splitSummary", "timeInZone"]);
const DYN = { verticalOscillation: "avgVerticalOscillation", stanceTime: "avgStanceTime", stanceTimePercent: "avgStanceTimePercent", verticalRatio: "avgVerticalRatio", stanceTimeBalance: "avgStanceTimeBalance", stepLength: "avgStepLength" };

function ascent(alts, thr = 2) {
  let up = 0, down = 0, ref = null;
  for (const a of alts) {
    if (a == null) continue;
    if (ref == null) { ref = a; continue; }
    if (a - ref >= thr) { up += a - ref; ref = a; } else if (ref - a >= thr) { down += ref - a; ref = a; }
  }
  return { up, down };
}

/**
 * Baut die neue Aktivitaet.
 * options: { segments, useStrap=true, monitor=null ([{t,hr}]), distFactor=true, lapMode="auto"|"keep", markNew=true }
 */
export function buildMerge(mineFit, an, options = {}) {
  const { useStrap = true, monitor = null, distFactor = true, markNew = true } = options;
  const segments = options.segments ?? an.segments;
  const f = distFactor ? an.factor : 1;
  const sel = segments.filter((s) => s.selected && s.b - s.a >= 2).sort((x, y) => x.a - y.a);

  const origRecs = (mineFit.by.recordMesgs ?? []).filter((r) => r.timestamp).sort((a, b) => a.timestamp - b.timestamp);
  const tmpl = origRecs.find((r) => r.positionLat != null) ?? origRecs[0];
  const altKey = origRecs.some((r) => r.enhancedAltitude != null) ? "enhancedAltitude" : "altitude";
  const spdKey = origRecs.some((r) => r.enhancedSpeed != null) ? "enhancedSpeed" : "speed";

  // Pulsquellen
  const beatAt = beatSampler(useStrap ? an.beats : []);
  const monAt = monitor?.length ? makeSampler(monitor, 300) : null;
  const hrFor = (p, t) => {
    const s = beatAt(t); if (s != null) return [Math.round(s), "strap"];
    const m = monAt?.(t, "hr"); if (m != null) return [Math.round(m), "monitor"];
    if (an.hrModel && p.hr > 0) return [Math.round(clamp(an.hrModel.a * p.hr + an.hrModel.b, 40, 230)), "model"];
    const i = mineHrAt(t, "hr"); if (i != null) return [Math.round(i), "interp"];
    return [null, "none"];
  };
  const mineHrAt = makeSampler(an.mine.filter((p) => p.hr > 0), 1e9);

  // Folge aus eigenen und gefuellten Punkten
  const seq = origRecs.map((r) => ({ t: sec(r.timestamp), src: "mine", r }));
  for (const s of sel) {
    for (const p of s.pts ?? an.col) {
      const inside = s.kind === "before" ? p.t >= s.a && p.t < s.b : s.kind === "after" ? p.t > s.a && p.t <= s.b : p.t > s.a && p.t < s.b;
      if (inside) seq.push({ t: Math.round(p.t), src: "fill", seg: s, p });
    }
  }
  seq.sort((x, y) => x.t - y.t || (x.src === "mine" ? -1 : 1));
  // doppelte Sekunden entfernen (eigene Daten haben Vorrang)
  const uniq = seq.filter((x, i) => i === 0 || x.t !== seq[i - 1].t);

  // Distanzen und Datensaetze erzeugen
  const colDist = (s, t) => { const P = s.pts ?? an.col, at = s.at ?? an.colAt; return at(clamp(t, P[0].t, P.at(-1).t), "dist") ?? 0; };
  let added = 0, last = 0, cur = null, base = 0, ref = 0;
  const closeSeg = () => { if (cur) { added += (colDist(cur, cur.b) - ref) * f; cur = null; } };
  const recs = [], meta = [];
  for (const x of uniq) {
    if (x.src === "mine") {
      closeSeg();
      const r = { ...x.r };
      if (r.distance != null) r.distance = r.distance + added;
      last = r.distance ?? last;
      recs.push(r); meta.push({ t: x.t, src: "mine", hrSrc: "mine" });
    } else {
      if (x.seg !== cur) { closeSeg(); cur = x.seg; base = last; ref = colDist(cur, cur.a); }
      const p = x.p;
      const d = base + (p.dist - ref) * f;
      last = d;
      const [hr, hrSrc] = hrFor(p, x.t);
      const r = { timestamp: new Date(x.t * 1000), distance: d };
      if (p.lat != null) { r.positionLat = toSc(p.lat); r.positionLong = toSc(p.lon); }
      if (p.alt != null) r[altKey] = p.alt + an.altOffset;
      if (p.speed != null) r[spdKey] = Math.max(0, p.speed * f);
      if (hr != null) r.heartRate = hr;
      const cad = p.cad > 0 ? p.cad * an.cadRatio : an.cadFallback;
      if (cad > 0) { const c = Math.round(cad * 128) / 128; r.cadence = Math.floor(c); r.fractionalCadence = c - Math.floor(c); }
      if (tmpl?.activityType) r.activityType = tmpl.activityType;
      recs.push(r); meta.push({ t: x.t, src: "fill", hrSrc, seg: x.seg.id });
    }
  }
  closeSeg();

  // Uebergaenge angleichen: Hoehe (Barometer driften), Kadenz und hochgerechneter Puls
  // werden je Abschnitt so verschoben, dass sie am Rand genau an meine Werte anschliessen
  // (Versatz am Anfang und am Ende, dazwischen linear uebergeblendet).
  const cadOf = (r) => (r.cadence != null ? r.cadence + (r.fractionalCadence ?? 0) : null);
  const setCad = (r, c) => { c = Math.round(c * 128) / 128; r.cadence = Math.floor(c); r.fractionalCadence = c - Math.floor(c); };
  const blendFields = [
    { get: (r) => r[altKey], set: (r, v) => (r[altKey] = v), ok: () => true },
    { get: cadOf, set: setCad, ok: () => true },
    { get: (r) => r.heartRate, set: (r, v) => (r.heartRate = Math.round(clamp(v, 40, 230))), ok: (i) => meta[i].hrSrc === "model" },
  ];
  for (const sg of sel) {
    const idx = []; meta.forEach((m, i) => { if (m.src === "fill" && m.seg === sg.id) idx.push(i); });
    if (!idx.length) continue;
    const i0 = idx[0], i1 = idx.at(-1);
    const prev = i0 > 0 && meta[i0 - 1].src === "mine" && meta[i0].t - meta[i0 - 1].t < 180 ? recs[i0 - 1] : null;
    const next = i1 < recs.length - 1 && meta[i1 + 1].src === "mine" && meta[i1 + 1].t - meta[i1].t < 180 ? recs[i1 + 1] : null;
    const tA = meta[i0].t, tB = meta[i1].t;
    for (const F of blendFields) {
      const first = idx.find((i) => F.ok(i) && F.get(recs[i]) != null), last = [...idx].reverse().find((i) => F.ok(i) && F.get(recs[i]) != null);
      if (first == null) continue;
      let dA = prev && F.get(prev) != null ? F.get(prev) - F.get(recs[first]) : null;
      let dB = next && F.get(next) != null ? F.get(next) - F.get(recs[last]) : null;
      if (dA == null && dB == null) continue;
      if (dA == null) dA = dB; if (dB == null) dB = dA;
      for (const i of idx) {
        if (!F.ok(i) || F.get(recs[i]) == null) continue;
        const f = tB > tA ? (meta[i].t - tA) / (tB - tA) : 0;
        F.set(recs[i], F.get(recs[i]) + dA + (dB - dA) * f);
      }
    }
  }

  // Pausen in der neuen Aktivitaet
  const pauses = [];
  for (let i = 1; i < meta.length; i++) {
    const A = meta[i - 1], B = meta[i];
    if (A.src === "mine" && B.src === "mine") {
      const q = an.pauses.find((q) => q.p1 >= A.t - 0.5 && q.p2 <= B.t + 0.5);
      if (q) pauses.push({ p1: q.p1, p2: q.p2 });
    } else if (B.t - A.t > 15) pauses.push({ p1: A.t, p2: B.t });
  }
  const tStart = meta[0].t, tEnd = meta.at(-1).t;
  const pausedIn = (a, b) => pauses.reduce((s, q) => s + Math.max(0, Math.min(b, q.p2) - Math.max(a, q.p1)), 0);
  const isPaused = (a, b) => pauses.some((q) => q.p1 >= a - 0.5 && q.p2 <= b + 0.5);
  const filledRange = (t) => sel.some((s) => t > s.a && t < s.b);

  // Timer-Events neu, sonstige Events behalten
  const origEv = (mineFit.by.eventMesgs ?? []).filter((e) => e.timestamp);
  const evT = origEv.find((e) => e.event === "timer") ?? { event: "timer", eventGroup: 0, timerTrigger: "manual", data: 0 };
  const mk = (t, type) => ({ ...evT, timestamp: new Date(t * 1000), eventType: type });
  const events = [mk(tStart, "start")];
  for (const q of pauses) events.push(mk(q.p1, "stopAll"), mk(q.p2, "start"));
  events.push(mk(tEnd, "stopAll"));
  const otherEv = origEv.filter((e) => e.event !== "timer" && !filledRange(sec(e.timestamp)));

  // Statistik fuer einen Zeitraum
  const origSess = (mineFit.by.sessionMesgs ?? [])[0] ?? {};
  const origTimer = origSess.totalTimerTime || 1;
  const timerTotal = (tEnd - tStart) - pausedIn(tStart, tEnd);
  const calTotal = origSess.totalCalories ? Math.round(origSess.totalCalories * timerTotal / origTimer) : null;
  function summarize(i0, i1, a, b) { // Datensaetze [i0, i1), Zeitraum [a, b]
    const R = recs.slice(i0, i1);
    const elapsed = b - a, timer = elapsed - pausedIn(a, b);
    const dStart = recs[i0]?.distance ?? 0;
    const dEnd = (recs[i1]?.distance ?? recs[i1 - 1]?.distance) ?? dStart;
    const dist = Math.max(0, dEnd - dStart);
    const o = { startTime: new Date(a * 1000), timestamp: new Date(b * 1000), totalElapsedTime: elapsed, totalTimerTime: timer, totalDistance: dist };
    const hrs = R.map((r) => r.heartRate).filter((v) => v > 0);
    if (hrs.length) { o.avgHeartRate = Math.round(hrs.reduce((x, y) => x + y) / hrs.length); o.maxHeartRate = Math.max(...hrs); }
    const cads = R.map((r) => (r.cadence ?? 0) + (r.fractionalCadence ?? 0)).filter((v) => v > 0);
    if (cads.length) {
      const c = cads.reduce((x, y) => x + y) / cads.length;
      o.avgCadence = Math.floor(c); o.avgFractionalCadence = Math.round((c - Math.floor(c)) * 128) / 128;
      o.maxCadence = Math.floor(Math.max(...cads));
    }
    let cycles = 0;
    for (let i = i0 + 1; i < i1; i++) {
      const t0 = sec(recs[i - 1].timestamp), t1 = sec(recs[i].timestamp);
      if (!isPaused(t0, t1) && t1 - t0 <= 15) cycles += ((recs[i].cadence ?? 0) + (recs[i].fractionalCadence ?? 0)) / 60 * (t1 - t0);
    }
    if (cycles) o.totalCycles = Math.round(cycles);
    if (timer > 0) o.enhancedAvgSpeed = dist / timer;
    const spd = R.map((r) => r[spdKey]).filter((v) => v != null);
    if (spd.length) o.enhancedMaxSpeed = Math.max(...spd);
    const pw = R.map((r) => r.power).filter((v) => v != null);
    if (pw.length) { o.avgPower = Math.round(pw.reduce((x, y) => x + y) / pw.length); o.maxPower = Math.max(...pw); }
    for (const [k, v] of Object.entries(DYN)) {
      const xs = R.map((r) => r[k]).filter((x) => x != null && x > 0);
      if (xs.length > R.length * 0.3) o[v] = xs.reduce((x, y) => x + y) / xs.length;
    }
    const { up, down } = ascent(R.map((r) => r[altKey]));
    o.totalAscent = Math.round(up); o.totalDescent = Math.round(down);
    const pos = R.filter((r) => r.positionLat != null);
    if (pos.length) {
      o.startPositionLat = pos[0].positionLat; o.startPositionLong = pos[0].positionLong;
      o.endPositionLat = pos.at(-1).positionLat; o.endPositionLong = pos.at(-1).positionLong;
    }
    if (calTotal != null && timerTotal > 0) o.totalCalories = Math.round(calTotal * timer / timerTotal);
    return o;
  }

  // Runden
  const origLaps = (mineFit.by.lapMesgs ?? []).filter((l) => l.startTime);
  const distLaps = origLaps.filter((l) => l.lapTrigger === "distance");
  const autoD = distLaps.length >= 2 ? Math.round(median(distLaps.map((l) => l.totalDistance)) / 10) * 10 : 0;
  const lapMode = options.lapMode ?? (autoD ? "auto" : "keep");
  const bounds = [{ i: 0, trigger: null }];
  if (lapMode === "auto" && autoD > 0) {
    let k = 1;
    recs.forEach((r, i) => { if (i > 0 && r.distance >= k * autoD) { bounds.push({ i, trigger: "distance" }); while (r.distance >= k * autoD) k++; } });
  } else {
    for (const l of origLaps.slice(1)) {
      const t = sec(l.startTime);
      if (filledRange(t)) continue;
      const i = meta.findIndex((m) => m.t >= t);
      if (i > 0 && i > bounds.at(-1).i) bounds.push({ i, trigger: origLaps[origLaps.indexOf(l) - 1].lapTrigger ?? "manual" });
    }
  }
  const lapTmpl = origLaps[0] ?? {};
  const laps = bounds.map((bd, k) => {
    const next = bounds[k + 1];
    const i1 = next ? next.i : recs.length;
    const a = meta[bd.i].t, b = next ? meta[next.i].t : tEnd;
    return {
      messageIndex: k, event: "lap", eventType: "stop",
      lapTrigger: next ? next.trigger : "sessionEnd",
      sport: lapTmpl.sport ?? origSess.sport, subSport: lapTmpl.subSport ?? origSess.subSport,
      intensity: "active",
      ...summarize(bd.i, i1, a, b),
    };
  });

  // Session
  const all = summarize(0, recs.length, tStart, tEnd);
  const session = { ...origSess, ...all };
  delete session.avgGradeAdjustedSpeed;
  delete session.normalizedPower;
  // Hoehenmeter: Uhrwert behalten, nur gefuellte Teile dazurechnen
  if (origSess.totalAscent != null) {
    let up = 0, down = 0;
    for (const s of sel) {
      const alts = recs.filter((r, i) => meta[i].src === "fill" && meta[i].seg === s.id).map((r) => r[altKey]);
      const g = ascent(alts); up += g.up; down += g.down;
    }
    session.totalAscent = Math.round(origSess.totalAscent + up);
    session.totalDescent = Math.round((origSess.totalDescent ?? 0) + down);
  }
  const lats = recs.map((r) => r.positionLat).filter((v) => v != null), lons = recs.map((r) => r.positionLong).filter((v) => v != null);
  if (lats.length) { session.necLat = Math.max(...lats); session.swcLat = Math.min(...lats); session.necLong = Math.max(...lons); session.swcLong = Math.min(...lons); }
  if (origSess.totalWork) session.totalWork = Math.round(origSess.totalWork * timerTotal / origTimer);
  session.numLaps = laps.length; session.firstLapIndex = 0;
  session.timestamp = new Date(tEnd * 1000); session.startTime = new Date(tStart * 1000);

  // Activity
  const origAct = (mineFit.by.activityMesgs ?? [])[0];
  const origEnd = origRecs.length ? sec(origRecs.at(-1).timestamp) : tEnd;
  const shift = tEnd - origEnd;
  const activity = origAct ? { ...origAct } : { numSessions: 1, type: "manual", event: "activity", eventType: "stop" };
  activity.totalTimerTime = timerTotal;
  activity.timestamp = new Date(((origAct?.timestamp ? sec(origAct.timestamp) : tEnd) + shift) * 1000);
  if (typeof activity.localTimestamp === "number") activity.localTimestamp += shift;

  // Ausgabe in sinnvoller Reihenfolge
  const firstRecIdx = mineFit.list.findIndex((x) => x.name === "record");
  const header = [], body = [];
  let lastT = tStart;
  mineFit.list.forEach((x, idx) => {
    if (x.m.timestamp instanceof Date) lastT = sec(x.m.timestamp);
    if (DROP.has(x.name)) return;
    let m = x.m;
    if (x.name === "fileId" && markNew && m.timeCreated instanceof Date) m = { ...m, timeCreated: new Date(m.timeCreated.getTime() + 1000) };
    if (idx < firstRecIdx || firstRecIdx < 0) header.push({ num: x.num, m });
    else body.push({ key: lastT, pr: 1, num: x.num, m });
  });
  const N = { record: 20, event: 21, lap: 19, session: 18, activity: 34 };
  recs.forEach((r, i) => body.push({ key: meta[i].t, pr: 2, num: N.record, m: r }));
  events.forEach((e) => body.push({ key: sec(e.timestamp), pr: e.eventType === "start" ? 0 : 3, num: N.event, m: e }));
  otherEv.forEach((e) => body.push({ key: sec(e.timestamp), pr: 3, num: N.event, m: e }));
  laps.forEach((l) => body.push({ key: sec(l.timestamp), pr: 4, num: N.lap, m: l }));
  body.forEach((b, i) => (b.ord = i));
  body.sort((x, y) => x.key - y.key || x.pr - y.pr || x.ord - y.ord);
  const list = [...header, ...body.map(({ num, m }) => ({ num, m })), { num: N.session, m: session }, { num: N.activity, m: activity }];

  // Zusammenfassung fuer die Oberflaeche
  const hrStats = {};
  meta.filter((m) => m.src === "fill").forEach((m) => { hrStats[m.hrSrc] = (hrStats[m.hrSrc] ?? 0) + 1; });
  return {
    list, recs, meta, laps, session, pauses, hrStats,
    summary: {
      distance: session.totalDistance, timer: timerTotal, elapsed: tEnd - tStart,
      avgHr: session.avgHeartRate, filledPoints: meta.filter((m) => m.src === "fill").length,
      origDistance: origSess.totalDistance, origTimer: origSess.totalTimerTime,
    },
  };
}

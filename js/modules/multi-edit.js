// Multisport: Wechselpunkte zwischen den Teilen (Sitzungen) verschieben (ohne DOM).
//
// Eine Multisport-FIT-Datei hat je Sportart (inkl. Wechselzonen) eine Sitzung, die Messpunkte laufen
// durchgehend. Zustand: { bounds: [Start von Teil 1, Teil 2, …] } in Sekunden; Start von Teil 0 und
// das Ende bleiben fest. Geaenderte Teile und ihre Runden werden aus den Messpunkten neu berechnet,
// unveraenderte bleiben wie von der Uhr.

const sec = (d) => (d instanceof Date ? d.getTime() / 1000 : d);
const D = (s) => new Date(Math.round(s * 1000));
const r3 = (v) => Math.round(v * 1000) / 1000;
const SC = 180 / 2 ** 31;

export function multiFromFit(fit) {
  const S = fit.by.sessionMesgs ?? [];
  if (S.length < 2) throw new Error("not-multi");
  const recs = (fit.by.recordMesgs ?? []).map((r) => ({
    t: sec(r.timestamp), dist: r.distance ?? null, speed: r.enhancedSpeed ?? r.speed ?? null, hr: r.heartRate ?? null,
    cad: r.cadence != null ? r.cadence + (r.fractionalCadence ?? 0) : null, power: r.power ?? null,
    alt: r.enhancedAltitude ?? r.altitude ?? null,
    lat: r.positionLat != null ? r.positionLat * SC : null, lon: r.positionLong != null ? r.positionLong * SC : null,
  }));
  const sessions = S.map((s) => ({ sport: s.sport, subSport: s.subSport, start: sec(s.startTime), dur: s.totalElapsedTime ?? s.totalTimerTime ?? 0 }));
  const t0 = sessions[0].start;
  const end = Math.max(sessions.at(-1).start + sessions.at(-1).dur, recs.at(-1)?.t ?? 0);
  return { t0, end, sessions, bounds: sessions.slice(1).map((s) => s.start), recs };
}

/** Grenzen der Teile [[a,b], …] fuer einen Zustand. */
export const ranges = (m, bounds = m.bounds) => {
  const b = [m.t0, ...bounds, m.end];
  return m.sessions.map((s, i) => [b[i], b[i + 1]]);
};

/** Wechselpunkt k (Start von Teil k+1) setzen; bleibt mindestens 1 s von den Nachbarn entfernt. */
export function setBound(m, k, t) {
  const b = [m.t0, ...m.bounds, m.end];
  const lo = b[k] + 1, hi = b[k + 2] - 1;
  const bounds = m.bounds.slice();
  bounds[k] = Math.round(Math.max(lo, Math.min(hi, t)));
  return { ...m, bounds };
}

/**
 * Vorschlag fuer Wechselpunkt k: die Stelle in der Naehe (±win s), an der sich das Tempo
 * (Median 30 s davor/danach) am staerksten aendert.
 */
export function suggestBound(m, k, win = 300) {
  const b = [m.t0, ...m.bounds, m.end];
  const lo = Math.max(b[k] + 10, b[k + 1] - win), hi = Math.min(b[k + 2] - 10, b[k + 1] + win);
  const v = m.recs.filter((r) => r.t >= lo - 40 && r.t <= hi + 40 && r.speed != null);
  if (v.length < 20) return b[k + 1];
  const med = (a) => { const x = a.slice().sort((p, q) => p - q); return x.length ? x[Math.floor(x.length / 2)] : 0; };
  let best = b[k + 1], bestD = -1;
  for (let t = Math.ceil(lo); t <= hi; t++) {
    const before = v.filter((r) => r.t >= t - 30 && r.t < t).map((r) => r.speed);
    const after = v.filter((r) => r.t >= t && r.t < t + 30).map((r) => r.speed);
    if (before.length < 10 || after.length < 10) continue;
    const d = Math.abs(med(before) - med(after));
    if (d > bestD + 1e-9) { bestD = d; best = t; }
  }
  return best;
}

// ---------------------------------------------------------------- Kennzahlen aus Messpunkten

function statsFrom(recs, a, b) {
  const p = recs.filter((r) => r.t >= a && r.t < b);
  const num = (k) => p.map((r) => r[k]).filter((v) => v != null && Number.isFinite(v));
  const avg = (x) => (x.length ? x.reduce((s, v) => s + v, 0) / x.length : null);
  const max = (x) => (x.length ? Math.max(...x) : null);
  const at = (t) => { let best = null; for (const r of recs) { if (r.dist != null && r.t <= t) best = r; if (r.t > t) break; } return best?.dist ?? null; };
  const d0 = at(a), d1 = at(b);
  const hr = num("hr"), sp = num("speed"), cad = num("cad").filter((v) => v > 0), pw = num("power"), alt = num("alt");
  let asc = 0, desc = 0, prev = null;
  for (const v of alt) { if (prev != null) { if (v > prev) asc += v - prev; else desc += prev - v; } prev = v; }
  // Normalized Power: 30-s-Mittel hoch 4
  let np = null;
  if (pw.length >= 30) { const roll = []; for (let i = 29; i < pw.length; i++) { let s = 0; for (let j = i - 29; j <= i; j++) s += pw[j]; roll.push((s / 30) ** 4); } np = Math.round(avg(roll) ** 0.25); }
  const pos = p.filter((r) => r.lat != null);
  return {
    p, dur: b - a, dist: d0 != null && d1 != null ? Math.max(0, d1 - d0) : null,
    avgHr: hr.length ? Math.round(avg(hr)) : null, maxHr: max(hr),
    maxSpeed: max(sp), avgCad: cad.length ? avg(cad) : null, maxCad: max(cad),
    avgPower: pw.length ? Math.round(avg(pw)) : null, maxPower: max(pw), np,
    asc: Math.round(asc), desc: Math.round(desc), minAlt: alt.length ? Math.min(...alt) : null, maxAlt: max(alt),
    first: pos[0] ?? null, last: pos.at(-1) ?? null,
    box: pos.length ? { n: Math.max(...pos.map((r) => r.lat)), s: Math.min(...pos.map((r) => r.lat)), e: Math.max(...pos.map((r) => r.lon)), w: Math.min(...pos.map((r) => r.lon)) } : null,
  };
}

const SCI = (deg) => Math.round(deg / SC);

/** Felder einer Sitzung oder Runde aus den Messpunkten neu setzen (Vorlage o, Zeitraum a..b). */
function recompute(o, x, a, b, kind) {
  const m = { ...o, startTime: D(a), totalElapsedTime: r3(b - a), totalTimerTime: r3(b - a) };
  const f = o.totalElapsedTime ? (b - a) / o.totalElapsedTime : 1;
  const put = (k, v) => { if (v == null || !Number.isFinite(v)) delete m[k]; else m[k] = v; };
  if (x.dist != null) m.totalDistance = r3(x.dist);
  put("enhancedAvgSpeed", x.dist != null && b > a ? r3(x.dist / (b - a)) : null);
  put("enhancedMaxSpeed", x.maxSpeed != null ? r3(x.maxSpeed) : null);
  delete m.avgSpeed; delete m.maxSpeed;
  put("avgHeartRate", x.avgHr); put("maxHeartRate", x.maxHr);
  if (x.avgCad != null) { m.avgCadence = Math.round(x.avgCad); m.maxCadence = Math.round(x.maxCad); } else { delete m.avgCadence; delete m.maxCadence; }
  delete m.avgFractionalCadence; delete m.maxFractionalCadence;
  if ("avgPower" in o || x.avgPower) { put("avgPower", x.avgPower); put("maxPower", x.maxPower); put("normalizedPower", x.np); put("totalWork", x.avgPower != null ? Math.round(x.avgPower * (b - a)) : null); }
  if ("totalAscent" in o) { m.totalAscent = x.asc; m.totalDescent = x.desc; }
  if ("enhancedMinAltitude" in o) { put("enhancedMinAltitude", x.minAlt); put("enhancedMaxAltitude", x.maxAlt); }
  for (const k of ["totalCalories", "metabolicCalories", "totalCycles", "totalStrokes", "rearGearShiftCount", "frontGearShiftCount"]) if (o[k] != null) m[k] = Math.round(o[k] * f);
  if (x.first) { m.startPositionLat = SCI(x.first.lat); m.startPositionLong = SCI(x.first.lon); }
  if (x.last) { m.endPositionLat = SCI(x.last.lat); m.endPositionLong = SCI(x.last.lon); }
  if (x.box && "necLat" in o) { m.necLat = SCI(x.box.n); m.necLong = SCI(x.box.e); m.swcLat = SCI(x.box.s); m.swcLong = SCI(x.box.w); }
  // Zeitstempel-Konvention der Uhr beibehalten (Ende oder fester Wert)
  if (o.timestamp && o.startTime && Math.abs(sec(o.timestamp) - (sec(o.startTime) + (o.totalElapsedTime ?? 0))) < 2) m.timestamp = D(b);
  if (kind === "lap") delete m.developerFields;
  return m;
}

function zoneTimes(tpl, recs, a, b) {
  const z = { ...tpl };
  const fill = (key, bKey, field) => {
    if (!tpl[key] || !tpl[bKey]) return;
    const bd = tpl[bKey], out = new Array(tpl[key].length).fill(0);
    for (const r of recs) {
      if (r.t < a || r.t >= b || r[field] == null) continue;
      let k = bd.findIndex((lim) => r[field] <= lim); if (k < 0) k = bd.length;
      out[Math.min(k, out.length - 1)] += 1;
    }
    z[key] = out.map((v) => r3(v));
  };
  fill("timeInHrZone", "hrZoneHighBoundary", "hr");
  fill("timeInPowerZone", "powerZoneHighBoundary", "power");
  delete z.timeInSpeedZone; delete z.timeInCadenceZone;
  return z;
}

// ---------------------------------------------------------------- Schreiben

export function buildMulti(fit, m, { markNew = true } = {}) {
  const S0 = fit.by.sessionMesgs, L0 = fit.by.lapMesgs ?? [], Z0 = fit.by.timeInZoneMesgs ?? [];
  const orig = ranges(m, m.sessions.slice(1).map((s) => s.start));
  const now = ranges(m);
  const lapStart = L0.map((l) => sec(l.startTime));
  const lapEnd = L0.map((l) => sec(l.startTime) + (l.totalElapsedTime ?? 0));
  const tzFor = (ref, idx) => Z0.find((z) => z.referenceMesg === ref && z.referenceIndex === idx);

  const sessions = [], laps = [], sessTz = [], lapTz = [], summary = [];
  now.forEach(([a, b], i) => {
    const s0 = S0[i], changed = Math.abs(a - orig[i][0]) > 0.5 || Math.abs(b - orig[i][1]) > 0.5;
    // Runden dieses Teils: Original-Rundenstarts derselben Sportart innerhalb (a, b) plus a
    // (alte Teil-Starts zaehlen nicht, die waren ja der falsche Wechsel)
    const starts = [a, ...lapStart.filter((t, j) => t > a + 0.5 && t < b - 0.5 && L0[j].sport === s0.sport && !orig.some(([oa]) => Math.abs(oa - t) < 0.6))].sort((p, q) => p - q);
    const uniq = starts.filter((t, j) => j === 0 || t - starts[j - 1] > 0.5);
    const first = laps.length;
    uniq.forEach((la, j) => {
      const lb = j + 1 < uniq.length ? uniq[j + 1] : b;
      const same = L0.findIndex((l, q) => Math.abs(lapStart[q] - la) < 0.6 && Math.abs(lapEnd[q] - lb) < 0.6 && l.sport === s0.sport);
      let lm, tz;
      if (same >= 0) { lm = { ...L0[same] }; tz = tzFor("lap", same); }
      else {
        // Vorlage: Original-Runde desselben Teils, die diesen Start enthaelt, sonst die letzte des Teils
        const own = L0.map((l, q) => q).filter((q) => q >= s0.firstLapIndex && q < s0.firstLapIndex + s0.numLaps);
        const tplIdx = own.find((q) => lapStart[q] <= la + 0.5 && lapEnd[q] > la) ?? (la < orig[i][0] ? own[0] : own.at(-1));
        const tpl = L0[tplIdx];
        lm = recompute(tpl, statsFrom(m.recs, la, lb), la, lb, "lap");
        lm.lapTrigger = j + 1 < uniq.length ? (L0[lapStart.findIndex((t) => Math.abs(t - lb) < 0.6)]?.lapTrigger ?? tpl.lapTrigger) : "sessionEnd";
        const z = tzFor("lap", tplIdx); tz = z ? zoneTimes(z, m.recs, la, lb) : null;
      }
      lm.messageIndex = laps.length; lm.sport = s0.sport; lm.subSport = s0.subSport;
      laps.push(lm); lapTz.push(tz ? { ...tz, referenceIndex: lm.messageIndex } : null);
    });
    let sm;
    const sx = statsFrom(m.recs, a, b);
    if (!changed) sm = { ...s0 };
    else sm = recompute(s0, sx, a, b, "session");
    sm.firstLapIndex = first; sm.numLaps = laps.length - first; sm.messageIndex = i;
    sessions.push(sm);
    const z = tzFor("session", i); sessTz.push(z ? (changed ? zoneTimes(z, m.recs, a, b) : { ...z }) : null);
    summary.push({ sport: s0.sport, subSport: s0.subSport, a, b, changed, dist: sm.totalDistance ?? null, dur: b - a, avgHr: sm.avgHeartRate ?? null,
      origDist: s0.totalDistance ?? null, origDur: s0.totalElapsedTime ?? null });
  });

  const list = [];
  let sDone = false, lDone = false;
  const num = (n) => fit.list.find((x) => x.name === n)?.num;
  for (const x of fit.list) {
    const ref = x.name === "timeInZone" ? x.m.referenceMesg : null;
    if (x.name === "session" || ref === "session") {
      if (!sDone) { sessions.forEach((sm, i) => { list.push({ num: num("session"), name: "session", m: sm }); if (sessTz[i]) list.push({ num: num("timeInZone"), name: "timeInZone", m: sessTz[i] }); }); sDone = true; }
      continue;
    }
    if (x.name === "lap" || ref === "lap") {
      if (!lDone) { laps.forEach((lm, i) => { list.push({ num: num("lap"), name: "lap", m: lm }); if (lapTz[i]) list.push({ num: num("timeInZone"), name: "timeInZone", m: lapTz[i] }); }); lDone = true; }
      continue;
    }
    if (x.name === "fileId" && markNew && x.m.timeCreated instanceof Date) { list.push({ ...x, m: { ...x.m, timeCreated: new Date(x.m.timeCreated.getTime() + 1000) } }); continue; }
    list.push(x);
  }
  return { list, sessions, laps, summary };
}

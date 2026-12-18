// Schwimmen: Bahnen und Runden einer Beckenschwimm-Aktivitaet bearbeiten (ohne DOM).
//
// Arbeitszustand: { pool, lengths: [{ start, dur, type, stroke, strokes, cadence, lapStart, src, lapSrc }] }
//  - start/dur in Sekunden (start = Unix-Zeit), type "active" | "idle" (Pause)
//  - lapStart: an dieser Bahn beginnt eine Runde (die erste Bahn immer)
//  - src/lapSrc: Index der Original-Bahn/-Runde, deren uebrige Felder uebernommen werden
// Alle Bearbeitungen aendern nur die Bahnen; Runden und Sitzung werden beim Schreiben neu berechnet.

export const STROKES = ["freestyle", "backstroke", "breaststroke", "butterfly", "drill", "im"];

const sec = (d) => (d instanceof Date ? d.getTime() / 1000 : d);

/** Liest Bahnen und Runden aus einer gelesenen FIT-Datei (readFit). */
export function swimFromFit(fit) {
  const s = fit.by.sessionMesgs?.[0];
  const L = fit.by.lengthMesgs ?? [];
  if (!s || s.subSport !== "lapSwimming" || !L.length) throw new Error("not-pool-swim");
  const laps = fit.by.lapMesgs ?? [];
  const lapOf = (i) => laps.findIndex((l) => i >= l.firstLengthIndex && i < l.firstLengthIndex + l.numLengths);
  const lengths = L.map((l, i) => {
    const li = lapOf(i);
    return {
      start: sec(l.startTime), dur: l.totalElapsedTime ?? l.totalTimerTime ?? 0,
      type: l.lengthType === "idle" ? "idle" : "active",
      stroke: l.swimStroke ?? null, strokes: l.totalStrokes ?? 0, cadence: l.avgSwimmingCadence ?? null,
      lapStart: i === 0 || (li >= 0 && laps[li].firstLengthIndex === i),
      src: i, lapSrc: li >= 0 ? li : 0,
    };
  });
  const hr = (fit.by.recordMesgs ?? []).filter((r) => r.heartRate > 0).map((r) => ({ t: sec(r.timestamp), hr: r.heartRate }));
  return { pool: s.poolLength ?? 25, lengths, hr };
}

export const clone = (st) => ({ ...st, lengths: st.lengths.map((l) => ({ ...l })) });

// ---------------------------------------------------------------- Bearbeitungen
// Jede Funktion bekommt einen Zustand und liefert einen neuen.

/** Bahn i in n gleich lange Bahnen teilen (z. B. Wende nicht erkannt). */
export function splitLength(st, i, n) {
  n = Math.max(2, Math.min(10, Math.round(n)));
  const st2 = clone(st), l = st2.lengths[i];
  const parts = [];
  for (let k = 0; k < n; k++) {
    const strokes = Math.floor(l.strokes / n) + (k < l.strokes % n ? 1 : 0);
    parts.push({ ...l, start: l.start + (l.dur / n) * k, dur: l.dur / n, strokes, lapStart: k === 0 && l.lapStart });
  }
  st2.lengths.splice(i, 1, ...parts);
  return st2;
}

/** Bahnen i..j (inklusive) zu einer zusammenfuehren (z. B. Wende zu viel erkannt). */
export function mergeLengths(st, i, j) {
  if (j <= i) return st;
  const st2 = clone(st), part = st2.lengths.slice(i, j + 1);
  const act = part.filter((l) => l.type === "active");
  const dur = part.at(-1).start + part.at(-1).dur - part[0].start;
  const main = (act.length ? act : part).reduce((a, b) => (b.dur > a.dur ? b : a));
  const cadW = act.filter((l) => l.cadence != null);
  const m = {
    ...part[0], dur,
    type: act.length ? "active" : "idle",
    stroke: main.stroke,
    strokes: act.reduce((a, l) => a + l.strokes, 0),
    cadence: cadW.length ? Math.round(cadW.reduce((a, l) => a + l.cadence * l.dur, 0) / cadW.reduce((a, l) => a + l.dur, 0)) : null,
    src: main.src,
  };
  st2.lengths.splice(i, j - i + 1, m);
  return st2;
}

/** Lage fuer die Bahnen in idx setzen. */
export function setStroke(st, idx, stroke) {
  const st2 = clone(st);
  for (const i of idx) if (st2.lengths[i].type === "active") st2.lengths[i].stroke = stroke;
  return st2;
}

/** Bahnen als Pause (keine Bahn) oder wieder als geschwommene Bahn markieren. */
export function setType(st, idx, type) {
  const st2 = clone(st);
  for (const i of idx) {
    const l = st2.lengths[i];
    if (l.type === type) continue;
    l.type = type;
    if (type === "active") {
      const nb = st2.lengths.slice(0, i).reverse().find((x) => x.type === "active") ?? st2.lengths.find((x) => x.type === "active");
      l.stroke = l.stroke ?? nb?.stroke ?? "freestyle";
      if (l.cadence == null) l.cadence = nb?.cadence ?? null;
    }
  }
  return st2;
}

/** An Bahn i eine neue Runde beginnen lassen oder die Rundengrenze entfernen (Runde mit der vorigen zusammenfuehren). */
export function toggleLap(st, i) {
  if (i <= 0) return st;
  const st2 = clone(st);
  st2.lengths[i].lapStart = !st2.lengths[i].lapStart;
  return st2;
}

/** Beckenlaenge aendern (alle Distanzen und Tempi werden neu berechnet). */
export function setPool(st, pool) {
  return { ...clone(st), pool: Math.max(10, Math.min(100, Number(pool) || st.pool)) };
}

// ---------------------------------------------------------------- Auswertung

export const lapRanges = (st) => {
  const r = [];
  st.lengths.forEach((l, i) => { if (i === 0 || l.lapStart) r.push({ a: i, b: i }); else r.at(-1).b = i; });
  return r;
};

function avgHr(hr, t0, t1) {
  const v = hr.filter((x) => x.t >= t0 && x.t <= t1).map((x) => x.hr);
  return v.length ? { avg: Math.round(v.reduce((a, b) => a + b) / v.length), max: Math.max(...v) } : null;
}

/** Kennzahlen fuer eine Gruppe von Bahnen. */
export function stats(st, part, hr = st.hr ?? []) {
  const act = part.filter((l) => l.type === "active");
  const time = part.reduce((a, l) => a + l.dur, 0);
  const activeTime = act.reduce((a, l) => a + l.dur, 0);
  const strokes = act.reduce((a, l) => a + l.strokes, 0);
  const dist = act.length * st.pool;
  const strokesSet = [...new Set(act.map((l) => l.stroke).filter(Boolean))];
  const cad = act.filter((l) => l.cadence != null);
  const h = part.length ? avgHr(hr, part[0].start, part.at(-1).start + part.at(-1).dur) : null;
  return {
    lengths: part.length, active: act.length, dist, time, activeTime, strokes,
    stroke: strokesSet.length === 1 ? strokesSet[0] : strokesSet.length ? "mixed" : null,
    swolf: act.length ? Math.round(act.reduce((a, l) => a + l.dur + l.strokes, 0) / act.length) : null,
    spl: act.length ? strokes / act.length : null,
    pace100: dist ? (activeTime / dist) * 100 : null,
    maxSpeed: act.length ? Math.max(...act.map((l) => st.pool / l.dur)) : null,
    cadence: cad.length ? Math.round(cad.reduce((a, l) => a + l.cadence * l.dur, 0) / cad.reduce((a, l) => a + l.dur, 0)) : null,
    hr: h,
  };
}

// ---------------------------------------------------------------- Schreiben

const r3 = (v) => Math.round(v * 1000) / 1000;
const D = (s) => new Date(Math.round(s * 1000));

/**
 * Baut die Nachrichtenliste der neuen FIT-Datei.
 * Bahnen, Runden und Sitzungswerte werden ersetzt, alles andere (Puls, Ereignisse, Geraet …) bleibt.
 */
export function buildSwim(fit, st, { markNew = true } = {}) {
  const L0 = fit.by.lengthMesgs, P0 = fit.by.lapMesgs ?? [], S0 = fit.by.sessionMesgs[0];
  const hr = st.hr ?? [];
  // Zeitstempel-Konvention der Uhr beibehalten (manche Uhren schreiben Ende, der FR970 den Sitzungsstart)
  const endTs = (o) => o.timestamp && o.startTime && Math.abs(sec(o.timestamp) - (sec(o.startTime) + (o.totalElapsedTime ?? 0))) < 2;
  const tsFor = (o, start, dur) => (endTs(o) ? D(start + dur) : o.timestamp);

  const lengths = st.lengths.map((l, i) => {
    const o = L0[l.src] ?? L0[0];
    const m = { ...o, messageIndex: i, startTime: D(l.start), totalElapsedTime: r3(l.dur), totalTimerTime: r3(l.dur),
      timestamp: tsFor(o, l.start, l.dur), event: "length", eventType: "stop" };
    if (l.type === "active") {
      Object.assign(m, { lengthType: "active", swimStroke: l.stroke ?? "freestyle", totalStrokes: l.strokes, avgSpeed: r3(st.pool / l.dur) });
      if (l.cadence != null) m.avgSwimmingCadence = l.cadence;
    } else {
      m.lengthType = "idle";
      for (const k of ["swimStroke", "totalStrokes", "avgSpeed", "avgSwimmingCadence", "totalCalories"]) delete m[k];
    }
    return m;
  });

  const total = stats(st, st.lengths, hr);
  const calShare = (part, key) => {
    const v = S0[key]; if (v == null || !total.time) return undefined;
    return Math.round((v * part.reduce((a, l) => a + l.dur, 0)) / total.time);
  };
  const summary = (base, x, part) => {
    const m = { ...base, totalElapsedTime: r3(x.time), totalTimerTime: r3(x.time), totalDistance: x.dist, totalCycles: x.strokes,
      numLengths: x.lengths, numActiveLengths: x.active, enhancedAvgSpeed: x.activeTime ? r3(x.dist / x.activeTime) : 0,
      enhancedMaxSpeed: x.maxSpeed != null ? r3(x.maxSpeed) : 0, avgSwolf: x.swolf ?? undefined,
      avgStrokesPerLength: x.spl != null ? Math.round(x.spl * 10) / 10 : undefined, avgCadence: x.cadence ?? undefined };
    if ("activeTime" in base) m.activeTime = r3(x.activeTime);
    for (const k of ["avgSpeed", "maxSpeed"]) delete m[k];
    if (x.hr) { m.avgHeartRate = x.hr.avg; m.maxHeartRate = x.hr.max; }
    if (part) { const c = calShare(part, "totalCalories"); if (c != null) m.totalCalories = c; const mc = calShare(part, "metabolicCalories"); if (mc != null && "metabolicCalories" in base) m.metabolicCalories = mc; }
    return m;
  };

  const laps = lapRanges(st).map((r, k) => {
    const part = st.lengths.slice(r.a, r.b + 1), x = stats(st, part, hr);
    const o = P0[part[0].lapSrc] ?? P0[0] ?? { event: "lap", eventType: "stop" };
    const m = summary(o, x, part);
    Object.assign(m, { messageIndex: k, startTime: D(part[0].start), timestamp: tsFor(o, part[0].start, x.time), firstLengthIndex: r.a,
      event: "lap", eventType: "stop", lapTrigger: o.lapTrigger ?? "manual" });
    if (x.stroke) m.swimStroke = x.stroke; else delete m.swimStroke;
    if (!x.hr) { delete m.avgHeartRate; delete m.maxHeartRate; }
    return m;
  });

  // Sitzung: Zeiten (Timer/Gesamt) unveraendert lassen, nur Bahn-abhaengige Werte neu
  const sess = summary(S0, total, null);
  Object.assign(sess, { totalElapsedTime: S0.totalElapsedTime, totalTimerTime: S0.totalTimerTime, numLaps: laps.length, poolLength: st.pool,
    avgHeartRate: S0.avgHeartRate, maxHeartRate: S0.maxHeartRate });
  if (S0.enhancedAvgSpeed != null && S0.totalTimerTime && Math.abs(S0.enhancedAvgSpeed - S0.totalDistance / S0.totalTimerTime) < 0.01)
    sess.enhancedAvgSpeed = r3(total.dist / S0.totalTimerTime); // so rechnet die Uhr

  const list = [];
  let lenDone = false, lapDone = false;
  for (const x of fit.list) {
    if (x.name === "length") { if (!lenDone) { lengths.forEach((m) => list.push({ num: x.num, name: "length", m })); lenDone = true; } continue; }
    if (x.name === "lap") { if (!lapDone) { laps.forEach((m) => list.push({ num: x.num, name: "lap", m })); lapDone = true; } continue; }
    if (x.name === "session") { list.push({ ...x, m: sess }); continue; }
    if (x.name === "fileId" && markNew && x.m.timeCreated instanceof Date) { list.push({ ...x, m: { ...x.m, timeCreated: new Date(x.m.timeCreated.getTime() + 1000) } }); continue; }
    list.push(x);
  }
  return { list, laps, lengths, session: sess, total };
}

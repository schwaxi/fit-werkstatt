// Krafttraining: Saetze einer Aufzeichnung bearbeiten (ohne DOM).
//
// Arbeitszustand: { sets: [{ start, dur, type, cat, sub, reps, weight, src, exEdited }], hr }
//  - type "active" (Satz) | "rest" (Pause)
//  - cat: Uebungs-Kategorie (z. B. "pushUp"), sub: Nummer der genauen Uebung in der Kategorie (oder null)
//  - exEdited: Uebung wurde geaendert -> nur diese eine Uebung schreiben (statt der drei Vorschlaege der Uhr)
import { Profile } from "@garmin/fitsdk";

const sec = (d) => (d instanceof Date ? d.getTime() / 1000 : d);
const T = Profile.types;

/** Alle Kategorien [{cat, names: [{sub, name}]}] aus dem FIT-Profil. */
export const CATEGORIES = Object.entries(T.exerciseCategory)
  .filter(([k, v]) => v !== "unknown" && Number(k) < 65000)
  .map(([, cat]) => ({ cat, names: Object.entries(T[cat + "ExerciseName"] ?? {}).map(([sub, name]) => ({ sub: Number(sub), name })) }));

export const exName = (cat, sub) => (cat && sub != null ? T[cat + "ExerciseName"]?.[sub] ?? null : null);

export function strengthFromFit(fit) {
  const s = fit.by.sessionMesgs?.[0];
  const S = fit.by.setMesgs ?? [];
  if (!s || !S.length) throw new Error("not-strength");
  const sets = S.map((m, i) => ({
    start: sec(m.startTime), dur: m.duration ?? 0,
    type: m.setType === "rest" ? "rest" : "active",
    cat: Array.isArray(m.category) ? m.category[0] ?? null : m.category ?? null,
    sub: Array.isArray(m.categorySubtype) ? m.categorySubtype[0] ?? null : m.categorySubtype ?? null,
    alt: Array.isArray(m.category) ? m.category.slice(1).map((c, k) => ({ cat: c, sub: m.categorySubtype?.[k + 1] ?? null })) : [],
    reps: m.repetitions ?? null, weight: m.weight ?? null, src: i, exEdited: false,
  }));
  for (const x of sets) if (x.cat === "unknown") x.cat = null;
  const hr = (fit.by.recordMesgs ?? []).filter((r) => r.heartRate > 0).map((r) => ({ t: sec(r.timestamp), hr: r.heartRate }));
  return { sets, hr };
}

export const clone = (st) => ({ ...st, sets: st.sets.map((x) => ({ ...x })) });

// ---------------------------------------------------------------- Bearbeitungen

/** Uebung fuer die Saetze in idx setzen. */
export function setExercise(st, idx, cat, sub = null) {
  const st2 = clone(st);
  for (const i of idx) { const x = st2.sets[i]; if (x.type !== "active") continue; Object.assign(x, { cat, sub, exEdited: true }); }
  return st2;
}
/** Wiederholungen / Gewicht (kg) setzen; null = leer. */
export function setValue(st, idx, key, v) {
  const st2 = clone(st);
  for (const i of idx) if (st2.sets[i].type === "active") st2.sets[i][key] = v;
  return st2;
}
/** Als Satz oder als Pause markieren. Pausen gehen in benachbarten Pausen auf. */
export function setType(st, idx, type) {
  let st2 = clone(st);
  for (const i of idx) {
    const x = st2.sets[i];
    if (x.type === type) continue;
    x.type = type;
    if (type === "active") { x.reps = x.reps ?? 0; x.weight = x.weight ?? 0; }
  }
  if (type === "rest") st2 = joinRests(st2);
  return st2;
}
/** Aufeinanderfolgende Pausen zu einer zusammenfassen. */
export function joinRests(st) {
  const out = [];
  for (const x of st.sets) {
    const p = out.at(-1);
    if (p && p.type === "rest" && x.type === "rest") p.dur = x.start + x.dur - p.start;
    else out.push({ ...x });
  }
  return { ...st, sets: out };
}
/** Satz i in n gleich lange Teile teilen (Wiederholungen werden aufgeteilt). */
export function splitSet(st, i, n = 2) {
  n = Math.max(2, Math.min(10, Math.round(n)));
  const st2 = clone(st), x = st2.sets[i], parts = [];
  for (let k = 0; k < n; k++) {
    const reps = x.reps == null ? null : Math.floor(x.reps / n) + (k < x.reps % n ? 1 : 0);
    parts.push({ ...x, start: x.start + (x.dur / n) * k, dur: x.dur / n, reps });
  }
  st2.sets.splice(i, 1, ...parts);
  return st2;
}
/** Saetze i..j zu einem zusammenfuehren (Wiederholungen addiert, Uebung vom ersten Satz). */
export function mergeSets(st, i, j) {
  if (j <= i) return st;
  const st2 = clone(st), part = st2.sets.slice(i, j + 1);
  const act = part.filter((x) => x.type === "active");
  const first = act[0] ?? part[0];
  const m = { ...first, start: part[0].start, dur: part.at(-1).start + part.at(-1).dur - part[0].start,
    type: act.length ? "active" : "rest",
    reps: act.some((x) => x.reps != null) ? act.reduce((a, x) => a + (x.reps ?? 0), 0) : null };
  st2.sets.splice(i, j - i + 1, m);
  return st2;
}

// ---------------------------------------------------------------- Auswertung

export function stats(st, part = st.sets) {
  const act = part.filter((x) => x.type === "active");
  const byEx = new Map();
  for (const x of act) {
    const k = (x.cat ?? "") + "|" + (x.sub ?? "");
    const e = byEx.get(k) ?? { cat: x.cat, sub: x.sub, sets: 0, reps: 0, maxW: 0 };
    e.sets++; e.reps += x.reps ?? 0; e.maxW = Math.max(e.maxW, x.weight ?? 0);
    byEx.set(k, e);
  }
  return {
    sets: act.length, reps: act.reduce((a, x) => a + (x.reps ?? 0), 0),
    activeTime: act.reduce((a, x) => a + x.dur, 0), time: part.reduce((a, x) => a + x.dur, 0),
    volume: act.reduce((a, x) => a + (x.reps ?? 0) * (x.weight ?? 0), 0),
    exercises: [...byEx.values()],
  };
}

export function hrOf(st, x) {
  const v = st.hr.filter((h) => h.t >= x.start && h.t < x.start + x.dur).map((h) => h.hr);
  return v.length ? { avg: Math.round(v.reduce((a, b) => a + b) / v.length), max: Math.max(...v) } : null;
}

// ---------------------------------------------------------------- Schreiben

const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * Neue Nachrichtenliste: Saetze (mit ihren Puls-Zonen) werden ersetzt, Sitzungswerte angepasst,
 * alles andere bleibt.
 */
export function buildStrength(fit, st, { markNew = true } = {}) {
  const S0 = fit.by.setMesgs, sess0 = fit.by.sessionMesgs[0];
  const tz0 = (fit.by.timeInZoneMesgs ?? []).find((z) => z.referenceMesg === "set");
  const zoneTime = (x) => {
    if (!tz0?.hrZoneHighBoundary || !tz0.timeInHrZone) return null;
    const b = tz0.hrZoneHighBoundary, z = new Array(tz0.timeInHrZone.length).fill(0);
    const v = st.hr.filter((h) => h.t >= x.start && h.t < x.start + x.dur);
    for (const h of v) { let k = b.findIndex((lim) => h.hr <= lim); if (k < 0) k = b.length; z[Math.min(k, z.length - 1)] += 1; }
    const sum = z.reduce((a, c) => a + c, 0);
    return sum ? z.map((c) => r3((c / sum) * x.dur)) : z;
  };

  const sets = st.sets.map((x, i) => {
    const o = S0[x.src] ?? S0[0];
    const m = { ...o, messageIndex: i, startTime: new Date(Math.round(x.start * 1000)), duration: r3(x.dur) };
    if (x.type === "active") {
      m.setType = "active";
      m.repetitions = x.reps ?? undefined;
      m.weight = x.weight ?? 0;
      if (x.exEdited || o.setType !== "active") {
        if (x.cat) { m.category = [x.cat]; if (x.sub != null) m.categorySubtype = [x.sub]; else delete m.categorySubtype; }
        else { delete m.category; delete m.categorySubtype; }
      }
    } else {
      m.setType = "rest";
      for (const k of ["repetitions", "weight", "category", "categorySubtype", "weightDisplayUnit"]) delete m[k];
    }
    return m;
  });
  const tzs = tz0 ? st.sets.map((x, i) => ({ ...tz0, referenceIndex: i, timeInHrZone: zoneTime(x) ?? tz0.timeInHrZone })) : [];

  const tot = stats(st);
  const sess = { ...sess0, totalCycles: tot.reps };
  if ("activeTime" in sess0) sess.activeTime = r3(tot.activeTime);

  const list = [];
  let done = false;
  const setNum = fit.list.find((x) => x.name === "set")?.num, tzNum = fit.list.find((x) => x.name === "timeInZone")?.num;
  for (const x of fit.list) {
    const isSetTz = x.name === "timeInZone" && x.m.referenceMesg === "set";
    if (x.name === "set" || isSetTz) {
      if (!done) {
        sets.forEach((m, i) => { list.push({ num: setNum, name: "set", m }); if (tzs[i]) list.push({ num: tzNum, name: "timeInZone", m: tzs[i] }); });
        done = true;
      }
      continue;
    }
    if (x.name === "session") { list.push({ ...x, m: sess }); continue; }
    if (x.name === "fileId" && markNew && x.m.timeCreated instanceof Date) { list.push({ ...x, m: { ...x.m, timeCreated: new Date(x.m.timeCreated.getTime() + 1000) } }); continue; }
    list.push(x);
  }
  return { list, sets, session: sess, total: tot };
}

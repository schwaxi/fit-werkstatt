// Test mit einer echten Aktivitaet: 10 Minuten kuenstlich herausschneiden,
// als "Begleitung" dient das Original mit veraendertem Puls, verschobener Uhr
// und etwas anderer Distanz. Danach Ergebnis gegen das Original pruefen.
// Aufruf: node test/run-merge.test.mjs <aktivitaet.fit> [ausgabe.fit]
import fs from "fs";
import assert from "assert/strict";
import { readFit, writeFit } from "../js/fit-io.js";
import { trackFromFit, trackFromGpx } from "../js/track.js";
import { analyze, buildMerge, setGradeMode, setSegMode } from "../js/modules/run-merge.js";

const file = process.argv[2];
if (!file) { console.log("Aufruf: node test/run-merge.test.mjs <aktivitaet.fit> [ausgabe.fit]"); process.exit(0); }
const orig = readFit(fs.readFileSync(file));
const recs = orig.by.recordMesgs;
const T = (r) => r.timestamp.getTime() / 1000;

// Schnittfenster: Minute 24 bis 34 nach Start
const c0 = T(recs[0]) + 24 * 60, c1 = c0 + 600;
const before = recs.filter((r) => T(r) < c0).at(-1), afterR = recs.find((r) => T(r) >= c1);
const cutDist = afterR.distance - before.distance;

// "Meine" Datei mit Luecke bauen
const cut = { ...orig, list: [], by: { ...orig.by } };
cut.list = orig.list.filter((x) => !(x.name === "record" && T(x.m) > T(before) && T(x.m) < T(afterR)))
  .map((x) => (x.name === "record" && T(x.m) >= T(afterR) && x.m.distance != null ? { ...x, m: { ...x.m, distance: x.m.distance - cutDist } } : x));
cut.by.recordMesgs = cut.list.filter((x) => x.name === "record").map((x) => x.m);
const evT = orig.by.eventMesgs.find((e) => e.event === "timer");
cut.by.eventMesgs = [...orig.by.eventMesgs, { ...evT, timestamp: before.timestamp, eventType: "stopAll" }, { ...evT, timestamp: afterR.timestamp, eventType: "start" }]
  .sort((a, b) => a.timestamp - b.timestamp);

// "Begleitung": Original, Puls -8, Uhr +3 s, Distanz +2 %
const colTrack = trackFromFit(orig);
colTrack.pts = colTrack.pts.map((p) => ({ ...p, t: p.t + 3, hr: p.hr ? p.hr - 8 : p.hr, dist: p.dist * 1.02, speed: p.speed * 1.02 }));

const an = analyze(cut, colTrack);
const gap = an.segments.find((s) => s.kind === "gap" && Math.abs(s.a - T(before)) < 2);
console.log("Zeitversatz", an.offset, "| Distanzfaktor", an.factor.toFixed(4), "| Puls-Modell", an.hrModel, "| Kadenz", an.cadRatio.toFixed(3));
console.log("Abschnitte", an.segments.map((s) => `${s.kind} ${new Date(s.a * 1000).toISOString().slice(11, 19)} ${((s.b - s.a) / 60).toFixed(1)}min ${s.dist.toFixed(0)}m sel=${s.selected} gurt=${(s.strap * 100).toFixed(0)}%`));
assert.equal(an.offset, 3, "Zeitversatz erkannt");
assert.ok(Math.abs(an.factor - 1 / 1.02) < 0.002, "Distanzfaktor");
assert.ok(gap && gap.selected, "kuenstliche Luecke vorausgewaehlt");

const truth = new Map(recs.map((r) => [T(r), r]));
for (const useStrap of [false, true]) {
  const res = buildMerge(cut, an, { useStrap });
  const fills = res.meta.map((m, i) => [m, res.recs[i]]).filter(([m]) => m.src === "fill" && m.seg === gap.id);
  const err = fills.map(([m, r]) => Math.abs(r.heartRate - truth.get(m.t).heartRate));
  const mae = err.reduce((a, b) => a + b, 0) / err.length;
  console.log(`Puls ${useStrap ? "Gurt" : "Modell"}: Quellen`, res.hrStats, "mittl. Fehler", mae.toFixed(1), "bpm");
  console.log("  Distanz", res.summary.distance.toFixed(0), "(Original", orig.by.sessionMesgs[0].totalDistance.toFixed(0) + ")",
    "Timer", res.summary.timer.toFixed(0), "s (Original", orig.by.sessionMesgs[0].totalTimerTime.toFixed(0) + ")", "Runden", res.laps.length, "Pausen", res.pauses.length);
  assert.ok(Math.abs(res.summary.distance - orig.by.sessionMesgs[0].totalDistance) < 30, "Distanz wiederhergestellt");
  assert.ok(mae < (useStrap ? 3 : 6), "Puls plausibel");
  const bytes = writeFit(res.list);
  const back = readFit(bytes);
  assert.equal(back.errors.length, 0, "neue Datei lesbar");
  assert.equal(back.by.recordMesgs.length, res.recs.length);
  if (useStrap && process.argv[3]) { fs.writeFileSync(process.argv[3], bytes); console.log("geschrieben:", process.argv[3]); }
}

// GPX-Weg: Begleitung als GPX
const gpx = `<?xml version="1.0"?><gpx creator="StravaGPX" xmlns:gpxtpx="x"><trk><trkseg>` +
  trackFromFit(orig).pts.filter((p) => p.lat != null).map((p) => `<trkpt lat="${p.lat}" lon="${p.lon}"><ele>${p.alt}</ele><time>${new Date(p.t * 1000).toISOString()}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${p.hr}</gpxtpx:hr><gpxtpx:cad>${Math.round(p.cad)}</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>`).join("") +
  `</trkseg></trk></gpx>`;
const g = trackFromGpx(gpx);
const anG = analyze(cut, g);
const resG = buildMerge(cut, anG, { useStrap: false });
console.log("GPX: Punkte", g.pts.length, "Faktor", anG.factor.toFixed(3), "Distanz", resG.summary.distance.toFixed(0), "Puls", resG.hrStats);
assert.ok(Math.abs(resG.summary.distance - orig.by.sessionMesgs[0].totalDistance) < 60, "GPX-Distanz");

// Routen-Modus: GPX ohne Zeitstempel (Strava-Route)
const route = gpx.replace(/<time>[^<]*<\/time>/g, "").replace(/<extensions>[\s\S]*?<\/extensions>/g, "");
const r = trackFromGpx(route);
assert.equal(r.kind, "route");
const anR = analyze(cut, r);
const segR = anR.segments.find((s) => Math.abs(s.min - T(before)) < 2);
assert.ok(segR && segR.selected, "Routen-Abschnitt gefunden");
const resR = buildMerge(cut, anR, {});
console.log("Route: Abschnitt", segR.dist.toFixed(0), "m (wahr", cutDist.toFixed(0) + ")", "Distanz", resR.summary.distance.toFixed(0), "Puls", resR.hrStats);
assert.ok(Math.abs(segR.dist - cutDist) < 40, "Routen-Distanz");
assert.equal(readFit(writeFit(resR.list)).errors.length, 0);

// Tempo nach Steigung: Zeitpunkte in der Luecke gegen die echten Zeiten (alle 100 m)
console.log("Steigungs-Einfluss", anR.grade.alpha.toFixed(2), anR.grade.source, "(n=" + anR.grade.n + ")");
const truePts = trackFromFit(orig).pts.filter((p) => p.t > T(before) && p.t < T(afterR));
const timeErr = () => {
  const P = segR.pts, d0 = P[0].dist, md0 = truePts[0].dist; let s = 0, n = 0;
  for (const tp of truePts) {
    if ((tp.dist - md0) % 100 > 3) continue;
    const want = tp.dist - md0 + d0; const q = P.find((p) => p.dist >= want); if (!q) continue;
    s += Math.abs(q.t - tp.t); n++;
  }
  return s / n;
};
setGradeMode(anR, false); const eFlat = timeErr();
setGradeMode(anR, true); const eGrade = timeErr();
console.log("mittl. Zeitfehler: gleichmaessig", eFlat.toFixed(1), "s | nach Steigung", eGrade.toFixed(1), "s");
assert.ok(eGrade <= eFlat * 1.05, "Steigungsmodell nicht schlechter");

// Nicht gemeinsam gelaufen: Begleitung 10 % langsamer (gleicher Start, danach immer weiter zurueck)
const slow = trackFromFit(orig);
const s0 = slow.pts[0].t;
slow.pts = slow.pts.map((p) => ({ ...p, t: s0 + (p.t - s0) * 1.1, speed: p.speed / 1.1, hr: p.hr ? p.hr - 8 : p.hr }));
const anS = analyze(cut, slow);
const segS = anS.segments.find((s) => Math.abs(s.min - T(before)) < 2);
console.log("Langsamer: Versatz", anS.offset, "| Abschnitt", segS.mode, "Rand", segS.edge, "m", "Tempo-Verhaeltnis", segS.paceRatio?.toFixed(3), "| Strecke", segS.dist.toFixed(0), "m (wahr", cutDist.toFixed(0) + ")");
assert.equal(segS.mode, "spatial", "raeumliche Zuordnung automatisch");
assert.ok(segS.selected, "vorausgewaehlt");
assert.ok(Math.abs(segS.paceRatio - 1.1) < 0.03, "Tempo-Verhaeltnis ~1,1");
const resS = buildMerge(cut, anS, {});
console.log("  Distanz", resS.summary.distance.toFixed(0), "Timer", resS.summary.timer, "(Original", orig.by.sessionMesgs[0].totalTimerTime.toFixed(0) + ")");
assert.ok(Math.abs(resS.summary.distance - orig.by.sessionMesgs[0].totalDistance) < 40, "Distanz raeumlich");
// Zum Vergleich falsch: zeitgleich
setSegMode(anS, segS, "time");
const resT = buildMerge(cut, anS, {});
console.log("  zeitgleich (falsch) waere:", resT.summary.distance.toFixed(0), "m");
setSegMode(anS, segS, "spatial");
console.log("Alle Tests bestanden.");

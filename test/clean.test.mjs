// Aufruf: node test/clean.test.mjs <aktivitaet.fit> [out.fit]
import fs from "fs";
import assert from "assert/strict";
import { readFit, writeFit } from "../js/fit-io.js";
import { cleanFromFit, applyOps, detect, stats, rangeOf, zoneTimes, buildClean, axisFromRecs } from "../js/modules/clean-edit.js";

// ------------------------------------------------ Kunstspuren fuer die Regeln (ohne FIT)
const mk = (vals) => vals.map((hr, i) => ({ t: 1700000000 + i, hr, d: null }));
const ramp = (n) => Array.from({ length: n }, (_, i) => 120 + Math.round(12 * Math.sin(i / 15)));

const base = ramp(240);
assert.equal(detect(mk(base), base, {}).length, 0, "ruhiger Verlauf ohne Befund");

// Spitze: zwei Samples weit zu hoch
const sp = base.slice(); sp[100] = 205; sp[101] = 210;
let f = detect(mk(sp), sp, {});
assert.equal(f.length, 1);
assert.equal(f[0].kind, "spike"); assert.deepEqual([f[0].a, f[0].b], [100, 101]);
// interpolieren: Werte liegen wieder dazwischen, kein Befund mehr
let e = applyOps(mk(sp), [{ a: 100, b: 101, mode: "interp" }]);
assert.ok(e[100] > 100 && e[100] < 140 && e[101] > 100 && e[101] < 140, "interpoliert " + e.slice(99, 103));
assert.equal(detect(mk(sp), e, {}).length, 0);

// unmoeglicher Wert
const rg = base.slice(); rg[50] = 250; rg[51] = 255;
f = detect(mk(rg), rg, {});
assert.equal(f[0].kind, "range"); assert.deepEqual([f[0].a, f[0].b], [50, 51]); assert.equal(f[0].action, "invalid");
e = applyOps(mk(rg), [{ a: 50, b: 51, mode: "invalid" }]);
assert.equal(e[50], null); assert.equal(e[51], null);
assert.equal(detect(mk(rg), e, {}).length, 0);

// ueber Maximalpuls: laenger anhaltend hoch (keine Spitze, sondern eine Etage)
const alt = (n, v) => Array.from({ length: n }, (_, i) => v + (i % 2));
const hi = [...alt(60, 150), ...alt(30, 175), ...alt(60, 150)];
f = detect(mk(hi), hi, { hrMax: 170 });
assert.equal(f.length, 1); assert.equal(f[0].kind, "high"); assert.deepEqual([f[0].a, f[0].b], [60, 89]);
assert.equal(detect(mk(hi), hi, {}).length, 0);

// Stillstand ueber 60 s
const fl = ramp(200); for (let i = 100; i < 165; i++) fl[i] = fl[100];
f = detect(mk(fl), fl, {});
assert.ok(f.some((x) => x.kind === "flat" && x.a <= 100 && x.b >= 164), "Stillstand gefunden");

// Puls-Sprung: kurzer, schneller Anstieg weit ueber die Umgebung, schnell wieder unten
const sp2 = [...alt(120, 140), 157, 169, 176, 179, 186, 195, 199, 199, 199, 199, 199, 193, 193, 193, 193, 183, 167, 155, 147, ...alt(120, 140)];
f = detect(mk(sp2), sp2, {});
assert.equal(f.length, 1, "nur der Sprung: " + JSON.stringify(f.map((x) => [x.kind, x.a, x.b])));
assert.equal(f[0].kind, "surge"); assert.equal(f[0].action, "invalid");
assert.ok(f[0].a <= 120 && f[0].b >= 136, "Bereich umfasst die ganze Kurve: " + f[0].a + "-" + f[0].b);
assert.ok(Math.abs(f[0].max - 199) < 1e-9);
// ungueltig setzen: kein Befund mehr
const e4 = applyOps(mk(sp2), [{ a: f[0].a, b: f[0].b, mode: "invalid" }]);
assert.equal(detect(mk(sp2), e4, {}).length, 0);
// langsamer Anstieg / kleine Welle ist kein Sprung
const slow = [...alt(120, 140), 145, 150, 155, 160, 164, 168, 170, 170, 170, 168, 164, 158, 152, 148, ...alt(120, 140)];
assert.equal(detect(mk(slow), slow, {}).length, 0);
// lange Stufe: steiler Anstieg von niedrigem Niveau auf weit ueberhoehte Werte, laenger oben
// (Gurt springt z. B. von 70 auf 230 und bleibt dort)
const hiVals = Array.from({ length: 90 }, (_, k) => 218 + (k % 3));
const longS = [...alt(180, 70), 75, 82, 90, 100, 110, 122, 135, 148, 160, 172, 185, 198, 210, 220, 228, 230, ...hiVals, 225, 216, 206, 196, 186, 176, 166, 156, 148, 140, 132, 124, 116, 108, 100, 92, 84, 78, 74, 71, ...alt(180, 70)];
f = detect(mk(longS), longS, {});
assert.ok(f.some((x) => x.kind === "surge" && x.max >= 230), "langer Puls-Sprung: " + JSON.stringify(f.map((x) => [x.kind, x.a, x.b, x.max])));

// Kennzahlen und Zonen
const s3 = [100, 200, 100, 100];
const st3 = stats(mk(s3), s3);
assert.equal(st3.avg, 125); assert.equal(st3.max, 200); assert.equal(st3.n, 4);
const z = zoneTimes(mk([100, 100, 150, 150, 190, 190]), [100, 100, 150, 150, 190, 190], 1700000000, 1700000006, [120, 160]);
assert.deepEqual(z, [2, 4]); // obere Grenze 120 -> Zone 0, 160 -> Zone 1 (alles darueber zaehlt zur letzten)
assert.deepEqual(rangeOf(mk([1, 2, 3, 4, 5]), 1700000001, 1700000003), { a: 1, b: 3 });

// Anzeige-Achse: Pausen (Luecken > 60 s) werden zusammengezogen, die Daten bleiben gleich
const rx = [0, 1, 2, 200, 201, 202].map((t) => ({ t: 1700000000 + t, hr: 100, d: null }));
let ax = axisFromRecs(rx, { compress: false });
assert.equal(ax.disp, rx); assert.equal(ax.gaps.length, 1); assert.equal(ax.gaps[0].dur, 198);
ax = axisFromRecs(rx, { compress: true });
assert.deepEqual(ax.disp.map((r) => r.t - 1700000000), [0, 1, 2, 92, 93, 94]);
assert.deepEqual([ax.gaps[0].d0 - 1700000000, ax.gaps[0].d1 - 1700000000], [2, 92]);
assert.equal(ax.segs.length, 2);
assert.deepEqual([ax.segs[1].d0 - 1700000000, ax.segs[1].r0 - 1700000000], [92, 200]);
assert.equal(ax.disp[3].br, true); assert.equal(ax.disp[2].br, false); assert.equal(ax.disp[3].hr, 100);

// ---- Kanaele: Leistung und Trittfrequenz
const altv = (n, v) => Array.from({ length: n }, (_, i) => v + (i % 2));
const mkCh = (vals, ch) => vals.map((v, i) => ({ t: 1700000000 + i, hr: ch === "hr" ? v : null, pow: ch === "pow" ? v : null, cad: ch === "cad" ? v : null, alt: ch === "alt" ? v : null, spd: ch === "spd" ? v : null, d: ch === "d" ? v : null }));
// Leistung: Spitze mitten in gleichmaessigem Treten
const pw = [...altv(60, 240), 1500, ...altv(60, 240)];
const fp = detect(mkCh(pw, "pow"), pw, { ch: "pow" });
assert.ok(fp.some((x) => x.kind === "spike" && x.max === 1500), "Leistungsspitze: " + JSON.stringify(fp));
const ep = applyOps(mkCh(pw, "pow"), [{ ch: "pow", a: fp[0].a, b: fp[0].b, mode: "interp" }], "pow");
assert.ok(ep[60] < 400, "Spitze interpoliert: " + ep[60]);
assert.equal(detect(mkCh(pw, "pow"), ep, { ch: "pow" }).length, 0);
// unmoegliche Leistung
const pw2 = [...altv(30, 240), ...Array(5).fill(3000), ...altv(30, 240)];
assert.ok(detect(mkCh(pw2, "pow"), pw2, { ch: "pow" }).some((x) => x.kind === "range"));
// Stillstand: derselbe Wert eine Minute; 0 W (Rollen) zaehlt nicht
const pf = [...altv(20, 240), ...Array(70).fill(240), ...altv(20, 240)];
assert.ok(detect(mkCh(pf, "pow"), pf, { ch: "pow" }).some((x) => x.kind === "flat"));
const pz = [...altv(20, 240), ...Array(70).fill(0), ...altv(20, 240)];
assert.ok(!detect(mkCh(pz, "pow"), pz, { ch: "pow" }).some((x) => x.kind === "flat"), "0 W ist kein Stillstand");
// Trittfrequenz: Ausreisser ueber 230 rpm
const cd = [...altv(60, 85), 250, ...altv(60, 85)];
assert.ok(detect(mkCh(cd, "cad"), cd, { ch: "cad" }).some((x) => x.kind === "range" || x.kind === "spike"), "Kadenz-Ausreisser");
// Kanaele stoeren einander nicht
const recsMix = [{ t: 1, hr: 100, pow: 250, cad: 80 }, { t: 2, hr: 110, pow: 260, cad: 82 }];
const opsMix = [{ ch: "pow", a: 0, b: 0, mode: "set", value: 111 }];
assert.deepEqual(applyOps(recsMix, opsMix, "hr"), [100, 110]);
assert.deepEqual(applyOps(recsMix, opsMix, "pow"), [111, 260]);
assert.deepEqual(applyOps(recsMix, opsMix, "cad"), [80, 82]);
// Hoehe: Spitze (> 30 m ueber Median) und Glaetten (15 s)
const av = [...altv(60, 100), 160, ...altv(60, 100)];
const fall = detect(mkCh(av, "alt"), av, { ch: "alt" });
assert.ok(fall.some((x) => x.kind === "spike" && x.max === 160), "Hohenspitze: " + JSON.stringify(fall));
const ealt = applyOps(mkCh(av, "alt"), [{ ch: "alt", a: fall[0].a, b: fall[0].b, mode: "interp" }], "alt");
assert.ok(Math.abs(ealt[60] - 100.5) < 1, "interpoliert: " + ealt[60]);
assert.equal(detect(mkCh(av, "alt"), ealt, { ch: "alt" }).length, 0);
const noisy = [...Array(40).fill(200), 208, 192, 209, 191, 208, 192, 209, 191, 208, 192, ...Array(40).fill(200)];
const esm = applyOps(mkCh(noisy, "alt"), [{ ch: "alt", a: 40, b: 49, mode: "smooth", win: 15 }], "alt");
assert.ok(esm.slice(40, 50).every((v) => Math.abs(v - 200) < 5), "geglaettet: " + esm.slice(40, 50).join(","));
assert.equal(esm[39], 200); assert.equal(esm[50], 200);
// Geschwindigkeit (km/h): Spitze, unmoeglich, Stillstand; 0 km/h ist Stehen (kein Stillstand)
const sv = [...altv(60, 30), 90, ...altv(60, 30)];
const fsp = detect(mkCh(sv, "spd"), sv, { ch: "spd" });
assert.ok(fsp.some((x) => x.kind === "spike" && x.max === 90), "Tempospitze: " + JSON.stringify(fsp));
const esp = applyOps(mkCh(sv, "spd"), [{ ch: "spd", a: fsp[0].a, b: fsp[0].b, mode: "interp" }], "spd");
assert.ok(Math.abs(esp[60] - 30.5) < 1, "interpoliert: " + esp[60]);
const sv2 = [...altv(30, 30), ...Array(5).fill(150), ...altv(30, 30)];
assert.ok(detect(mkCh(sv2, "spd"), sv2, { ch: "spd" }).some((x) => x.kind === "range"));
const sf = [...altv(20, 30), ...Array(70).fill(30), ...altv(20, 30)];
assert.ok(detect(mkCh(sf, "spd"), sf, { ch: "spd" }).some((x) => x.kind === "flat"));
const sz = [...altv(20, 30), ...Array(70).fill(0), ...altv(20, 30)];
assert.ok(!detect(mkCh(sz, "spd"), sz, { ch: "spd" }).some((x) => x.kind === "flat"), "0 km/h ist kein Stillstand");
// Distanz (m): Sprung/Rueckschritt wird erkannt und interpoliert; GPS-Ausreisser (ein Punkt weit weg)
const ds = []; for (let i = 0; i < 30; i++) ds.push(i * 10);
ds[20] = 400;
const dd0 = detect(mkCh(ds, "d"), ds, { ch: "d" });
assert.ok(dd0.some((x) => x.kind === "jump"), "Distanzsprung: " + JSON.stringify(dd0));
const ed = applyOps(mkCh(ds, "d"), [{ ch: "d", a: dd0[0].a, b: dd0[0].b, mode: "interp" }], "d");
assert.ok(Math.abs(ed[20] - 200) < 1 && Math.abs(ed[21] - 210) < 1, "Sprung interpoliert: " + ed.slice(19, 23));
assert.equal(detect(mkCh(ds, "d"), ed, { ch: "d" }).length, 0);
const gp = Array.from({ length: 30 }, (_, i) => ({ t: 1700000000 + i, hr: null, pow: null, cad: null, alt: null, spd: null, d: i * 10, lat: 48 + i * 0.0001, lon: 14 }));
gp[15].lat = 48.05;
const fg = detect(gp, gp.map((r) => r.d), { ch: "d" });
assert.ok(fg.some((x) => x.kind === "gps" && x.a === 15 && x.action === "gps"), "GPS-Ausreisser: " + JSON.stringify(fg));
// Plateau + Nachhol-Sprung (GPS weg: Distanz steht still, wird beim Wiederkommen nachgeholt)
const dp = [];
{
  let v = 0;
  for (let i = 0; i < 20; i++) { v += 10; dp.push(v); }        // 0..19: 10..200
  for (let i = 0; i < 20; i++) dp.push(v);                      // 20..39: Stand
  dp.push(v + 400);                                             // 40: Nachhol-Sprung auf 600
  for (let i = 1; i <= 10; i++) dp.push(v + 400 + i * 10);      // 41..50: weiter
}
const fp2 = detect(mkCh(dp, "d"), dp, { ch: "d" });
assert.ok(fp2.some((x) => x.kind === "jump" && x.a <= 20 && x.b === 39), "Plateau-Sprung: " + JSON.stringify(fp2));
const ep2 = applyOps(mkCh(dp, "d"), [{ ch: "d", a: fp2[0].a, b: fp2[0].b, mode: "interp" }], "d");
assert.ok(ep2[20] > 200 && ep2[20] < 600 && ep2[39] < 600, "Plateau aufgefuellt: " + ep2.slice(19, 41));
assert.equal(detect(mkCh(dp, "d"), ep2, { ch: "d" }).length, 0);

const [file, out] = process.argv.slice(2);
if (!file) { console.log("Regeln getestet (ohne FIT-Datei)."); process.exit(0); }

// ------------------------------------------------ mit einer echten FIT-Datei
const fit = readFit(fs.readFileSync(file));
const { recs, t0, t1 } = cleanFromFit(fit);
assert.equal(recs.length, fit.by.recordMesgs.length);
const orig = recs.map((r) => r.hr);
const eff0 = applyOps(recs, []);
assert.deepEqual(eff0, orig);

const before = stats(recs, orig);
const S0 = fit.by.sessionMesgs[0];
console.log("Messpunkte", recs.length, "· Dauer", Math.round(t1 - t0), "s · Puls", before.avg, "/", before.max, "· Sitzung", S0.avgHeartRate, "/", S0.maxHeartRate);

// unveraendert schreiben: alles bleibt wie es war
let res = buildClean(fit, recs, []);
let back = readFit(writeFit(res.list));
assert.equal(back.errors.length, 0);
assert.equal(back.by.recordMesgs.length, recs.length);
assert.equal(back.by.sessionMesgs[0].avgHeartRate, S0.avgHeartRate);
assert.equal(back.by.sessionMesgs[0].maxHeartRate, S0.maxHeartRate);
assert.deepEqual(back.by.recordMesgs.map((r) => r.heartRate ?? null), orig);
assert.equal(back.by.lapMesgs[0].avgHeartRate, fit.by.lapMesgs[0].avgHeartRate);
console.log("unveraendert schreiben: ok");

// Auffaelligkeiten im Original
const f0 = detect(recs, eff0, { hrMax: 0 });
console.log("Auffaelligkeiten:", f0.map((x) => `${x.kind} @${Math.round(x.t0 - t0)}s (${x.n}x, ${x.min}-${x.max})`).join(" | ") || "keine");

const spike = f0.find((x) => x.kind === "spike");
if (spike) {
  const eff1 = applyOps(recs, [{ a: spike.a, b: spike.b, mode: "interp" }]);
  const after = stats(recs, eff1);
  assert.ok(after.max <= before.max, "Maximum sinkt oder bleibt");
  assert.notEqual(eff1[spike.a], spike.max, "Spitze ersetzt: " + eff1.slice(spike.a, spike.b + 1));
  const f1 = detect(recs, eff1, {});
  assert.ok(!f1.some((x) => x.kind === "spike" && x.a <= spike.b && x.b >= spike.a), "Spitze weg");
  res = buildClean(fit, recs, [{ a: spike.a, b: spike.b, mode: "interp" }]);
  back = readFit(writeFit(res.list));
  assert.equal(back.errors.length, 0);
  assert.equal(back.by.recordMesgs.length, recs.length);
  for (let i = 0; i < recs.length; i++) {
    if (i >= spike.a && i <= spike.b) assert.equal(back.by.recordMesgs[i].heartRate, eff1[i]);
    else assert.equal(back.by.recordMesgs[i].heartRate ?? null, orig[i]);
  }
  assert.ok(Math.abs(back.by.sessionMesgs[0].avgHeartRate - after.avg) <= 1, "Sitzung Ø " + back.by.sessionMesgs[0].avgHeartRate + " vs " + after.avg);
  assert.equal(back.by.sessionMesgs[0].maxHeartRate, after.max);
  console.log("Spitze interpoliert:", spike.min + "-" + spike.max, "->", eff1.slice(spike.a, spike.b + 1).join(","), "· Puls", before.avg + "/" + before.max, "->", after.avg + "/" + after.max, "· im FIT gelesen:", back.by.sessionMesgs[0].avgHeartRate, "/", back.by.sessionMesgs[0].maxHeartRate);
  if (out) fs.writeFileSync(out, writeFit(res.list));
}

// 60 Messpunkte um den hoechsten Wert ungueltig setzen
let mxI = 0; for (let i = 0; i < recs.length; i++) if ((orig[i] ?? -1) > (orig[mxI] ?? -1)) mxI = i;
const someA = Math.max(0, mxI - 30), someB = Math.min(recs.length - 1, someA + 59);
const eff2 = applyOps(recs, [{ a: someA, b: someB, mode: "invalid" }]);
for (let i = someA; i <= someB; i++) assert.equal(eff2[i], null);
const st2 = stats(recs, eff2);
assert.equal(st2.n, before.n - orig.slice(someA, someB + 1).filter((v) => v != null).length);
assert.ok(st2.max <= before.max, "Maximum sinkt oder bleibt");
res = buildClean(fit, recs, [{ a: someA, b: someB, mode: "invalid" }]);
back = readFit(writeFit(res.list));
assert.equal(back.errors.length, 0);
assert.equal(back.by.recordMesgs[someA].heartRate, undefined);
assert.ok(Math.abs(back.by.sessionMesgs[0].avgHeartRate - st2.avg) <= 1, "Sitzung Ø " + back.by.sessionMesgs[0].avgHeartRate + " vs " + st2.avg);
assert.equal(back.by.sessionMesgs[0].maxHeartRate, st2.max);
assert.ok(back.by.recordMesgs[someA].timestamp instanceof Date, "Zeitstempel bleibt");
console.log("60 Messpunkte ungueltig:", before.avg + "/" + before.max, "->", st2.avg + "/" + st2.max, "· im FIT gelesen:", back.by.sessionMesgs[0].avgHeartRate, "/", back.by.sessionMesgs[0].maxHeartRate);

// Wert setzen
const eff3 = applyOps(recs, [{ a: someA, b: someA + 9, mode: "set", value: 150 }]);
for (let i = someA; i <= someA + 9; i++) assert.equal(eff3[i], 150);
// Leistung/Trittfrequenz/Hoehe/Geschwindigkeit schreiben, falls die Datei sie hat
const altE = fit.by.recordMesgs.some((r) => r.enhancedAltitude !== undefined);
const spdE = fit.by.recordMesgs.some((r) => r.enhancedSpeed !== undefined);
for (const [ch, field, avgF] of [["pow", "power", "avgPower"], ["cad", "cadence", "avgCadence"],
  ["alt", altE ? "enhancedAltitude" : "altitude", altE ? "enhancedAvgAltitude" : "avgAltitude"],
  ["spd", spdE ? "enhancedSpeed" : "speed", spdE ? "enhancedAvgSpeed" : "avgSpeed"],
  ["d", "distance", "totalDistance"]]) {
  const ov = recs.map((r) => r[ch] ?? null);
  const nValid = ov.filter((v) => v != null).length;
  if (nValid < 50) continue;
  const opsC = [{ ch, a: someA, b: someB, mode: "invalid" }];
  const eco = applyOps(recs, opsC, ch);
  const stc = stats(recs, eco);
  const backc = readFit(writeFit(buildClean(fit, recs, opsC).list));
  assert.equal(backc.errors.length, 0);
  assert.equal(backc.by.recordMesgs[someA][field], undefined, ch + " entfernt");
  const lv = backc.by.recordMesgs.map((r) => r[field] ?? null);
  // recs fuehrt Tempo in km/h, FIT in m/s -> fuer den Vergleich zurueckrechnen
  const same = (a, b) => a == null || b == null ? a == null && b == null : (ch === "spd" ? Math.abs(a - Math.round(b * 36) / 10) < 0.05 : a === b);
  for (let i = 0; i < recs.length; i++) if (i < someA || i > someB) assert.ok(same(ov[i], lv[i]), ch + " @" + i + " unveraendert");
  if (avgF in (fit.by.lapMesgs[0] ?? {})) assert.equal(typeof backc.by.lapMesgs[0][avgF], "number");
  if (ch === "spd") assert.ok(backc.by.lapMesgs[0][avgF] > 0 && backc.by.lapMesgs[0][avgF] < 30, "Lap-Tempo in m/s: " + backc.by.lapMesgs[0][avgF]);
  console.log(`  ${ch}: ${nValid} Werte, ${someB - someA + 1} Punkte ungueltig -> Ø ${stc.avg}, max ${stc.max}`);
}

console.log("Alle Bereinigungs-Tests bestanden.");
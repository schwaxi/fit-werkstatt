// Aufruf: node test/multi-edit.test.mjs <multisport.fit> [out.fit]
import fs from "fs";
import assert from "assert/strict";
import { readFit, writeFit } from "../js/fit-io.js";
import { multiFromFit, setBound, suggestBound, buildMulti, ranges } from "../js/modules/multi-edit.js";

const [file, out] = process.argv.slice(2);
const fit = readFit(fs.readFileSync(file));
const S0 = fit.by.sessionMesgs;
let m = multiFromFit(fit);
const hh = (t) => new Date(t * 1000).toISOString().slice(11, 19);
console.log("Teile:", m.sessions.map((s, i) => `${s.sport} ${hh(ranges(m)[i][0])}`).join(" | "));

// unveraendert
let r = buildMulti(fit, m);
r.sessions.forEach((s, i) => assert.equal(s.totalDistance, S0[i].totalDistance));
assert.equal(r.laps.length, fit.by.lapMesgs.length);

// Vorschlaege fuer die echten Wechsel sollen nahe am Original liegen
m.bounds.forEach((b, k) => console.log("Wechsel", k + 1, "Original", hh(b), "Vorschlag", hh(suggestBound(m, k)), "Abw.", suggestBound(m, k) - b, "s"));

// Fehler simulieren: Rad -> Wechsel 2 versehentlich 3 min zu frueh gedrueckt
const kBike = m.sessions.findIndex((s) => s.sport === "cycling");
const trueB = m.bounds[kBike];
let bad = setBound(m, kBike, trueB - 180);
const rb = buildMulti(fit, bad);
assert.equal(rb.sessions[kBike + 1].numLaps, 1, "Wechselzone hat eine Runde");
console.log("falsch: Rad", (rb.sessions[kBike].totalDistance / 1000).toFixed(2), "km, Wechsel2", rb.sessions[kBike + 1].totalDistance.toFixed(0), "m, Runden Wechsel2:", rb.sessions[kBike + 1].numLaps);
const sug = suggestBound(bad, kBike);
console.log("Vorschlag nach Fehler:", hh(sug), "wahr", hh(trueB), "Abw.", sug - trueB, "s");
assert.ok(Math.abs(sug - trueB) <= 30, "Vorschlag findet echten Wechsel (±30 s, Abbremsen vor dem Absteigen)");
let fixed = setBound(bad, kBike, trueB);
const rf = buildMulti(fit, fixed);
rf.sessions.forEach((s, i) => assert.ok(Math.abs(s.totalDistance - S0[i].totalDistance) < 1, "zurueck = Original " + i));

// Summen und Datei
const sum = rb.sessions.reduce((a, s) => a + s.totalDistance, 0), sum0 = S0.reduce((a, s) => a + s.totalDistance, 0);
console.log("Summe Distanz", sum.toFixed(0), "Original", sum0.toFixed(0));
assert.ok(Math.abs(sum - sum0) < 30);
rb.sessions.forEach((s) => { const L = rb.laps.slice(s.firstLapIndex, s.firstLapIndex + s.numLaps); assert.ok(Math.abs(L.reduce((a, l) => a + l.totalElapsedTime, 0) - s.totalElapsedTime) < 2.5, "Runden = Teil (Uhr selbst ±2 s)"); });
const bytes = writeFit(rb.list);
const back = readFit(bytes);
assert.equal(back.errors.length, 0);
assert.equal(back.by.sessionMesgs.length, S0.length);
assert.equal(back.by.recordMesgs.length, fit.by.recordMesgs.length);
assert.ok(back.by.recordMesgs.some((x) => x.developerFields), "Entwicklerfelder erhalten");
assert.equal(back.by.timeInZoneMesgs.filter((z) => z.referenceMesg === "lap").length, rb.laps.length);
console.log("geschrieben:", bytes.length, "Bytes, Teile", back.by.sessionMesgs.map((s) => s.sport + " " + (s.totalDistance / 1000).toFixed(2)).join(", "));
if (out) fs.writeFileSync(out, bytes);
console.log("Alle Multisport-Tests bestanden.");

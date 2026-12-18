// Aufruf: node test/swim-edit.test.mjs <schwimmen.fit> [out.fit]
import fs from "fs";
import assert from "assert/strict";
import { readFit, writeFit } from "../js/fit-io.js";
import { swimFromFit, splitLength, mergeLengths, setType, setStroke, toggleLap, setPool, buildSwim, lapRanges } from "../js/modules/swim-edit.js";

const [file, out] = process.argv.slice(2);
const fit = readFit(fs.readFileSync(file));
const S0 = fit.by.sessionMesgs[0];
let st = swimFromFit(fit);
console.log("Bahnen", st.lengths.length, "Runden", lapRanges(st).length, "Becken", st.pool);

// unveraendert schreiben -> gleiche Werte
let r = buildSwim(fit, st);
assert.equal(r.session.totalDistance, S0.totalDistance);
assert.equal(r.session.numLengths, S0.numLengths);
assert.equal(r.session.totalCycles, S0.totalCycles);
assert.ok(Math.abs(r.session.enhancedAvgSpeed - S0.enhancedAvgSpeed) < 0.002, "Tempo");
assert.equal(r.session.avgSwolf, S0.avgSwolf);
console.log("unveraendert ok:", r.session.totalDistance, "m, SWOLF", r.session.avgSwolf);

// Bahn 5 teilen, dann wieder zusammenfuehren
st = splitLength(st, 5, 2);
assert.equal(buildSwim(fit, st).session.totalDistance, S0.totalDistance + st.pool);
st = mergeLengths(st, 5, 6);
assert.equal(buildSwim(fit, st).session.totalDistance, S0.totalDistance);
// Pause, Lage, Runden
st = setType(st, [20], "idle");
st = setStroke(st, [30, 31], "backstroke");
st = toggleLap(st, 50); st = toggleLap(st, 21);
r = buildSwim(fit, st);
assert.equal(r.laps.length, 3);
assert.equal(r.session.totalDistance, S0.totalDistance - st.pool);
assert.equal(r.laps.reduce((a, l) => a + l.totalDistance, 0), r.session.totalDistance);
assert.ok(Math.abs(r.laps.reduce((a, l) => a + l.totalTimerTime, 0) - st.lengths.reduce((a, l) => a + l.dur, 0)) < 0.01);
assert.equal(r.laps[1].swimStroke, "mixed");
console.log("Runden:", r.laps.map((l) => `${l.numLengths} Bahnen ${l.totalDistance} m ${l.totalTimerTime.toFixed(0)} s ${l.swimStroke} HF ${l.avgHeartRate}`).join(" | "));
st = setPool(st, 50);
r = buildSwim(fit, st);
assert.equal(r.session.totalDistance, (S0.totalDistance / 25 - 1) * 50);

// schreiben und wieder lesen
const bytes = writeFit(r.list);
const back = readFit(bytes);
assert.equal(back.errors.length, 0);
assert.equal(back.by.lengthMesgs.length, st.lengths.length);
assert.equal(back.by.lapMesgs.length, 3);
assert.equal(back.by.sessionMesgs[0].totalDistance, r.session.totalDistance);
assert.equal(back.by.recordMesgs.length, fit.by.recordMesgs.length);
console.log("geschrieben:", bytes.length, "Bytes, Bahnen", back.by.lengthMesgs.length, "Runden", back.by.lapMesgs.length, "Distanz", back.by.sessionMesgs[0].totalDistance);
if (out) fs.writeFileSync(out, bytes);
console.log("Alle Schwimm-Tests bestanden.");

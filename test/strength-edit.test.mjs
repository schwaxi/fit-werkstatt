// Aufruf: node test/strength-edit.test.mjs <krafttraining.fit> [out.fit]
import fs from "fs";
import assert from "assert/strict";
import { readFit, writeFit } from "../js/fit-io.js";
import { strengthFromFit, setExercise, setValue, setType, splitSet, mergeSets, buildStrength, stats, exName } from "../js/modules/strength-edit.js";

const [file, out] = process.argv.slice(2);
const fit = readFit(fs.readFileSync(file));
const sess0 = fit.by.sessionMesgs[0];
let st = strengthFromFit(fit);
const s0 = stats(st);
console.log("Saetze", s0.sets, "Wdh", s0.reps, "aktiv", s0.activeTime.toFixed(0), "s, Eintraege", st.sets.length);
assert.equal(s0.reps, sess0.totalCycles);

// unveraendert: Saetze gleich wie Original
let r = buildStrength(fit, st);
assert.deepEqual(r.sets.map((m) => m.category), fit.by.setMesgs.map((m) => m.category));
assert.ok(Math.abs(r.session.activeTime - sess0.activeTime) < 0.01);

// Liegestuetz (Satz 2) -> Klimmzug "closeGripChinUp" (3), 10 -> 8 Wdh., 5 kg
const i = st.sets.findIndex((x) => x.cat === "pushUp");
st = setExercise(st, [i], "pullUp", 3);
st = setValue(st, [i], "reps", 8);
st = setValue(st, [i], "weight", 5);
// Satz 0 teilen, die zwei Teile wieder zusammen; Pause davor/danach: Satz 4 loeschen (-> Pause, verschmilzt)
const n0 = st.sets.length;
st = splitSet(st, 0, 2); assert.equal(st.sets.length, n0 + 1);
st = mergeSets(st, 0, 1); assert.equal(st.sets.length, n0);
st = setType(st, [4], "rest");
assert.equal(st.sets.length, n0 - 2, "Pausen verschmolzen");
r = buildStrength(fit, st);
const bytes = writeFit(r.list);
const back = readFit(bytes);
assert.equal(back.errors.length, 0);
const bs = back.by.setMesgs;
const k = bs.findIndex((m) => m.repetitions === 8);
console.log("geaenderter Satz:", bs[k].category, bs[k].categorySubtype, exName("pullUp", 3), bs[k].repetitions, "Wdh", bs[k].weight, "kg");
assert.deepEqual(bs[k].category, ["pullUp"]); assert.deepEqual(bs[k].categorySubtype, [3]); assert.equal(bs[k].weight, 5);
assert.equal(bs.length, st.sets.length);
assert.equal(back.by.timeInZoneMesgs.filter((z) => z.referenceMesg === "set").length, st.sets.length);
assert.equal(back.by.timeInZoneMesgs.filter((z) => z.referenceMesg === "session").length, 1);
const tz = back.by.timeInZoneMesgs.filter((z) => z.referenceMesg === "set");
tz.forEach((z, j) => assert.ok(Math.abs(z.timeInHrZone.reduce((a, b) => a + b, 0) - bs[j].duration) < 1.5, "Zonenzeit = Dauer"));
assert.equal(back.by.sessionMesgs[0].totalCycles, stats(st).reps);
console.log("geschrieben:", bytes.length, "Bytes, Saetze", bs.filter((m) => m.setType === "active").length, "Wdh", back.by.sessionMesgs[0].totalCycles);
if (out) fs.writeFileSync(out, bytes);
console.log("Alle Kraft-Tests bestanden.");

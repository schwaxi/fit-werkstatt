// Erzeugt Demo-Dateien: eigene Aktivitaet mit kuenstlicher Luecke + Begleitung als GPX.
// Aufruf: node test/make-demo.mjs <aktivitaet.fit> <ausgabeordner>
import fs from "fs";
import { readFit, writeFit } from "../js/fit-io.js";
import { trackFromFit } from "../js/track.js";
const [file, dir] = process.argv.slice(2);
const orig = readFit(fs.readFileSync(file));
const T = (m) => m.timestamp.getTime() / 1000;
const recs = orig.by.recordMesgs;
const c0 = T(recs[0]) + 24 * 60, c1 = c0 + 600;
const before = recs.filter((r) => T(r) < c0).at(-1), after = recs.find((r) => T(r) >= c1);
const cutDist = after.distance - before.distance;
const evT = orig.by.eventMesgs.find((e) => e.event === "timer");
const list = [];
for (const x of orig.list) {
  if (x.name === "record") {
    const t = T(x.m);
    if (t > T(before) && t < T(after)) continue;
    if (t === T(after)) list.push({ num: 21, m: { ...evT, timestamp: after.timestamp, eventType: "start" } });
    list.push(t >= T(after) ? { num: x.num, m: { ...x.m, distance: x.m.distance - cutDist } } : x);
    if (t === T(before)) list.push({ num: 21, m: { ...evT, timestamp: before.timestamp, eventType: "stopAll" } });
  } else if (x.name === "session") list.push({ num: x.num, m: { ...x.m, totalDistance: x.m.totalDistance - cutDist, totalTimerTime: x.m.totalTimerTime - (T(after) - T(before)) } });
  else list.push(x);
}
fs.writeFileSync(dir + "/ich-mit-luecke.fit", writeFit(list));
const pts = trackFromFit(orig).pts.filter((p) => p.lat != null);
const gpx = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx creator="StravaGPX" version="1.1" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>Kollege</name><trkseg>\n` +
  pts.map((p) => `<trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}"><ele>${p.alt.toFixed(1)}</ele><time>${new Date((p.t + 2) * 1000).toISOString().replace(".000", "")}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${p.hr - 7}</gpxtpx:hr><gpxtpx:cad>${Math.round(p.cad * 1.04)}</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>`).join("\n") +
  `\n</trkseg></trk></gpx>\n`;
fs.writeFileSync(dir + "/kollege.gpx", gpx);
console.log("ok", list.length);

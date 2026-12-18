// FIT lesen und schreiben (Browser und Node).
// Nutzt das offizielle Garmin FIT JavaScript SDK (@garmin/fitsdk: im Browser per Import-Map vom CDN, in Node aus node_modules).
import { Decoder, Encoder, Stream, Profile } from "@garmin/fitsdk";

const MESG_NAME = Profile.types.mesgNum; // Nummer -> Name, z. B. 20 -> "record"

/**
 * Liest eine FIT-Datei.
 * Liefert:
 *  - list: alle Nachrichten in Originalreihenfolge [{num, name, m}]
 *    (Rohform zum Zurueckschreiben: keine Komponenten-Expansion, kein HR-Merge)
 *  - by:   Nachrichten nach Typ gruppiert (gleiche Objekte wie in list)
 *  - errors: Fehler des Decoders
 */
export function readFit(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const decoder = new Decoder(Stream.fromByteArray(u8));
  if (!decoder.isFIT()) throw new Error("not-fit");
  const list = [];
  const { messages, errors } = decoder.read({
    mesgListener: (num, m) => list.push({ num, name: MESG_NAME[num] ?? String(num), m }),
    expandComponents: false,
    expandSubFields: false,
    mergeHeartRates: false,
    includeUnknownData: false,
  });
  // Zweite, "volle" Dekodierung fuer Auswertungen (z. B. Brustgurt-Schlaege
  // in hr-Nachrichten, deren Zeitstempel erst durch Komponenten-Expansion entstehen).
  const full = new Decoder(Stream.fromByteArray(u8)).read({ mergeHeartRates: false }).messages;
  return { list, by: messages, full, errors };
}

/** Schreibt eine Liste [{num, m}] als FIT-Datei (Uint8Array). */
export function writeFit(list) {
  // Entwicklerfelder (z. B. Radar, Stryd, Connect-IQ-Apps) brauchen ihre Beschreibungen
  const ids = list.filter((x) => x.name === "developerDataId").map((x) => x.m);
  const fieldDescriptions = {};
  for (const x of list) {
    if (x.name !== "fieldDescription" || x.m.key == null) continue;
    const id = ids.find((d) => d.developerDataIndex === x.m.developerDataIndex);
    if (id) fieldDescriptions[x.m.key] = { developerDataIdMesg: id, fieldDescriptionMesg: x.m };
  }
  const enc = new Encoder({ fieldDescriptions });
  for (const { num, m } of list) {
    const clean = {};
    for (const [k, v] of Object.entries(m)) {
      if (k === "developerFields") { const d = Object.fromEntries(Object.entries(v ?? {}).filter(([dk, dv]) => dk in fieldDescriptions && dv != null)); if (Object.keys(d).length) clean.developerFields = d; continue; }
      if (v === undefined || v === null) continue;
      if (typeof v === "number" && !Number.isFinite(v)) continue;
      clean[k] = v;
    }
    if (!Object.keys(clean).length) continue; // nichts Bekanntes drin (z. B. nur unbekannte Felder)
    enc.onMesg(num, clean);
  }
  return enc.close();
}

export const MesgNum = Profile.MesgNum;
export { MESG_NAME };

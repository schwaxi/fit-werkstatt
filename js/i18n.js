// Zweisprachigkeit DE/EN. Texte mit {name} werden ersetzt.
const DICT = {
  de: {
    tagline: "Die Werkstatt für deine Garmin-Aktivitäten",
    privacy: "Alle Dateien werden nur in deinem Browser verarbeitet und nirgends hochgeladen. Nur die Kartenkacheln kommen von OpenStreetMap.",
    tabRun: "Lauf ergänzen", tabSwim: "Schwimmen", tabStrength: "Krafttraining", soon: "bald",
    runIntro: "Uhr vergessen wieder zu starten? Fehlende Teile deines Laufs werden mit der Aufzeichnung einer Begleitperson gefüllt: Strecke, GPS und Tempo von ihr, Puls und Schrittfrequenz passend zu dir.",
    dropMine: "Meine Aktivität", dropMineHint: "FIT-Datei aus Garmin Connect (Original exportieren)",
    dropCol: "Aktivität der Begleitung", dropColHint: "FIT, GPX oder Garmin-Connect-JSON (Aktivitätsdetails). Notfalls auch eine Route ohne Zeit.",
    dropMon: "Alltagspuls der Uhr (optional)", dropMonHint: "Monitor-Dateien aus GARMIN/Monitor auf der Uhr, mehrere möglich",
    choose: "Datei wählen oder hierher ziehen", loaded: "geladen", points: "{n} Punkte",
    monLoaded: "{n} Pulswerte aus {f} Datei(en)",
    errNotFit: "Das ist keine gültige FIT-Datei.", errGpx: "In der GPX-Datei fehlen Zeitstempel. Bitte die eigene Aktivität exportieren lassen, keine Route.",
    errNoOverlap: "Die beiden Aufzeichnungen überschneiden sich zeitlich nicht.", errGeneric: "Fehler: {m}",
    compare: "Abgleich", offset: "Zeitversatz der Uhren", factor: "Distanzfaktor", hrModel: "Puls-Modell",
    cadRatio: "Schrittfrequenz-Verhältnis", altOffset: "Höhenversatz", overlap: "Gemeinsam gelaufen",
    hrModelTxt: "mein Puls ≈ {a} × Begleitung + {b}", hrOffsetTxt: "mein Puls ≈ Begleitung {b}", none: "–",
    strapFound: "Brustgurt-Daten in deiner Datei gefunden: echter Puls wird verwendet, wo vorhanden.",
    timeline: "Zeitleiste", me: "Ich", companion: "Begleitung", filled: "Ergänzt",
    segments: "Abschnitte zum Ergänzen", noSegments: "Keine Abschnitte gefunden, in denen nur die Begleitung aufgezeichnet hat.",
    kind_gap: "Lücke", kind_before: "Vor meinem Start", kind_after: "Nach meinem Ende",
    from: "von", to: "bis", strap: "Gurt-Puls {p} %",
    options: "Optionen", optFactor: "Distanz an meine Uhr angleichen", optStrap: "Brustgurt-Puls verwenden, wenn vorhanden",
    optLaps: "Runden", lapsAuto: "neu berechnen (alle {d} km)", lapsKeep: "Original-Rundenpunkte behalten",
    optNew: "Als neue Datei kennzeichnen (sonst meldet Garmin Connect evtl. ein Duplikat)",
    map: "Karte", charts: "Verlauf", hr: "Puls", pace: "Tempo",
    result: "Ergebnis", before: "Vorher", after: "Nachher", distance: "Distanz", timer: "Zeit (Timer)", avgHr: "Ø Puls", avgPace: "Ø Tempo",
    hrSources: "Puls in ergänzten Teilen", src_strap: "Brustgurt", src_monitor: "Alltagspuls", src_model: "hochgerechnet", src_none: "kein Puls",
    download: "Neue FIT-Datei herunterladen",
    howto: "So kommt die Datei zu Garmin Connect",
    howto1: "Neue Datei herunterladen und hier in der Vorschau kontrollieren.",
    howto2: "In Garmin Connect (Web) über das Upload-Symbol „Daten importieren“ die neue Datei hochladen.",
    howto3: "Passt alles, die alte Aktivität löschen. Verbundene Dienste wie Strava bekommen die neue Version automatisch, ggf. dort die alte ebenfalls löschen.",
    note: "Hinweis: Werte aus der Lücke, die nur die Uhr selbst misst (Laufleistung, Laufdynamik), fehlen in den ergänzten Teilen. Puls aus dem Modell ist eine Näherung.",
    swimTitle: "Schwimmen: Bahnen und Runden bearbeiten", swimText: "Bahnen grafisch anzeigen, Runden aufteilen oder zusammenführen, falsch erkannte Bahnen korrigieren. Kommt in einer der nächsten Versionen.",
    strengthTitle: "Krafttraining: Sätze bearbeiten", strengthText: "Übungen ändern (z. B. Liegestütz → Klimmzug), Sätze teilen, zusammenführen oder löschen und alles zurück in die FIT-Datei schreiben. Kommt in einer der nächsten Versionen.",
    routeMode: "Modus", routeModeTxt: "Nur Strecke ohne Zeitstempel (Notlösung)",
    routeHint: "Die Datei der Begleitung hat keine Zeitstempel. Die Strecke wird zwischen deinem Stopp- und Wiederstart-Punkt gesucht und die Zeit gleichmäßig verteilt. Besser ist die Original-FIT-Datei der Begleitung (Strava: „Original exportieren“, nur im eigenen Konto).",
    cadFallback: "Schrittfrequenz (dein Durchschnitt)", stand: "Stehzeit am Anfang", standHint: "zählt als Pause, nicht als Laufzeit",
    optGrade: "Tempo an die Steigung anpassen (bergauf langsamer, bergab schneller)", gradeInfo: "Steigungs-Einfluss {a}", gradeMine: "aus deinen Daten gelernt", gradeDefault: "Standardwert", gradeHelp: "1,0 = Standardmodell für Läufer, kleiner = die Steigung bremst dich weniger.", elev: "Höhe",
    variant: "Routenvariante", variantHint: "Die Route kreuzt sich hier. Wähle, welchen Weg du gelaufen bist (orange auf der Karte).", variantOpt: "{n}: {d} · Ø {p} · Route km {a}–{b}",
    pauseHere: "Pause, keine Daten", mapping: "Zuordnung", mapTime: "Gleiche Uhrzeit (gemeinsam gelaufen)", mapSpatial: "Nach Strecke (Tempo an meine Zeit angepasst)", faster: "Du warst hier {p} % schneller als die Begleitung.", slower: "Du warst hier {p} % langsamer als die Begleitung.", same: "Ihr wart hier gleich schnell.", spatialHint: "Strecke der Begleitung zwischen deinem Stopp- und Wiederstart-Punkt, ihr Tempoverlauf auf deine Lückendauer umgerechnet.", edgeWarn: "⚠ Abstand zur Begleitung am Rand: {m} m – wart ihr hier nicht zusammen?", errJson: "Diese JSON-Datei wird nicht erkannt. Erwartet werden die Aktivitätsdetails aus Garmin Connect (metricDescriptors / activityDetailMetrics).",
    src_interp: "interpoliert", errRouteNoMatch: "Die Strecke passt nicht zu deinen Pausen: Stopp- und Wiederstart-Punkt wurden auf der Route nicht gefunden.",
    footer: "Open Source · nutzt das Garmin FIT SDK", min: "min",
  },
  en: {
    tagline: "The workshop for your Garmin activities",
    privacy: "All files are processed only in your browser and never uploaded. Only the map tiles come from OpenStreetMap.",
    tabRun: "Complete a run", tabSwim: "Swimming", tabStrength: "Strength", soon: "soon",
    runIntro: "Forgot to restart your watch? Missing parts of your run are filled with a companion's recording: route, GPS and pace from them, heart rate and cadence adapted to you.",
    dropMine: "My activity", dropMineHint: "FIT file from Garmin Connect (Export Original)",
    dropCol: "Companion's activity", dropColHint: "FIT, GPX or Garmin Connect JSON (activity details). A route without times works as a fallback.",
    dropMon: "Watch all-day heart rate (optional)", dropMonHint: "Monitor files from GARMIN/Monitor on the watch, several allowed",
    choose: "Choose a file or drop it here", loaded: "loaded", points: "{n} points",
    monLoaded: "{n} heart rate values from {f} file(s)",
    errNotFit: "This is not a valid FIT file.", errGpx: "The GPX file has no timestamps. Please export the activity itself, not a route.",
    errNoOverlap: "The two recordings do not overlap in time.", errGeneric: "Error: {m}",
    compare: "Comparison", offset: "Clock offset", factor: "Distance factor", hrModel: "Heart rate model",
    cadRatio: "Cadence ratio", altOffset: "Altitude offset", overlap: "Ran together",
    hrModelTxt: "my HR ≈ {a} × companion + {b}", hrOffsetTxt: "my HR ≈ companion {b}", none: "–",
    strapFound: "Chest strap data found in your file: real heart rate is used where available.",
    timeline: "Timeline", me: "Me", companion: "Companion", filled: "Filled",
    segments: "Sections to fill", noSegments: "No sections found where only the companion was recording.",
    kind_gap: "Gap", kind_before: "Before my start", kind_after: "After my end",
    from: "from", to: "to", strap: "strap HR {p} %",
    options: "Options", optFactor: "Match distance to my watch", optStrap: "Use chest strap heart rate when available",
    optLaps: "Laps", lapsAuto: "recalculate (every {d} km)", lapsKeep: "keep original lap points",
    optNew: "Mark as new file (otherwise Garmin Connect may report a duplicate)",
    map: "Map", charts: "Charts", hr: "Heart rate", pace: "Pace",
    result: "Result", before: "Before", after: "After", distance: "Distance", timer: "Time (timer)", avgHr: "Avg HR", avgPace: "Avg pace",
    hrSources: "Heart rate in filled parts", src_strap: "chest strap", src_monitor: "all-day HR", src_model: "estimated", src_none: "no HR",
    download: "Download new FIT file",
    howto: "Getting the file into Garmin Connect",
    howto1: "Download the new file and check it here in the preview.",
    howto2: "In Garmin Connect (web) use the upload icon \"Import Data\" to upload the new file.",
    howto3: "If everything looks right, delete the old activity. Connected services such as Strava receive the new version automatically; delete the old one there too if needed.",
    note: "Note: values only the watch itself measures (running power, running dynamics) are missing in filled parts. Estimated heart rate is an approximation.",
    swimTitle: "Swimming: edit lengths and laps", swimText: "Show lengths graphically, split or merge laps, fix miscounted lengths. Coming in a future version.",
    strengthTitle: "Strength: edit sets", strengthText: "Change exercises (e.g. push-up → pull-up), split, merge or delete sets and write everything back to the FIT file. Coming in a future version.",
    routeMode: "Mode", routeModeTxt: "Route only, no timestamps (fallback)",
    routeHint: "The companion's file has no timestamps. The route between your stop and restart points is used and time is spread evenly. The companion's original FIT file works better (Strava: \"Export Original\", only in their own account).",
    cadFallback: "Cadence (your average)", stand: "Standing time at start", standHint: "counts as a pause, not as running time",
    optGrade: "Adjust pace to the gradient (slower uphill, faster downhill)", gradeInfo: "Gradient influence {a}", gradeMine: "learned from your data", gradeDefault: "default value", gradeHelp: "1.0 = standard runner model, lower = gradients slow you down less.", elev: "Elevation",
    variant: "Route variant", variantHint: "The route crosses itself here. Choose which way you ran (orange on the map).", variantOpt: "{n}: {d} · avg {p} · route km {a}–{b}",
    pauseHere: "Paused, no data", mapping: "Mapping", mapTime: "Same clock time (ran together)", mapSpatial: "By route (pace fitted to my time)", faster: "You were {p} % faster than your companion here.", slower: "You were {p} % slower than your companion here.", same: "You ran at the same speed here.", spatialHint: "Companion's route between your stop and restart points, their pace profile fitted to your gap duration.", edgeWarn: "⚠ Distance to companion at the edge: {m} m – were you not together here?", errJson: "This JSON file is not recognised. Expected: activity details from Garmin Connect (metricDescriptors / activityDetailMetrics).",
    src_interp: "interpolated", errRouteNoMatch: "The route does not match your pauses: stop and restart points were not found on it.",
    footer: "Open source · uses the Garmin FIT SDK", min: "min",
  },
};

let lang = localStorage.getItem("fw-lang") || ((navigator.language || "de").toLowerCase().startsWith("de") ? "de" : "en");
const listeners = [];

export const getLang = () => lang;
export function setLang(l) {
  lang = l; localStorage.setItem("fw-lang", l);
  document.documentElement.lang = l;
  applyStatic();
  listeners.forEach((fn) => fn(l));
}
export const onLang = (fn) => listeners.push(fn);
export function t(key, vars = {}) {
  const s = DICT[lang][key] ?? DICT.de[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");
}
export function applyStatic(root = document) {
  root.querySelectorAll("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n)));
}

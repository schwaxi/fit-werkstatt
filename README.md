# 🔧 FIT-Werkstatt

**DE** · Die Werkstatt für deine Garmin-Aktivitäten, direkt im Browser.
**EN** · The workshop for your Garmin activities, right in your browser.

👉 https://schwaxi.github.io/fit-werkstatt/

---

## Deutsch

### Lücken füllen
Uhr nach einer Pause nicht wieder gestartet? Die FIT-Werkstatt füllt die fehlenden Teile mit der Aufzeichnung einer Begleitperson:

- **Strecke, GPS, Höhe, Tempo** kommen von der Begleitung (FIT, GPX mit Zeitstempeln oder die Aktivitätsdetails aus Garmin Connect als JSON). Verglichen wird nur, wo ihr wirklich zusammen gelaufen seid (< 30 m Abstand).
- **Puls**, in dieser Reihenfolge:
  1. echter Brustgurt-Puls, falls er in deiner FIT-Datei gespeichert ist,
  2. Alltagspuls der Uhr (Monitor-Dateien aus `GARMIN/Monitor`),
  3. hochgerechnet aus dem Puls der Begleitung, anhand der gemeinsam gelaufenen Abschnitte.
- **Schrittfrequenz:** aus der Begleitung, umgerechnet mit eurem Verhältnis aus den gemeinsamen Abschnitten.
- **Nicht gemeinsam gelaufen?** Dann wird nach der Strecke zugeordnet: die Strecke der Begleitung zwischen deinem Stopp- und Wiederstart-Punkt, ihr Tempoverlauf auf deine Lückendauer umgerechnet (z. B. „Du warst hier 9 % schneller“).
- Du wählst selbst, welche Abschnitte ergänzt werden. Wo die Begleitung länger gelaufen ist, kannst du das z. B. weglassen.
- Runden werden neu berechnet, Distanz, Zeit und Durchschnittswerte angepasst.
- **Notlösung ohne Zeitstempel:** Eine reine Strecke (z. B. Strava-Route einer fremden Aktivität) geht auch. Die Strecke zwischen deinem Stopp- und Wiederstart-Punkt wird übernommen, die Zeit nach der Steigung verteilt (aus deinen eigenen Abschnitten gelernt), eine Stehzeit am Anfang ist einstellbar.

Ergebnis: eine neue FIT-Datei, die du in Garmin Connect importierst („Daten importieren“). Danach die alte Aktivität löschen.

ZIP-Dateien aus „Original exportieren“ kannst du direkt hineinziehen, auspacken ist nicht nötig.

Statt einer Datei kannst du in allen Bereichen auch den **Link der Aktivität aus Garmin Connect** einfügen: bei deinen eigenen Aktivitäten wird die Original-FIT-Datei geholt, bei der Begleitung die Aktivitätsdetails. Dafür brauchst du die kleine Browser-Erweiterung im Ordner [`extension`](extension/) (Chrome/Edge, Anleitung dort).

### Schwimmen (Becken)
Jede Bahn als waagrechter Balken (eine Zeile pro Bahn, auch bei langen Einheiten gut bedienbar), Farbe nach Lage, Runden als Überschriften.

- Bahnen **teilen** (Wende nicht erkannt) oder **zusammenführen** (Wende zu viel)
- als **Pause** markieren oder wieder als Bahn
- **Lage** ändern (Freistil, Rücken, Brust, Delfin, Technik, Lagen)
- **Runden** neu einteilen (neue Runde ab einer Bahn, Runde an vorige anhängen)
- **Beckenlänge** ändern
- Rückgängig (Strg+Z), Runden, Sitzung, SWOLF, Tempo werden neu berechnet

### Krafttraining
Eine Zeile pro Satz bzw. Pause. Übung ändern (Suche über alle Garmin-Übungen, dazu die weiteren Vorschläge der Uhr), Wiederholungen und Gewicht setzen, alle Sätze mit gleicher Übung auf einmal ändern, Sätze teilen, zusammenführen, als Pause oder Satz markieren. Puls-Zonen je Satz und Sitzungswerte werden neu berechnet.

### Multisport
Wechselpunkte verschieben, wenn du bei Triathlon & Co. zu früh oder zu spät auf die nächste Sportart gedrückt hast. Für jeden Wechsel gibt es eine Zoom-Grafik der Geschwindigkeit (farbig nach Teil), Klick setzt den Wechsel, dazu ±1/±10 s, ein Vorschlag nach der stärksten Tempoänderung und die Karte. Unveränderte Teile bleiben wie von der Uhr; verschobene Teile und ihre Runden werden aus den Messpunkten neu berechnet.

### Messwerte bereinigen
Puls-Aussetzer, eine eingefrorene Anzeige oder falsche Werte? Die Werkstatt zeigt den Verlauf (gestrichelt der aufgezeichnete, blau der korrigierte) und schlägt auffällige Stellen vor. Hat die Datei Leistung, Trittfrequenz oder Höhe, erscheint über dem Diagramm eine Kanalauswahl **Puls · Leistung · Trittfrequenz · Höhe · Geschwindigkeit · Distanz** – jede Kurve mit eigenem Diagramm, eigenen Vorschlägen und Korrekturen:

- **Unmöglicher Wert** (Puls unter 30 oder über 230 bpm, Leistung über 2500 W, Trittfrequenz über 230 rpm)
- **Spitze**: weicht vom Median der 10 Messpunkte davor und danach ab – Puls mehr als 30 bpm (dieselbe Regel wie OpenAthletes „Spitzen entfernen“), Leistung 600 W, Trittfrequenz 45 rpm; bei Leistung und Trittfrequenz zählen nur zu hohe Werte, 0 (Rollen) zählt nicht mit
- **Wert steht still**: derselbe Wert über mindestens eine Minute (bei Leistung und Trittfrequenz zählt 0 nicht – das ist Rollen)
- **Höhe**: Spitze, wenn ein Wert mehr als 30 m vom Median der Nachbarn abweicht; unplausibel außerhalb −500 bis 9000 m. Für die Höhe gibt es zusätzlich **Glätten (15 s)** – ersetzt den markierten Bereich durch den gleitenden Mittelwert ±15 s.
- **Geschwindigkeit** (bei Läufen als **Tempo** in min/km angezeigt): unplausibel außerhalb 0–108 km/h, Spitze bei mehr als 29 km/h Abstand zum Median der Nachbarn (≈ 8 m/s, z. B. GPS-Ausreißer), Stillstand bei gleichem Wert ≥ 60 s (unter 2 km/h zählt als Stehen). Im Feld „Wert setzen“ geht bei Geschwindigkeit auch eine Tempo-Eingabe wie `5:30`.
- **Distanz**: Sprung oder Rückschritt zwischen zwei Messpunkten (mehr als 108 km/h Schritt, z. B. GPS-Aussetzer) → Vorschlag „Interpolieren“; **GPS-Ausreißer**: ein einzelner Punkt, der von beiden Nachbarn aus unmöglich weit weg ist und gleich wieder zurückführt → „Entfernen“ löscht Position und Distanzwert dieses Punktes (er verschwindet von der Karte). Stand die Distanz davor still (gleicher Wert, weil das GPS weg war und die Distanz beim Wiederkommen nachgeholt wird), deckt der Vorschlag die ganze Standphase ab – so wird die gestaute Strecke wieder gleichmäßig verteilt. Anzeige in km, „Wert setzen“ in km; je Runde/Sitzung wird `totalDistance` aus dem letzten gültigen Distanzwert neu gesetzt.
- **Puls-Sprung**: kurzer, schneller Anstieg weit über die Umgebung (Median der 90 s davor/danach), der schnell wieder abfällt – z. B. ein aussetzender Gurt. Auch ein anhaltend steiler Sprung (≥ 3 bpm/s, ≥ 70 bpm über der Umgebung, z. B. 230 bpm für zwei Minuten) zählt dazu.
- **Über Maximalpuls**: optional deinen Maximalpuls eintragen, alles darüber wird gemeldet

Jeden Vorschlag übernimmst du per Klick, oder du ziehst im Diagramm einen eigenen Bereich (Anfang und Ende lassen sich in Sekundenschritten nachjustieren). Für einen Bereich gibt es: **ungültig setzen** (der Wert fehlt danach – eine Lücke statt eines erfundenen Werts), **interpolieren** oder einen **Wert vorgeben**. Alles lässt sich rückgängig machen (Strg+Z), die Übersicht zeigt vorher/nachher.

Für lange Aktivitäten lässt sich das Diagramm zoomen, ohne dabei etwas auszuwählen: Mausrad, die Knöpfe − / + und die Übersichts-Leiste unter dem Diagramm (Klick oder Ziehen verschiebt den Ausschnitt), Doppelklick zeigt wieder alles. „Auf Auswahl zoomen" vergrößert einen markierten Bereich. Lücken über einer Minute (Pausen) lassen sich mit „Pausen ausblenden“ zu einem schmalen Streifen zusammenziehen – nur für die Anzeige, die Pause steht mit ihrer Dauer im Diagramm, an der FIT-Datei ändert sich nichts.

Ergebnis ist eine neue FIT-Datei: geänderte Messpunkte (Puls, Leistung, Trittfrequenz, Höhe, Geschwindigkeit, Distanz), neu berechnet Ø/Max je Runde und Sitzung (Höhe inkl. Min; Geschwindigkeit in m/s wie im FIT üblich; Distanz: totalDistance), Pulszonen neu (wenn die Datei welche hat). Kalorien, Normalized Power und Auf-/Abstieg (totalAscent/Descent) bleiben wie aufgezeichnet.

### Datenschutz
Alles läuft lokal im Browser. Es werden keine Dateien hochgeladen. Nur die Kartenkacheln kommen von OpenStreetMap.

---

## English

### Fill gaps
Forgot to restart your watch after a break? FIT-Werkstatt fills the missing parts with a companion's recording:

- **Route, GPS, altitude, pace** come from the companion (FIT, GPX with timestamps, or the Garmin Connect activity details as JSON). Only sections where you actually ran together (< 30 m apart) are compared.
- **Heart rate**, in this order: real chest strap data stored in your FIT file → the watch's all-day heart rate (monitor files from `GARMIN/Monitor`) → estimated from the companion's heart rate using the sections you ran together.
- **Cadence:** from the companion, scaled by your ratio from the shared sections.
- **Didn't run together?** Then sections are mapped by route: the companion's route between your stop and restart points, with their pace profile fitted to your gap duration (e.g. "you were 9 % faster here").
- You choose which sections to fill, e.g. leave out the extra kilometres your companion kept running.
- Laps are recalculated, distance, time and averages updated.
- **Fallback without timestamps:** a plain route (e.g. a Strava route of someone else's activity) also works. The route between your stop and restart points is used, time is distributed by gradient (learned from your own sections), and a standing time at the start can be set.

The result is a new FIT file to import into Garmin Connect ("Import Data"). Then delete the old activity.

ZIP files from "Export original" can be dropped in directly, no need to unzip.

Instead of a file you can paste the **Garmin Connect activity link** in every area (your own activities: original FIT file; companion: activity details). This needs the small browser extension in [`extension`](extension/) (Chrome/Edge, instructions there).

### Swimming (pool)
Every length as a horizontal bar (one row per length, easy to use even for long sessions), coloured by stroke, laps as headings. Split or merge lengths, mark as rest, change stroke, regroup laps, change pool length, undo (Ctrl+Z). Laps, session, SWOLF and pace are recalculated.

### Strength
One row per set or rest. Change the exercise (search all Garmin exercises, plus the watch's other suggestions), set reps and weight, change all sets with the same exercise at once, split, merge, mark as rest or set. Heart rate zones per set and session values are recalculated.

### Multisport
Move transitions when you pressed for the next sport too early or too late. Each transition has a zoomed speed chart (coloured by part); click to set it, plus ±1/±10 s, a suggestion based on the largest change of speed, and the map. Unchanged parts stay as recorded; moved parts and their laps are recalculated from the data points.

### Clean up
Heart-rate dropouts, a frozen reading or wrong values? The workshop shows the trace (dashed: recorded, blue: corrected) and suggests suspicious spots. If the file contains power, cadence or altitude, a channel switcher **Heart rate · Power · Cadence · Altitude · Speed · Distance** appears above the chart – each trace with its own chart, findings and corrections:

- **Impossible value** (heart rate below 30 or above 230 bpm, power above 2500 W, cadence above 230 rpm)
- **Spike**: deviates from the median of the 10 samples before and after – heart rate more than 30 bpm (the same rule as OpenAthlete's "remove spikes"), power 600 W, cadence 45 rpm; for power and cadence only values above count, 0 (coasting) is ignored
- **Value frozen**: the same value for at least a minute (0 does not count for power and cadence – that is coasting)
- **Altitude**: a spike when a value deviates more than 30 m from the median of its neighbours; impossible outside −500 to 9000 m. Altitude also has **Smooth (15 s)** – replaces the marked range with the moving average over ±15 s.
- **Speed** (shown as **pace** in min/km for runs): impossible outside 0–108 km/h, spike when more than 29 km/h off the median of the neighbours (≈ 8 m/s, e.g. a GPS outlier), frozen when the same value lasts ≥ 60 s (below 2 km/h counts as standing). For speed, the “set value” box also accepts a pace like `5:30`.
- **Distance**: a jump or step backwards between two samples (more than 108 km/h step, e.g. a GPS dropout) → suggestion “Interpolate”; if the distance was frozen before (same value because GPS was lost and the distance is caught up on return), the suggestion covers the whole frozen phase, so the stored-up distance is spread evenly again. **GPS outlier**: a single point impossibly far from both neighbours that leads straight back → “Remove” deletes the position and distance value of that point (it disappears from the map). Shown in km, “set value” in km; per lap/session `totalDistance` is recalculated from the last valid distance value.
- **HR surge**: brief, fast rise far above the surroundings (median of the 90 s before/after) that drops back quickly – e.g. a strap losing contact. A sustained steep jump (≥ 3 bpm/s, ≥ 70 bpm above the surroundings, e.g. 230 bpm for two minutes) counts as well.
- **Above max heart rate**: enter your max heart rate optionally, anything above is reported

Apply any suggestion with one click, or drag a range of your own in the chart (start and end can be nudged in one-second steps). For a range you can **set invalid** (the value is missing afterwards – a gap instead of an invented value), **interpolate** or **set a value**. Everything can be undone (Ctrl+Z), the overview shows before/after.

For long activities the chart can be zoomed without selecting anything: mouse wheel, the − / + buttons and the overview bar below the chart (click or drag to move the window), double-click shows everything again. "Zoom to selection" enlarges a marked range. Gaps longer than a minute (pauses) can be collapsed into a thin strip with “Hide pauses” – display only: the pause is shown with its duration in the chart, the FIT file stays unchanged.

The result is a new FIT file: changed samples (heart rate, power, cadence, altitude, speed, distance), recalculated avg/max per lap and session (altitude incl. min; speed stored in m/s as FIT uses; distance: totalDistance), heart-rate zones recalculated (if the file has them). Calories, normalized power and total ascent/descent stay as recorded.

### Privacy
Everything runs locally in your browser. No files are uploaded. Only the map tiles are loaded from OpenStreetMap.

---

## Entwicklung / Development

Reines HTML/JavaScript ohne Build-Schritt. / Plain HTML/JavaScript, no build step.

```bash
python -m http.server 8000        # dann / then http://localhost:8000
npm install                       # FIT SDK fuer die Tests / FIT SDK for tests
node test/run-merge.test.mjs <aktivitaet.fit>
node test/swim-edit.test.mjs <schwimmen.fit>
node test/strength-edit.test.mjs <krafttraining.fit>
node test/multi-edit.test.mjs <multisport.fit>
node test/clean.test.mjs <aktivitaet.fit>
node tools/stamp.mjs                # vor jedem Commit: Versionsstempel in index.html (gegen Browser-Cache)
node test/make-demo.mjs <aktivitaet.fit> <ordner>   # Demo-Dateien mit kuenstlicher Luecke
```

- `js/fit-io.js`: FIT lesen/schreiben mit dem [Garmin FIT JavaScript SDK](https://github.com/garmin/fit-javascript-sdk). Das SDK wird wegen seiner Lizenz nicht mitgeliefert: Im Browser kommt es per Import-Map aus dem npm-Paket (jsDelivr), in Node aus `node_modules`.
- `js/track.js`: FIT/GPX in eine einheitliche Spur
- `js/modules/run-merge.js`: Logik „Lücken füllen“ (ohne DOM, in Node testbar)
- `js/modules/swim-edit.js`: Logik „Schwimmen“ (ohne DOM, in Node testbar)
- `js/modules/strength-edit.js`: Logik „Krafttraining“ (ohne DOM, in Node testbar)
- `js/modules/multi-edit.js`: Logik „Multisport“ (ohne DOM, in Node testbar)
- `js/modules/clean-edit.js`: Logik „Bereinigen“ – Auffälligkeiten finden, Bereiche ändern (ohne DOM, in Node testbar)
- `js/modules/run-ui.js`: Oberfläche

Garmin, Garmin Connect und FIT sind Marken von Garmin Ltd. Dieses Projekt steht in keiner Verbindung zu Garmin.
Garmin, Garmin Connect and FIT are trademarks of Garmin Ltd. This project is not affiliated with Garmin.

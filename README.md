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
node tools/stamp.mjs                # vor jedem Commit: Versionsstempel in index.html (gegen Browser-Cache)
node test/make-demo.mjs <aktivitaet.fit> <ordner>   # Demo-Dateien mit kuenstlicher Luecke
```

- `js/fit-io.js`: FIT lesen/schreiben mit dem [Garmin FIT JavaScript SDK](https://github.com/garmin/fit-javascript-sdk). Das SDK wird wegen seiner Lizenz nicht mitgeliefert: Im Browser kommt es per Import-Map aus dem npm-Paket (jsDelivr), in Node aus `node_modules`.
- `js/track.js`: FIT/GPX in eine einheitliche Spur
- `js/modules/run-merge.js`: Logik „Lücken füllen“ (ohne DOM, in Node testbar)
- `js/modules/swim-edit.js`: Logik „Schwimmen“ (ohne DOM, in Node testbar)
- `js/modules/strength-edit.js`: Logik „Krafttraining“ (ohne DOM, in Node testbar)
- `js/modules/multi-edit.js`: Logik „Multisport“ (ohne DOM, in Node testbar)
- `js/modules/run-ui.js`: Oberfläche

Garmin, Garmin Connect und FIT sind Marken von Garmin Ltd. Dieses Projekt steht in keiner Verbindung zu Garmin.
Garmin, Garmin Connect and FIT are trademarks of Garmin Ltd. This project is not affiliated with Garmin.

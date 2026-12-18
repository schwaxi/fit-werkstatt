# FIT-Werkstatt Garmin-Link (Browser-Erweiterung)

**Deutsch** · [English](#english)

Mit dieser kleinen Erweiterung kannst du in der FIT-Werkstatt (Bereich „Lücken füllen“) einfach den Link einer Garmin-Connect-Aktivität einfügen, z. B. `https://connect.garmin.com/app/activity/12345678`. Bei deinen eigenen Aktivitäten holt sie die Original-FIT-Datei (wie „Original exportieren“, alle Bereiche), bei der Begleitung die Aktivitätsdetails. Ohne Entwicklertools und ohne Datei-Speichern.

**Warum eine Erweiterung?** Browser verbieten einer Webseite, Daten von einer anderen Seite abzurufen, bei der du angemeldet bist. Eine Erweiterung darf das mit deiner Erlaubnis.

**Was sie tut:** Wenn du in der FIT-Werkstatt auf „Holen“ klickst, öffnet sie im Hintergrund einen Garmin-Connect-Tab (oder nutzt einen offenen), ruft dort mit deiner bestehenden Anmeldung genau die Aktivitätsdetails dieser einen Aktivität ab und gibt sie an die FIT-Werkstatt-Seite weiter. Sie speichert nichts, sendet nichts an andere Server und liest weder Passwort noch Anmeldedaten aus. Der Code sind drei kurze Dateien in diesem Ordner.

## Installieren (Chrome oder Edge)
1. Diesen Ordner `extension` auf deinen Rechner holen: auf GitHub **Code → Download ZIP**, entpacken.
2. In Chrome `chrome://extensions` öffnen (Edge: `edge://extensions`).
3. Rechts oben **Entwicklermodus** einschalten.
4. **Entpackte Erweiterung laden** und den Ordner `extension` wählen.
5. Die FIT-Werkstatt neu laden. Unter den Feldern steht dann „Erweiterung bereit“.

**Aktualisieren:** neue Dateien in deinen Ordner kopieren, dann bei `chrome://extensions` an der Erweiterung auf ↻ (Neu laden) klicken.

Du musst im selben Browser bei connect.garmin.com angemeldet sein. Aktivitäten anderer Personen gehen nur, wenn sie für dein Konto sichtbar sind.

---

## English

This small extension lets you paste a Garmin Connect activity link into FIT-Werkstatt ("Fill gaps"), e.g. `https://connect.garmin.com/app/activity/12345678`, and fetches the activity details directly.

**Why an extension?** Browsers do not let a web page read data from another site you are signed in to. An extension may, with your permission.

**What it does:** When you click "Fetch", it uses a Garmin Connect tab (opening one in the background if needed), fetches the details of exactly that activity with your existing sign-in and hands them to the FIT-Werkstatt page. It stores nothing, sends nothing to other servers and does not read passwords or sign-in data.

## Install (Chrome or Edge)
1. Get this `extension` folder: on GitHub **Code → Download ZIP**, unzip.
2. Open `chrome://extensions` (Edge: `edge://extensions`).
3. Turn on **Developer mode**.
4. **Load unpacked** and choose the `extension` folder.
5. Reload FIT-Werkstatt. It then shows "Extension ready".

You need to be signed in to connect.garmin.com in the same browser.

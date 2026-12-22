# SmartMonitoringFrontend

Die Installationsanleitung und weitere Informationen befinden sich im Wiki.

## Diagrammkalender

Monats- und Wochenkalender mit einem kleinen Diagramm je Tag. Ein Klick auf einen Tag öffnet das
Tagesdiagramm (Originaldaten oder Mittelwerte, Linie oder Treppe, Min/Max/Ø). Funktioniert mit jeder
SmartData-Tabelle mit Zeitspalte und mit jedem numerischen Attribut; Zeitspalte und Attribute erkennt
die Komponente selbst.

### Einbindung

| Teil | Datei |
|---|---|
| Seite (Muster `charts.html`) | `sites/datavisus/calendar.html` |
| Optionen (Muster `charts.js`) | `js/datavisus/calendar.js` (`calendar_options`, `oo_change_options`) |
| Komponente | SWAC `components/Diagramcalendar/` (Abhängigkeit, liegt im SWAC-Repo) |
| Menü „Diagrammkalender“ | `data/admin/presets/base.json`: `tbl_navigationroute` id 503 (unter 500 „Datenvisualisierung“, neben Charts 501), `tbl_systemconfiguration` id 503 `func_datavisus_calendar` |
| Funktion ein/aus | `data/admin/functions/functions.json`: id 503 `func_datavisus_calendar` (wie Charts 501) |
| Texte | `data/languages/app_de.js`, `app_en.js`: `menu_datavisus_calendar`, `data_calendar_*`, `func_datavisus_calendar*` |

`configuration.js` muss nicht geändert werden; die Komponente nimmt die SmartData-Adresse aus
`SWAC_config.datasources`.

**Neue Installation:** Beim Installieren der Presets in **Admin → Setup** werden Menüroute 503 und
Systemkonfiguration 503 mit angelegt.

**Bestehende Installation:**

- **„Aktualisieren“** in Admin → Setup ergänzt nur den Eintrag `func_datavisus_calendar` (id 503) in
  `tbl_systemconfiguration`. Nur dieser Datenblock hat in `base.json` ein `checkfor` (`ckey`); dafür
  legt das Setup fehlende Einträge per POST an. Bestehende Einträge werden dabei weder geändert
  noch gelöscht.
- Die **Menüroute 503** in `tbl_navigationroute` ergänzt „Aktualisieren“ **nicht**, weil dieser
  Datenblock kein `checkfor` hat. Sie muss einmal per POST an SmartData angelegt werden:
  `POST /SmartData/smartdata/records/tbl_navigationroute?storage=smartmonitoring` mit
  `[{"id": 503, "name": "menu_datavisus_calendar", "rfrom": "*", "rto": "datavisus/calendar.html", "parent": 500, "active": true}]`.
  Danach lässt sich der Eintrag unter **Admin → Funktionen** ein- und ausschalten.
- ⚠️ **„Deinstallieren“** in Admin → Setup löscht die **ganze Tabelle** (`DELETE` der Collection mit
  `cascade=true`), also alle Menüeinträge bzw. die ganze Systemkonfiguration, nicht nur den Kalender.
- ⚠️ Ein Eintrag wird nur mit id gelöscht: `DELETE …/records/tbl_navigationroute/503?storage=smartmonitoring`.
  Ohne `/503` löscht SmartData **alle** Einträge der Tabelle.

In einer anderen Seite:

```html
<div id="calendar" swa="Diagramcalendar FROM {{data_collection}} OPTIONS calendar_options"></div>
```

### URL-Parameter

| Parameter | Beispiel | Bedeutung |
|---|---|---|
| `data_collection` | `exampledata_timeseries` | Tabelle des Geräts (setzt die Geräteauswahl `oo_change`). Ohne Angabe: erstes Gerät aus `tbl_observedobject`. |
| `month` | `2026-03` | angezeigter Monat. Ohne Angabe: Monat der neuesten Daten. |
| `view`, `week` | `view=week&week=2026-03-23` | Wochenansicht ab Montag |
| `attrs` | `double_1,double_2` | ausgewählte Attribute (fehlende werden ignoriert) |
| `interval` | `15` | Mittelwert-Intervall in Minuten |
| `style` | `step` | Treppe statt Linie |

Beim Gerätewechsel bleiben `month`, `week`, `view`, `attrs`, `interval` und `style` erhalten.

### Optionen (`calendar_options`)

Alle Optionen sind optional. Die Seite setzt nur `showWhenNoData: true` und `startMonth: 'latest'`.

| Option | Standard | Bedeutung |
|---|---|---|
| `attributes` | `[]` | vorausgewählte Attribute, leer = erstes verfügbares |
| `view` | `'month'` | Startansicht `'month'` oder `'week'` |
| `interval` / `weekInterval` | `15` / `5` | Mittelwert-Intervall in Monat / Woche (Minuten, 0 = Rohdaten) |
| `intervalChoices` | `[1, 5, 10, 15, 30, 60]` | auswählbare Intervalle |
| `lineStyle` | `'line'` | `'line'` oder `'step'` (Treppe); ein Intervall ohne Daten bleibt leer |
| `startMonth` | `'latest'` | `'latest'`, `'today'` oder `'JJJJ-MM'` |
| `detailIntervalMinutes` / `detailIntervalChoices` | `0` / `[0, 15, 30, 60]` | Auflösung des Tagesdiagramms (0 = Originaldaten) |
| `attributeMeta` | `{}` | Anzeigename, Einheit, Farbe je Attribut, auch `'<tabelle>.<attribut>'` |
| `attributeFactors` | `{}` | Anzeige-Faktor je Messwert, z. B. `{inn_temp: 0.1}`; überschreibt die Temperatur-Automatik (`1` schaltet sie ab), auch `'<tabelle>.<attribut>'` |
| `excludeAttrs`, `excludePrefixes`, `excludeSuffixes` | `null` | Spalten, die keine Messwerte sind (ersetzt die Standardliste) |
| `timeZone` / `dataTimeZone` | `'Europe/Berlin'` / `null` | Anzeige in MEZ/MESZ; Zone für Zeitstempel ohne Zone |
| `timeAttr` | `null` | Zeitspalte erzwingen (sonst `ts` bzw. erste timestamp-Spalte) |
| `gapFactor` | `2.5` | nur Originaldaten: Lücke ab üblichem Messabstand × Faktor |
| `maxRecords` | `200000` | Warnung ab dieser Anzahl Datensätze je Abruf |
| `autoSelectFirstDevice` | `true` | ohne Tabelle das erste Gerät nehmen |
| `syncUrl` | `true` | Zeitraum und Auswahl in die URL schreiben |

Vollständige Liste: `desc.opts` in `components/Diagramcalendar/Diagramcalendar.js` (SWAC).

### Namen der Messwerte

Der Kalender zeigt statt des Spaltennamens (z. B. `bestrahlung_solms57sh_a`) den Namen aus der
Sprachdatei, so wie andere SWAC-Komponenten auch: `SWAC.lang.getTranslationForId(<spaltenname>)`,
also der **Spaltenname als Schlüssel** in `data/languages/app_de.js` bzw. `app_en.js`.

```js
// app_de.js
bestrahlung_solms57sh_a: 'Einstrahlung Sensor 57 A',
```

- Reihenfolge: `label` in `attributeMeta` der Seite → Sprachdatei → Spaltenname.
- Die Namen stehen nur in der Sprachdatei. Einheiten, Farben und Skalengrenzen stehen in der
  Komponente (`components/Diagramcalendar/libs/calendar-config.js`) und werden angehängt,
  z. B. „Innentemperatur (°C)“.
- HTML-Entities wie `&uuml;` sind erlaubt und werden für die Anzeige aufgelöst.
- Der Schlüssel gilt für alle Tabellen mit dieser Spalte. Braucht eine Tabelle einen anderen
  Namen, geht das über `attributeMeta` mit `'<tabelle>.<attribut>': {label: '…'}`.
- Enthalten: die früheren Standardnamen (`inn_temp`, `co2`, `pm2_5` …), `rosenheim_th_asi16515`
  (5 Messwerte) und `rosenheim_th_suntracker` (25 Messwerte).
- Nach einem Sprachwechsel gelten die neuen Namen nach dem nächsten Laden der Seite.

### Temperaturen in Zehntel (z. B. `inn_temp` = 79 → 7,9 °C)

Manche Geräte speichern Temperaturen ×10. Der Kalender rechnet sie nur für die Anzeige um; die Daten
in der Datenbank bleiben unverändert.

- **Nur Temperaturen:** Einheit `°C` (aus `attributeMeta` bzw. `calendar-config.js`) oder „temp“ im
  Namen. Feuchte, Einstrahlung usw. werden nie umgerechnet.
- **Automatik je Messwert und Tabelle:** Min und Max über die **ganze Tabelle** (nicht je Tag oder
  Monat). Liegt einer davon außerhalb von −30 … 60 °C, gilt Faktor 0,1, sonst 1.
  Beispiel `rosenheim_th_asi16515`: `inn_temp` −18 … 395 → 0,1; `temp` −1 … 39 → 1.
- **Option `attributeFactors`** überschreibt die Automatik (siehe Tabelle oben). Mit Option fragt
  der Kalender für diesen Messwert kein Min/Max ab.
- Die Umrechnung gilt überall: Minis, Tagesdiagramm, Ø/Min/Max, Tooltip und y-Achse. Neben dem
  Messwert steht dann „umgerechnet ÷10“.
- **Laufzeit:** SmartData kennt kein MIN/MAX, daher zwei Abrufe je Temperatur (sortiert, je ein
  Datensatz), nur für die **ausgewählten** Messwerte, einmal je Sitzung und gleichzeitig mit dem
  Monatsabruf. Gemessen am 30.11.2026 auf `rosenheim_th_asi16515` (668 749 Datensätze, kein Index
  auf `inn_temp`) über `/SmartDataHELIOS`: ein Messwert ≈ 1,2–1,4 s, zwei Temperaturen ≈ 2,5–2,7 s,
  Monatsabruf ≈ 1,6 s. Über die lokale Kopie in `/SmartData` (SmartDeveloper): 0,1–0,6 s.
  Wer das vermeiden will, setzt den Faktor per Option.

### Test-URLs (lokal, SmartDeveloper)

- Monat: <http://localhost:8080/SmartMonitoringFrontend/sites/datavisus/calendar.html?data_collection=exampledata_timeseries&month=2026-03>
- Woche mit Zeitumstellung: <http://localhost:8080/SmartMonitoringFrontend/sites/datavisus/calendar.html?data_collection=exampledata_timeseries&view=week&week=2026-03-23&attrs=double_1,double_2>
- Treppe: <http://localhost:8080/SmartMonitoringFrontend/sites/datavisus/calendar.html?data_collection=exampledata_timeseries&month=2026-03&style=step>
- ohne Parameter (erstes Gerät, neueste Daten): <http://localhost:8080/SmartMonitoringFrontend/sites/datavisus/calendar.html>

### Offene Fragen

- **`checkfor` für `tbl_navigationroute` in `base.json`, ja oder nein?**
  Vorteil: „Aktualisieren“ würde neue Menüeinträge wie Route 503 in bestehenden Installationen
  selbst ergänzen, ohne manuellen POST. Nachteil: Das ändert das Setup-Verhalten für alle
  Installationen; dort absichtlich gelöschte Menüeinträge würden beim Aktualisieren wieder angeboten.

## Solarview

Sonnenstand am Standort eines Geräts (Ticket #56): berechnet und gemessen im Vergleich.
Aussehen, Anordnung und Bedienung wie das Mockup `solarview-concept/mockup/index.html` (Team-Repo);
das Mockup ist die Vorlage, die Komponente liefert die echten Daten dahinter.

- **Auswahl:** Ort (Gerätestandort aus `tbl_location` oder „Manuelle Koordinaten …“ mit Zeitzone),
  Datum ‹ › Heute, Uhrzeit-Regler mit Zone (z. B. „MESZ = UTC+2“), Jetzt, ▶ Tag abspielen,
  Vergleichsbahnen, Messwerte des Geräts. Hinweise (Zeitumstellung, fehlender Standort) gelb darunter.
- **Kennzahlen:** Sonnenhöhe, Azimut, Aufgang, wahrer Mittag, Untergang, Tageslänge, Einstrahlung
  (erster gewählter W/m²-Messwert mit Clear-Sky) und **Höhe gemessen** mit Abweichung zur
  Berechnung (zur Uhrzeit und über den Tag).
- **Sonnenstandsdiagramm (polar):** Himmelsrichtungen N/O/S/W, Höhenringe, gewählter Tag mit
  Stundenmarken, längster, kürzester und mittlerer Tag (Tagundnachtgleiche, Näherung), Sonne.
  Kein gemessener Punkt: Der Suntracker liefert nur den Zenit, keinen Azimut.
- **Sonnenhöhe über der Uhrzeit:** Nacht grau, Auf-/Untergang gestrichelt mit Uhrzeit, berechnete
  Höhe, gemessene Höhe (90° − Zenit) als dunkle Punkte.
- **Einstrahlung:** gewählte W/m²-Messwerte (Mittel je 10 min), Clear-Sky (Haurwitz), rote Punkte
  für unplausible Werte (über 20 W/m², während die Sonne mehr als 2° unter dem Horizont steht).
  Der Bewölkungsindex k = ghi / Clear-Sky erscheint nur bei einer Spalte `ghi` (waagerechte
  Fläche); beim Suntracker steht stattdessen „k nur für ghi (waagerechte Fläche)“.
- **Weitere Messwerte:** nur wenn gewählt, ein Diagramm je Einheit (z. B. °C).
- **Vergleichstage:** Tabelle mit Aufgang, wahrem Mittag, Untergang, Mittagshöhe, Tageslänge;
  Klick auf eine Zeile öffnet den Tag. Darunter Link zum Diagramm-Kalender des Monats.
- In allen Zeitdiagrammen setzt Klicken oder Ziehen die Uhrzeit; der Tooltip zeigt berechnete Höhe
  und Azimut, Messwerte und die Abweichung der gemessenen Höhe.
- Aus dem Mockup bewusst nicht übernommen: „Sensorfehler simulieren“ (nur für Beispieldaten),
  feste Teststandorte in der Ort-Liste, Mockup-Kopfzeile (im System die SWAC-Navigation).

### Warum SVG und nicht SWAC Charts/Chart.js

Die Diagramme sind wie im Mockup eigene SVG-Zeichnungen (Rechenteil in
`components/Solarview/libs/solar-chart.js`, in Node getestet). Das **Polardiagramm** (Azimut als
Winkel, Höhe als Abstand vom Rand, Stundenmarken an der Bahn), die **Nachtflächen** und Auf-/
Untergangslinien auf der Zeitachse und das **Klicken/Ziehen in die Diagramme zum Setzen der
Uhrzeit** gehen mit Chart.js nicht oder nur umständlich (eigene Plugins, eigene Projektion, eigene
Pointer-Behandlung). Mit SVG ist das wenig Code, ohne zusätzliche Bibliothek, und sieht genauso aus
wie das abgestimmte Mockup.

### Einbindung

| Teil | Datei |
|---|---|
| Seite (Muster `calendar.html`) | `sites/datavisus/solarview.html` |
| Optionen | `js/datavisus/solarview.js` (`solarview_options`, `oo_change_options`) |
| Komponente | SWAC `components/Solarview/` (nutzt `components/Diagramcalendar/libs/`; Diagramme als SVG, ohne Chart.js) |
| Menü „Solarview“ | `base.json`: `tbl_navigationroute` id 504 (unter 500), `tbl_systemconfiguration` id 504 `func_datavisus_solarview`; `functions.json`: Funktion 504 |
| Texte | `app_de.js`, `app_en.js`: `menu_datavisus_solarview`, `data_solarview_*`, `func_datavisus_solarview*`; Namen der Messwerte wie beim Diagrammkalender |

Wie beim Kalender ergänzt „Aktualisieren“ im Setup nur `tbl_systemconfiguration` 504, die Route 504
muss in bestehenden Installationen einmal per POST angelegt werden. `configuration.js` bleibt unverändert.

```html
<div id="solarview" swa="Solarview FROM {{data_collection}} OPTIONS solarview_options"></div>
```

URL-Parameter: `data_collection`, `date` (JJJJ-MM-TT), `time` (HH:MM Ortszeit), `attrs`, bei
manueller Eingabe `lat`, `lon` und ggf. `zone`. Beim Gerätewechsel bleiben `date`, `time` und
`attrs` erhalten.

### Optionen (`solarview_options`)

| Option | Standard | Bedeutung |
|---|---|---|
| `locationIds` | `{}` | `tbl_location.id` je Tabelle oder Geräte-ID, z. B. `{rosenheim_th_suntracker: 206}` (keine Koordinaten im Code) |
| `sunAttributes` | `{}` | Art einer Spalte: `'zenith'` (Höhe = 90° − Wert), `'elevation'` oder `'none'`; ohne Eintrag gelten Spalten mit „zenith“/„zenit“ im Namen als Zenit |
| `attributes` | `[]` | vorausgewählte Messwerte; leer = erste Einstrahlung (W/m²) und alle Zenit-Spalten |
| `timeZone` / `dataTimeZone` | `'Europe/Berlin'` / `null` | Anzeige; Zone für `ts` ohne Zone (`null` = wie `timeZone`) |
| `stepMinutes` | `10` | Punktabstand der berechneten Bahnen |
| `interval` | `10` | Mittelwert der Messwerte je Minuten in den Diagrammen (0 = Originalwerte) |
| `showCompare` | `true` | Vergleichsbahnen anzeigen |
| `attributeMeta` | `{}` | Einheit, Farbe, Name je Messwert (wie beim Kalender) |
| `calendarPageUrl` | `'calendar.html'` | Ziel des Links zum Diagramm-Kalender (`null` = kein Link) |
| `sunSource` | `'local'` | Quelle des Sonnenstands; später `'smartphysics'` |

### Standort

Der Standort kommt aus `tbl_location`, nie aus dem Code. Reihenfolge:

1. Verknüpfung `tbl_location_join_oo` des Geräts (gültig laut `valid_from`/`valid_until`)
2. `tbl_location` mit demselben Namen wie das Gerät
3. Option `locationIds`
4. sonst Eingabe von Breite und Länge auf der Seite (`?lat=…&lon=…`)

Suntracker: `tbl_location` id 206 „TH Rosenheim - suntracker“, Länge 12.107941, Breite 47.866918
(in `/SmartDataHELIOS`). Dort greift Schritt 2, weil die Verknüpfung nicht stimmt (siehe Offene
Fragen). In der lokalen `/SmartData` (SmartDeveloper) fehlt id 206; für den Test wird sie per POST
angelegt. **Wichtig:** SmartData nimmt die Koordinaten beim POST nur als WKT-Text
`"POINT Z(länge breite höhe)"` an, nicht als GeoJSON-Objekt (beim Lesen kommt GeoJSON zurück;
die Komponente versteht beides):

```powershell
$sd = "http://localhost:8080/SmartData/smartdata/records"
Invoke-RestMethod -Method Post -Uri "$sd/tbl_location?storage=smartmonitoring" -ContentType "application/json; charset=utf-8" -Body '[{"id": 206, "name": "TH Rosenheim - suntracker", "coordinates": "POINT Z(12.107941 47.866918 0)"}]'
Invoke-RestMethod -Method Post -Uri "$sd/tbl_location_join_oo?storage=smartmonitoring" -ContentType "application/json; charset=utf-8" -Body '[{"id": 206, "oo_id": 10, "loc_id": 206}]'
```

Entfernen (zuerst die Verknüpfung, **immer mit `/206`**; ohne id löscht SmartData alle Einträge):
`DELETE $sd/tbl_location_join_oo/206?storage=smartmonitoring`, dann `DELETE $sd/tbl_location/206?storage=smartmonitoring`.

### Zeit und Messwerte

`ts` im Suntracker ist **deutsche Ortszeit ohne Zone** (bestätigt über `unixtime`: `ts`
2026-07-15T08:00:00 = 06:00 UTC). Solarview liest `ts` wie der Diagrammkalender als `Europe/Berlin`
(`dataTimeZone`). Vergleich mit echten Werten vom 15.07.2026 (`zenith_solms57sh_a`, Höhe = 90° − Zenit):

| Uhrzeit | gemessen | berechnet | Abweichung | `ts` als UTC gelesen |
|---|---|---|---|---|
| 08:00 | 23,26° | 22,76° | +0,50° | −19,43° |
| 12:00 | 59,99° | 59,36° | +0,62° | −2,28° |
| 14:00 | 63,31° | 62,26° | +1,05° | +15,12° |
| 18:00 | 31,01° | 28,59° | +2,41° | +22,02° |

Über den Tag (Sonne über 5°): Ø 1,25°, max. 2,78°. Die Abweichung wächst zum Nachmittag; Ursache
offen (Ausrichtung des Trackers, Mittelungsintervall oder Zeitbezug des Werts).

Die Clear-Sky-Kurve (Haurwitz) gilt für eine **waagerechte** Fläche. Der Suntracker misst auf eine
der Sonne zugewandte Fläche; der Vergleich ist daher nur grob.

### Später: Berechnung auf dem Server (SmartPhysics)

`components/Solarview/libs/sun-provider.js` hat dieselbe Schnittstelle wie die geplante REST-API
(`solarview-concept/API.md` im Team-Repo): `position`, `path`, `compare`, `times` mit denselben
Feldnamen (`elevationDeg`, `azimuthDeg`, `compass`, `sunTimes`, `paths`; Zeiten als ISO 8601 mit
Versatz). Heute rechnet `createLocalProvider()` mit SunCalc im Browser. Für SmartPhysics reicht ein
`createRemoteProvider('/SmartPhysics/smartphysics/')`, der dieselben Methoden per `GET /sun/…`
füllt, und die Option `sunSource: 'smartphysics'`; an der Komponente ändert sich nichts. Die
Abweichung gemessen/berechnet wird aus den Bahnpunkten interpoliert, braucht also auch dann nur eine
Anfrage je Tag.

### SunCalc: Prüfung (Abhängigkeiten und Stabilität)

| Punkt | Befund (geprüft am 30.11.2026) |
|---|---|
| Version | **2.1.4** (npm `suncalc`, veröffentlicht 10.11.2026), Datei `components/Solarview/libs/vendor/suncalc.js` = `suncalc.cjs` aus dem Paket, unverändert |
| Prüfsumme | SHA-256 `3d561e863be9f567d607960cfa34e203fb848364fedba2fe3899199959dd0165`; Tarball-Integrität mit der npm-Registry abgeglichen; der Test prüft die Datei bei jedem Lauf |
| Lizenz | BSD-2-Clause, © 2026 Volodymyr Agafonkin (`SUNCALC-LICENSE.txt`); in `package.json` fehlt das Feld `license`, die LICENSE-Datei liegt bei |
| Abhängigkeiten | **keine** (weder `dependencies` noch `peerDependencies`); eine Datei, 17 KB, kein Build |
| Letzte Änderung | 2.1.4 am 10.11.2026; 2.1.3 und 2.1.4 ändern nur `getTimes` (Auf-/Untergang am Rand des Kalendertags) |
| Stabilität | Version 2 erst seit 18.06.2026, seitdem **8 Versionen** (2.0.0 bis 2.1.4), ein Betreuer. Darum fest eingebundene Version mit Prüfsumme statt automatischer Updates; ein Update nur mit erneutem Genauigkeitstest. |
| Genauigkeit | gegen die NOAA-Portierung des Java-Rechners, 5 Orte, 5 Tage, stündlich (262 Punkte, Sonne über 2°): Höhe max. **0,0133°**, Azimut max. **0,0336°**, Auf- und Untergang max. **3 s** (46 Ereignisse). Minden 21.06. 12:00: Aufgang/Untergang 05:02:26/21:49:52 wie Java. |
| Nicht enthalten | Deklination, Stundenwinkel, Zeitgleichung (liefert SunCalc nicht; der Java-Rechner/SmartPhysics schon) |

### Test-URLs (lokal, SmartDeveloper)

- Suntracker am 15.07.2026 um 14:00: <http://localhost:8080/SmartMonitoringFrontend/sites/datavisus/solarview.html?data_collection=rosenheim_th_suntracker&date=2026-07-15&time=14:00>
- Zeitumstellung (23-h-Tag): `…&date=2026-03-29&time=03:30`
- ohne Standort in `tbl_location`: `…&lat=47.866918&lon=12.107941`

### Offene Fragen

- **HELIOS: Verknüpfung des Suntrackers falsch.** In `/SmartDataHELIOS` verbindet
  `tbl_location_join_oo` den Standort 206 mit `oo_id` 206, das Gerät „TH Rosenheim - suntracker“ hat
  aber id 13; für `oo_id` 13 gibt es keine Verknüpfung. Solarview findet den Standort trotzdem über
  den gleichen Namen (Schritt 2). Nicht geändert, bitte mit dem Betreuer klären.
- Ursache der wachsenden Abweichung gemessen/berechnet am Nachmittag (bis 2,8° am 15.07.2026).
- Clear-Sky-Modell für eine nachgeführte Fläche (statt Haurwitz für die Waagerechte).
## Präsentationsfall zur Datenverfügbarkeit in Rosenheim

Bei lokalen Geräten öffnet ein Klick auf eine Zelle die in der JSON-Datei konfigurierten Ziele für den gewählten Zeitraum. Bei HELIOS zeigt das Pop-up die beteiligten Quellen. Über „Zoom into period“ lassen sich die fünf Minuten einzeln prüfen. „Verfügbarkeit anzeigen“ führt zur ganzen Stunde zurück. Die lokalen Geräte-IDs und die HELIOS-IDs gehören zu verschiedenen Datenbanken.

Für einen Vergleich von Wolkenbildern und Sonneneinstrahlung sucht das Team Minuten, in denen beide Geräte Daten liefern. Die Seite fragt das HELIOS-Archiv im lokalen Payara über `/SmartDataHELIOS/smartdata/records/` ab. Alle Uhrzeiten sind Rosenheimer Ortszeit.

1. [Kamera und Einstrahlung am 15. Juni 2026 öffnen](http://localhost:8080/SmartMonitoringFrontend/sites/dataavailability/availability.html?source=helios&window=camera). Zwischen 12 und 13 Uhr sind 240 Bildzeitpunkte der ASI 16515 und vier Einstrahlungsmessungen des Suntrackers vorhanden. Die Kamera belegt jede Minute. Beim Suntracker zeigt beispielsweise die Zelle von 12:00 bis 12:05 **20 %** an. Eine der fünf Minuten enthält eine Messung.
2. Den Satelliten über das Auge ausblenden. Die gemeinsame Zeile zeigt die vier Abschnitte mit zeitweiser Überlappung von Kamera und Suntracker. In der Zeitleiste lässt sich die gemeinsame Minute je Abschnitt ablesen. Ein regelmäßiger Viertelstundentakt des Suntrackers erklärt hier die geringe Minutenbelegung.
3. [Satellitenvergleich am 16. Mai 2025 öffnen](http://localhost:8080/SmartMonitoringFrontend/sites/dataavailability/availability.html?source=helios&window=satellite). Zwischen 06 und 07 Uhr enthalten vier Fünf-Minuten-Abschnitte Werte des Satellitenkanals IR_108. Für die Kamera fehlen in dieser Stunde Bilder. Ein Vergleich aller drei Quellen ist daher in beiden untersuchten Stunden nicht möglich.

Die Auswertung zählt Minuten mit mindestens einem Bildpfad, Einstrahlungswert oder IR-Wert. Mehrere Bilder oder Rasterpixel in derselben Minute zählen einmal. Nur teilweise belegte Gerätezellen tragen eine Prozentzahl. Die Balken zeigen die belegten Minuten in der jeweiligen Zellenfarbe.

Pro Archivstunde laufen höchstens zehn Anfragen nacheinander. Kamera und Suntracker liefern jeweils nur Zeitstempel, mit einer Obergrenze von 720 Datensätzen und einem zusätzlichen Datensatz zur Erkennung einer Überschreitung. Für das Satellitenraster werden höchstens acht einzelne Zeitstempel abgefragt. Bei überschrittenem Limit oder Zeitüberschreitung erscheint eine Fehlermeldung. Erfolgreich geladene Stunden bleiben für die Dauer des Seitenaufrufs im Speicher.

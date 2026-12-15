# SmartMonitoringFrontend

Die Installationsanleitung und weitere Informationen befinden sich im Wiki.

## Präsentationsfall zur Datenverfügbarkeit in Rosenheim

Bei lokalen Geräten öffnet ein Klick auf eine Zelle die in der JSON-Datei konfigurierten Ziele für den gewählten Zeitraum. Bei HELIOS zeigt das Pop-up die beteiligten Quellen. Über „Zoom into period“ lassen sich die fünf Minuten einzeln prüfen. „Verfügbarkeit anzeigen“ führt zur ganzen Stunde zurück. Die lokalen Geräte-IDs und die HELIOS-IDs gehören zu verschiedenen Datenbanken.

Für einen Vergleich von Wolkenbildern und Sonneneinstrahlung sucht das Team Minuten, in denen beide Geräte Daten liefern. Die Seite fragt das HELIOS-Archiv im lokalen Payara über `/SmartDataHELIOS/smartdata/records/` ab. Alle Uhrzeiten sind Rosenheimer Ortszeit.

1. [Kamera und Einstrahlung am 15. Juni 2026 öffnen](http://localhost:8080/SmartMonitoringFrontend/sites/dataavailability/availability.html?source=helios&window=camera). Zwischen 12 und 13 Uhr sind 240 Bildzeitpunkte der ASI 16515 und vier Einstrahlungsmessungen des Suntrackers vorhanden. Die Kamera belegt jede Minute. Beim Suntracker zeigt beispielsweise die Zelle von 12:00 bis 12:05 **20 %** an. Eine der fünf Minuten enthält eine Messung.
2. Den Satelliten über das Auge ausblenden. Die gemeinsame Zeile zeigt die vier Abschnitte mit zeitweiser Überlappung von Kamera und Suntracker. In der Zeitleiste lässt sich die gemeinsame Minute je Abschnitt ablesen. Ein regelmäßiger Viertelstundentakt des Suntrackers erklärt hier die geringe Minutenbelegung.
3. [Satellitenvergleich am 16. Mai 2025 öffnen](http://localhost:8080/SmartMonitoringFrontend/sites/dataavailability/availability.html?source=helios&window=satellite). Zwischen 06 und 07 Uhr enthalten vier Fünf-Minuten-Abschnitte Werte des Satellitenkanals IR_108. Für die Kamera fehlen in dieser Stunde Bilder. Ein Vergleich aller drei Quellen ist daher in beiden untersuchten Stunden nicht möglich.

Die Auswertung zählt Minuten mit mindestens einem Bildpfad, Einstrahlungswert oder IR-Wert. Mehrere Bilder oder Rasterpixel in derselben Minute zählen einmal. Nur teilweise belegte Gerätezellen tragen eine Prozentzahl. Die Balken zeigen die belegten Minuten in der jeweiligen Zellenfarbe.

Pro Archivstunde laufen höchstens zehn Anfragen nacheinander. Kamera und Suntracker liefern jeweils nur Zeitstempel, mit einer Obergrenze von 720 Datensätzen und einem zusätzlichen Datensatz zur Erkennung einer Überschreitung. Für das Satellitenraster werden höchstens acht einzelne Zeitstempel abgefragt. Bei überschrittenem Limit oder Zeitüberschreitung erscheint eine Fehlermeldung. Erfolgreich geladene Stunden bleiben für die Dauer des Seitenaufrufs im Speicher.

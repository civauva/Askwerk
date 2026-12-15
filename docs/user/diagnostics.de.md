<!-- SPDX-License-Identifier: Apache-2.0 -->
# Diagnose

*English: [diagnostics.md](diagnostics.md)*

Wer Askwerk betreibt, sieht auf einen Blick, ob alles läuft, auch ohne Überwachungssystem. Installations-Administratoren
öffnen **Dieses Askwerk → Diagnose**. Die Seite liest alle 30 Sekunden neu; **Aktualisieren** liest sofort.

![Diagnose](images/diagnostics.png)

Die Zeile oben fasst zusammen: **Alles läuft**, oder wie viele Dinge einen Blick wert sind. Daneben stehen die Version
und wie lange Askwerk schon läuft.

## Bestandteile

- **Datenbank**: bereit, und wie schnell sie antwortet.
- **Hintergrundarbeit**: wann Askwerk zuletzt nach Arbeit gesehen hat. Das geschieht alle 15 Sekunden; nach 5 Minuten
  ohne Runde wird der Punkt gelb.
- **E-Mail**: wie viele E-Mails in den letzten 24 Stunden gesendet wurden und wie viele fehlschlugen, oder *Nicht
  eingerichtet*.
- **Dateispeicher**: freier Platz dort, wo Askwerk hochgeladene Dateien, Exporte und Sicherungen ablegt; gelb unter 1 GB.
- **Überwachung**: wohin Askwerk Traces, Metriken und Protokolle sendet, oder *Keine: Protokolle gehen auf die Konsole*.
  Eingestellt wird das mit der üblichen Umgebungsvariable `OTEL_EXPORTER_OTLP_ENDPOINT`; sie gilt ab dem Start von
  Askwerk.

## Letzte Stunde

Anfragen an Askwerk mit ihrer mittleren Dauer und der Dauer der langsamsten 5 %; Serverfehler; begonnene und
abgeschlossene Antworten; fehlgeschlagene Anmeldungen und gesperrte Konten; Fehler in Browsern, im Designer und in
Umfragen. Die kleinen Balken zeigen die Stunde in Schritten zu 5 Minuten.

## Hintergrundarbeit

Für jede Art von Arbeit (Einladungen und Erinnerungen, Webhooks, Dateilieferungen, Exporte, Enddaten sowie nachts
Aufbewahrung, Protokollprüfung und Sicherung): wie viel jetzt wartet und wie lange das Älteste schon wartet, wie viel in
den letzten 24 Stunden erledigt wurde und fehlschlug, und der letzte Fehler. Fehlgeschlagene Arbeit wird erneut
versucht, bis zu 5-mal.

## Letzte Fehler

Die letzten 200 Fehler seit dem Start von Askwerk: wann, wo (die Anfrage oder die Seite im Designer oder in der Umfrage)
und was. Die **Referenz** ist dieselbe, die Personen in einer Fehlermeldung sehen; eine Meldung wie „Referenz:
7d3e2c10…“ findet sich also hier. **Kopieren** legt die ganze Referenz in die Zwischenablage. E-Mail-Adressen,
Abfrageteile von Adressen und lange Zahlen werden entfernt.

## Gut zu wissen

- Zähler und Fehler zählen seit dem letzten Start von Askwerk und sind nach einem Neustart weg. Für den Verlauf ein
  Überwachungssystem anbinden (siehe Überwachung).
- Mit mehr als einer Askwerk-Instanz zeigt jede Seite die Instanz, die geantwortet hat.

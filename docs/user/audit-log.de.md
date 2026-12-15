<!-- SPDX-License-Identifier: Apache-2.0 -->
# Protokoll

*English: [audit-log.md](audit-log.md)*

Unter **Verwaltung → Protokoll** sehen Sie, wer in Ihrer Organisation was getan hat, und wann. Inhaber und Admins
lesen es.

## Was wird festgehalten?
<!-- go: audit -->

Alles, was Personen, API-Schlüssel und Askwerk selbst in der Organisation getan haben: wer, wann und was sich geändert
hat. Antworten auf Umfragen werden hier nicht festgehalten.

Einträge werden nie geändert oder gelöscht, auch nicht, wenn Antworten nach ihrer Aufbewahrungsfrist gelöscht werden.
Auch das Exportieren des Protokolls wird festgehalten.

## Eintrag finden
<!-- go: audit -->

1. Geben Sie einen Namen oder einen Eintrag in das Suchfeld ein.
2. Grenzen Sie die Liste mit **Wer**, **Art** und **Zeitraum** ein. Die Liste beginnt mit den **Letzten 30 Tagen**.
3. Wählen Sie einen Eintrag. Er öffnet sich neben der Liste mit **Was sich geändert hat**.

Ein Eintrag zu einer Umfrage hat **Umfrage öffnen**. **Mehr anzeigen** unter der Liste lädt ältere Einträge.

## Protokoll exportieren
<!-- go: audit -->

Wählen Sie **Exportieren** und dann:

- **CSV**: die Einträge, die die Filter zeigen, für eine Tabellenkalkulation;
- **JSON**: mit allen Änderungen und den Prüfsummen.

## Ist das Protokoll unverändert?
<!-- go: audit -->

Askwerk prüft das Protokoll jede Nacht. **Jetzt prüfen** prüft es sofort. **Unverändert** heißt: Kein Eintrag wurde
geändert oder entfernt.

**Verändert** heißt: Jemand mit direktem Zugriff auf die Datenbank hat einen Eintrag geändert oder entfernt. Askwerk
selbst tut das nie. Ein Hinweis nennt den Eintrag, und die Einträge davor sind unverändert. Die Inhaber werden per
E-Mail informiert. Exportieren Sie das Protokoll sofort und bewahren Sie eine Sicherung von vor der Änderung auf.

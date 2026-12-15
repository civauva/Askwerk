<!-- SPDX-License-Identifier: Apache-2.0 -->
# Sicherungen

*English: [backups.md](backups.md)*

Eine Sicherung enthält das ganze Askwerk: Organisationen, Personen, Umfragen, Antworten, Dateien und Einstellungen.
Installations-Administratoren öffnen **Dieses Askwerk → Sicherungen**, um Sicherungen zu erstellen, einen Zeitplan
festzulegen und zu wählen, wohin sie gehen.

## Jetzt sichern
<!-- go: installation.backups -->

Wählen Sie **Jetzt sichern**. Die Liste zeigt die Sicherung, bis sie fertig ist; dann speichert **Herunterladen** in
ihrer Zeile eine Kopie auf Ihrem Computer. Es läuft immer nur eine Sicherung gleichzeitig.

## Einen Zeitplan festlegen
<!-- go: installation.backups -->

1. Wählen Sie unter **Zeitplan** **Täglich** oder **Wöchentlich**. Bei wöchentlichen Sicherungen wählen Sie den Tag.
2. Legen Sie die Uhrzeit fest und wie viele Sicherungen bleiben, von 1 bis 365.
3. Wählen Sie **Speichern**.

Gibt es mehr Sicherungen, als Sie behalten, werden die ältesten gelöscht. Die Zeile oben sagt, wann die nächste
Sicherung läuft.

## Wohin Sicherungen gehen
<!-- go: installation.backups -->

Wählen Sie unter **Wohin** **Auf diesem Server** oder **SFTP-Server**.

- **Auf diesem Server**: Eine Sicherung geht mit dem Server verloren. Laden Sie sie herunter oder wählen Sie einen
  SFTP-Server.
- **SFTP-Server**: Geben Sie **Benutzer**, **Server**, **Port**, **Passwort oder Schlüssel** und **Ordner** ein.
  **Verbindung testen** prüft, ob Askwerk sich anmelden und in den Ordner schreiben kann.

## Das Passwort für Sicherungen
<!-- go: installation.backups -->

Das **Passwort für Sicherungen** ist empfohlen. Es verschlüsselt jede Sicherung und braucht mindestens 8 Zeichen. Ohne
das Passwort lässt sich eine Sicherung nicht wiederherstellen; bewahren Sie es deshalb nicht nur auf diesem Server
auf.

Ohne Passwort enthält eine Sicherung den Schlüssel zu Ihren gespeicherten Geheimnissen unverschlüsselt; bewahren Sie sie
so sicher auf wie die Daten. **Passwort entfernen** macht Sicherungen ab dann unverschlüsselt.

## Eine Sicherung wiederherstellen
<!-- go: installation.backups -->

Eine Sicherung wird in ein neues, leeres Askwerk wiederhergestellt, beim Einrichten:

1. Starten Sie Askwerk mit demselben Datenschlüssel (`ASKWERK_DATA_KEY`), mit dem die Sicherung erstellt wurde.
2. Wählen Sie auf der ersten Seite **Eine Sicherung wiederherstellen**.
3. Wählen Sie die Sicherungsdatei. Ist sie verschlüsselt, geben Sie ihr Passwort ein und wählen Sie **Prüfen**.
4. Wählen Sie **Wiederherstellen**. Askwerk startet mit den wiederhergestellten Daten neu, und Sie melden sich an.

Eine Sicherung aus einer neueren Askwerk-Version wird abgelehnt; aktualisieren Sie zuerst Askwerk.

## Wenn eine Sicherung fehlschlägt
<!-- go: installation.backups -->

Die Zeile der Sicherung zeigt **Fehlgeschlagen** und den Grund, und die Administratoren bekommen eine E-Mail.
**Erneut versuchen** startet eine neue Sicherung. Downloads, Löschungen und jede Sicherung werden im Protokoll
festgehalten.

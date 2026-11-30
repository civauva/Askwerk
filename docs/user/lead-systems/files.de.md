<!-- SPDX-License-Identifier: Apache-2.0 -->
# Dateilieferungen

*English: [files.md](files.md) · Zurück zu [Ihr führendes System anbinden](README.de.md)*

Askwerk erstellt die Dateien und liefert sie aus, oder holt Personenlisten ab, nach einem Zeitplan. Bei Ihnen wird
nichts installiert; Ihr führendes System liest und schreibt Dateien wie bisher.

## Wann sie passen

Dateilieferungen passen, wenn Ihr führendes System **CSV- oder Excel-Dateien** einlesen und ausgeben kann, meist aus
einem Ordner auf einem SFTP-Server, und keine API hat, die Askwerk aufrufen könnte. Hat es eine API, ist der
[API-Weg](../../api/connect-a-crm.md) schneller: Antworten kommen in Sekunden statt nach Zeitplan.

| Art | Was Askwerk tut | Typischer Einsatz |
|---|---|---|
| **Antworten** | schreibt die seit der letzten Lieferung abgeschlossenen Antworten als CSV oder Excel | jeden Morgen gehen die Antworten in den Import-Ordner des Fundraising |
| **Persönliche Links** | schreibt ein ZIP mit einer Liste der Links aller Personen und einem QR-Code pro Person | die Druckerei mischt Links und QR-Codes in einen Briefversand |
| **Personen abholen** | liest CSV- oder Excel-Listen aus einem SFTP-Ordner und lädt die Personen darin ein | das führende System legt jeden Abend eine Spenderliste ab; Askwerk lädt sie ein |

Lieferungen gehen in einen **SFTP**-Ordner oder an eine **E-Mail**-Adresse. Personen abholen geht nur über SFTP.

## Einrichten

Eigentümer und Administratoren öffnen **Verbindungen → Dateilieferungen** und wählen **+ Neue Dateilieferung**.

![Das Formular einer neuen Dateilieferung: was, Umfrage, Format, wohin, wann und ein Name](images/files-new.png)

1. **Was:** Antworten, Persönliche Links oder Personen abholen.
2. **Umfrage:** die Umfrage, um deren Antworten oder Personen es geht.
3. **Format** (Antworten): Excel oder CSV; eine Zeile pro Antwortbogen oder pro Antwort; Texte, Codes oder beides.
   Persönliche Links sind immer ein ZIP (siehe unten).
4. **Liefern an:**
   - **SFTP:** Name des Servers, Port (meist 22), Benutzername, Ordner, und Passwort oder privater Schlüssel (den ganzen
     Schlüssel einfügen, von `-----BEGIN` bis zum Ende). Passwort oder Schlüssel werden verschlüsselt gespeichert und
     nie wieder angezeigt; für einen neuen einfach neu eingeben.
   - **E-Mail:** die Adresse. Dateien über 20 MB brauchen SFTP.
5. **Wann:**
   - **Jeden Tag um** eine Uhrzeit, in der Zeitzone Ihrer Installation.
   - **Jede Stunde**, zur vollen Stunde.
   - **Bald nach Neuem**: Askwerk schaut alle 5 Minuten und liefert nur, wenn es Neues gibt.
6. **Name**, damit Sie die Lieferung wiedererkennen, oder den Vorschlag behalten.

Speichern, dann **Jetzt eine Testdatei senden** wählen. Ein Test schickt eine Datei wie ein echter Lauf (bei Antworten:
alle bisher abgeschlossenen), merkt sich aber nichts, sodass der nächste echte Lauf trotzdem alles Neue liefert. Bei
*Personen abholen* schaut der Test nur in den Ordner und nennt die wartenden Dateien.

![Eine Lieferung mit ihrem Plan, ihren Aktionen und ihrem Verlauf](images/files-activity.png)

Die Bildschirmfotos zeigen die englische Oberfläche; die deutsche hat dieselben Felder.

**Jetzt ausführen** führt die Lieferung sofort aus, wie geplant. **Pausieren** hält sie an, bis Sie sie fortsetzen;
**Ändern** und **Löschen** tun, was sie sagen.

## Was wo ankommt

### Antworten

Jeder Lauf schreibt die **seit dem letzten Lauf abgeschlossenen** Antworten, sodass jede Antwort genau einmal ankommt.
Ein Lauf ohne Neues schreibt keine Datei und zeigt *Nichts Neues*. Die Datei heißt nach der Umfrage und der Zeit, in der
Zeitzone Ihrer Installation, zum Beispiel `spring-donor-survey-20261127-060000.xlsx`.

Eine CSV mit einer Zeile pro Antwortbogen und Texten sieht so aus; die Spalten sind die Variablen der Umfrage, wie in
jedem Export:

```csv
response_id,status,version,language,started_at,completed_at,duration_seconds,SAT,SOURCE_1,SOURCE_2,SOURCE_OTHER,BEFORE,EMAIL
0199f1c2-0000-7000-8000-0000000000aa,complete,1,en,2026-11-27T08:14:25Z,2026-11-27T08:14:25Z,0,4,,,,Ja,
```

Das vollständige Beispiel ist [examples/answers.csv](examples/answers.csv). CSV-Dateien beginnen mit einer
Byte-Reihenfolge-Markierung, damit Excel Umlaute richtig liest.

### Persönliche Links

Jeder Lauf schreibt die **seit dem letzten Lauf hinzugekommenen** Personen als ZIP:

- `links.csv` mit einer Zeile pro Person: Externe ID, Name, E-Mail (leer bei Personen, die per Brief eingeladen werden),
  persönlicher Link und die Datei des QR-Codes;
- `qr/0001-100200.png` und so weiter: ein QR-Code pro Person mit ihrem persönlichen Link.

```csv
external_id,name,email,link,qr_file
100200,Erika Muster,,https://surveys.example.org/s/kz26b7mq?t=Qm9vR2lYb2xs,qr/0001-100200.png
100201,Jonas Berger,jonas@acme.at,https://surveys.example.org/s/kz26b7mq?t=Qm9vR2lYb2xs,qr/0002-100201.png
```

Das vollständige Beispiel ist [examples/links.csv](examples/links.csv). Personen ohne E-Mail-Adresse bekommen nur ihren
Link, nie eine E-Mail; so kommen Personen über die API mit Externer ID ohne E-Mail in eine Umfrage, oder über
*Personen abholen*.

### Personen abholen

Jeder Lauf liest die CSV- und Excel-Dateien, die direkt im Ordner liegen (höchstens 20 pro Lauf):

- **Spalten** werden wie im Import-Dialog erkannt: eine E-Mail-Spalte, ein Name (oder Vor- und Nachname), eine Sprache
  und die Nummer der Person als Externe ID (Überschriften wie *External ID*, *Personennummer*, *Personalnummer* oder
  *CRM ID*). Andere Spalten werden Felder für Platzhalter in Nachrichten.
- **Jede Person** wird über die Externe ID erkannt, sonst über die E-Mail; bekannte Personen bekommen die neuen Angaben
  und behalten ihren Link. Wer eine Externe ID und keine E-Mail hat, wird per Brief eingeladen: ein persönlicher Link,
  nie eine E-Mail.
- **Einladungs-E-Mails** gehen nur hinaus, wenn Sie *Jeder Person mit Adresse auch eine Einladung per E-Mail senden*
  angekreuzt haben.
- **Die Datei** wandert danach in den Unterordner `done`. Eine Datei, die keine Personenliste ist (keine Spalte für
  E-Mail oder Externe ID), wandert nach `failed`.

Die Meldung des Laufs sagt, wie viele Personen aus wie vielen Listen kamen und wie viele Zeilen nicht gelesen werden
konnten.

## Wenn etwas nicht klappt

Jeder Lauf steht unter **Verlauf** mit dem, was er getan hat. Ein fehlgeschlagener Lauf wird zur nächsten geplanten
Zeit wiederholt; nichts geht verloren, weil der nächste Lauf trotzdem alles seit dem letzten erfolgreichen liefert.

| Der Verlauf sagt | Was tun |
|---|---|
| The SFTP server could not be reached. | Name und Port des Servers prüfen, und ob der Server Askwerks Adresse hereinlässt. |
| The SFTP server refused the user name, password or key. | Unter **Ändern** Passwort oder Schlüssel neu eingeben. |
| The folder does not exist on the SFTP server. | Den Ordner anlegen oder unter **Ändern** korrigieren. |
| The SFTP user may not write to or read from the folder. | Dem Benutzer Rechte auf den Ordner geben. |
| The SFTP server's key changed since the first connection. | Askwerk merkt sich den Schlüssel des Servers bei der ersten Verbindung und schickt nichts an einen Server mit anderem Schlüssel. Wurde der Server absichtlich ersetzt, **Dem neuen Schlüssel vertrauen** wählen; sonst die IT fragen, denn jemand könnte sich als Ihr Server ausgeben. |
| The file is too large for email (over 20 MB). | Per SFTP liefern. |
| Email is not set up for this installation. | Den Betrieb bitten, E-Mail einzurichten, oder per SFTP liefern. |
| Too many rows for Excel; choose CSV. | Unter **Ändern** CSV wählen. |
| Nichts Neues | Nichts zu tun: es gab nichts zu liefern. |
| … lines not read (no email or External ID) | Diese Zeilen einer Liste hatten keins von beiden; die übrigen wurden eingeladen. |

Die Meldungen im Verlauf sind derzeit Englisch.

## Für Entwickler

- Die Beispiele auf dieser Seite stammen aus Askwerks eigenen Tests (`FileDeliveriesApiTests`), sie zeigen also immer,
  was Askwerk wirklich schreibt.
- Dateilieferungen werden in der App eingerichtet; die [Public API](../../api/responses.md) bietet dieselben Antworten
  für Systeme, die sie lieber abholen (Englisch).

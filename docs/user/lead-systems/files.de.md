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
   Persönliche Links: ein ZIP mit QR-Codes oder eine CSV mit den Spalten, die Sie wählen (siehe unten).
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

**Als CSV mit gewählten Spalten.** Wählen Sie **CSV** statt *ZIP mit QR-Codes*, wenn die Liste an ein Versandwerkzeug
oder zurück in Ihr Leitsystem geht. Haken Sie die Spalten an, die Sie brauchen, geben Sie jeder die Überschrift, die
der Empfänger erwartet, und bringen Sie sie in die richtige Reihenfolge: Externe ID, Vorname, Nachname, Name, E-Mail,
Sprache, persönlicher Link, Token und jedes Feld, das mit den Personen reist (zum Beispiel `contact_no`). Unter
**Mehr** wählen Sie das Trennzeichen (`;` als Vorgabe, `,` oder Tabulator) und ob die erste Zeile die Überschriften
trägt. Die Datei ist UTF-8 und heißt etwa `donor-survey-links-20261209-140500.csv`:

```csv
person_no;contact_no;last;access_code;survey_url
100482;880112;Berger;Qm9vR2lYb2xs;https://surveys.example.org/s/kz26b7mq?t=Qm9vR2lYb2xs
```

### Personen abholen

Jeder Lauf liest die CSV- und Excel-Dateien, die direkt im Ordner liegen (höchstens 20 pro Lauf):

- **Spalten** werden wie im Import-Dialog erkannt: eine E-Mail-Spalte, ein Name (oder Vor- und Nachname), eine Sprache
  und die Nummer der Person als Externe ID (Überschriften wie *External ID*, *Personennummer*, *Personalnummer* oder
  *CRM ID*). Geburtsdatum (*Geburtsdatum*, *gebdat*), Straße, PLZ, Ort und Kundennummer werden auch gelesen. Andere
  Spalten werden Felder für Platzhalter in Nachrichten.
- **Teilnehmerlisten aus LimeSurvey** gehen so, wie sie sind: eine Überschrift `attribute_3 <kdnr>` zählt als `kdnr`;
  der Name in den spitzen Klammern ist der Name der Spalte und des Felds.
- **Die Kodierung** darf UTF-8 oder Windows-1252 sein (was Excel unter Windows oft schreibt): Umlaute und ß kommen in
  beiden Fällen richtig an.
- **Von Hand festgelegte Spalten** gehen vor der Vermutung: wenn eine Überschrift ein Wort Ihres Systems ist, öffnen
  Sie die Lieferung, wählen unter *Spalten* den Knopf *Spalten einer Beispieldatei zeigen…* und legen fest, was jede
  Spalte ist — zum Beispiel `kdnr` als *Kundennummer*, `briefanrede` als Feld `letter_salutation` oder *Nicht lesen*.
  Die Beispieldatei zeigt nur die Spalten: niemand wird eingeladen, und sie wird nicht aufbewahrt. Gespeichert wird nur,
  was von der Vermutung abweicht (markiert mit *festgelegt*); jede andere Spalte bleibt eine Vermutung, damit neue
  Spalten in späteren Listen auch gelesen werden. Per API tun die `peopleColumns` der Lieferung (`header`, `role` und für
  ein Feld seinen Namen `field`) dasselbe.
- **Eine Token-Spalte** (*Token*, *Link token*, *Access token*) gibt einer neuen Person das Token, das Ihr System
  gemacht hat: Ihr Link ist dann `…/s/{code}?t={token}`, derselbe Link, den Ihr System gedruckt oder verschickt hat. Ein
  Token hat 8 bis 100 Buchstaben, Ziffern, `-` und `_` und gilt einmal pro Umfrage; ohne eines macht Askwerk eines.
  Bekannte Personen behalten ihren Link.
- **Jede Person** wird über die Externe ID innerhalb ihrer Kundennummer erkannt, sonst über die E-Mail; bekannte
  Personen bekommen die neuen Angaben und behalten ihren Link. Dieselbe Externe ID unter zwei Kundennummern sind zwei
  Personen, weil viele Systeme Personen pro Kunde nummerieren. Wer eine Externe ID und keine E-Mail hat, wird per Brief eingeladen: ein persönlicher Link,
  nie eine E-Mail.
- **Einladungs-E-Mails** gehen nur hinaus, wenn Sie *Jeder Person mit Adresse auch eine Einladung per E-Mail senden*
  angekreuzt haben.
- **Die Datei** wandert danach in den Unterordner `done`. Eine Datei, die keine Personenliste ist (keine Spalte für
  E-Mail oder Externe ID), wandert nach `failed`.

Die Meldung des Laufs sagt, wie viele Personen aus wie vielen Listen kamen und wie viele Zeilen nicht gelesen werden
konnten und warum.

**Oder eine Liste hochladen.** Eine Liste muss nicht aus einem Ordner kommen. Öffnen Sie die Lieferung und wählen Sie
*Liste hochladen…* (CSV oder Excel, höchstens 10 MB): Sie wird mit denselben Spalten gelesen, die Personen werden
genauso eingeladen, und sie steht sofort in der Aktivität. Unter *Per API* steht die Adresse, an die Ihr System seine
Listen schickt (Berechtigung `participants:write`; siehe [Personenlisten](../../api/people-lists.de.md)). Ohne Server
stellen Sie *Listen kommen aus* auf *Nur hochladen*: Dann ist nichts geplant und nichts läuft von selbst. Eine
pausierte Lieferung nimmt keine Listen an.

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
| … lines not read (token already used in this survey) | Eine andere Person der Umfrage hat dieses Token. Jeder Person ein eigenes Token geben. |
| … lines not read (token not 8 to 100 letters, digits, - or _) | Das Token verlängern oder andere Zeichen weglassen. |
| … lines not read (no name) | Eine neue Person braucht Vor- und Nachname oder einen Namen. |

Die Meldungen im Verlauf sind derzeit Englisch.

## Für Entwickler

- Die Beispiele auf dieser Seite stammen aus Askwerks eigenen Tests (`FileDeliveriesApiTests`), sie zeigen also immer,
  was Askwerk wirklich schreibt.
- Dateilieferungen werden in der App eingerichtet; die [Public API](../../api/responses.md) bietet dieselben Antworten
  für Systeme, die sie lieber abholen (Englisch).

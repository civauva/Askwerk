<!-- SPDX-License-Identifier: Apache-2.0 -->
# Die Brücke

*English: [bridge.md](bridge.md) · Zurück zu [Ihr führendes System anbinden](README.de.md)*

Die Brücke ist ein kleines Programm, das **in Ihrem Netzwerk neben Ihrer Datenbank** läuft und die Antworten
hineinschreibt. Sie installieren sie einmal; danach richten Sie alles in Askwerk ein und sehen dort, was geschieht,
unter **Verbindungen → Brücken**.

## Wann sie passt

Nehmen Sie die Brücke, wenn Ihr führendes System **eine Datenbank in Ihrem Netzwerk** ist (SQL Server, PostgreSQL,
MySQL oder MariaDB), ohne API, die Askwerk aufrufen könnte, und ohne Dateiimport. Liest Ihr System Dateien ein, brauchen
[Dateilieferungen](files.de.md) keine Installation; hat es eine API, ist der [API-Weg](../../api/connect-a-crm.md)
(Englisch) der direkteste.

Was die Brücke tut:

- **Sie ruft nur nach außen.** Sie fragt Askwerk alle 30 Sekunden per HTTPS, ob es etwas zu schreiben gibt. Von außen
  muss nichts die Brücke erreichen: kein offener Port, kein VPN.
- **Die Passwörter bleiben auf der Brücke.** Passwörter für Datenbanken und SFTP stehen in den Einstellungen der Brücke.
  Askwerk kennt nur die Namen der Verbindungen, Ordner, Tabellen und Spalten, die die Brücke meldet. Eine Zeile Ihrer
  Datenbank sieht Askwerk nie.
- **Eine Transaktion je Antwortbogen.** Jeder Bogen wird ganz oder gar nicht geschrieben. Ändert sich ein Bogen, werden
  seine alten Zeilen ersetzt, nichts wird doppelt geschrieben.
- **Kein SQL aus dem Browser.** Was die Brücke schreibt, setzt sich aus Schritten, Tabellen, Spalten und Werten
  zusammen, die Sie wählen; die Anweisungen baut sie selbst, mit Parametern. Eigenes SQL läuft nur, wenn es an der
  Brücke eingeschaltet ist.

## Installieren

Die Brücke ist dasselbe Programm als Container (Linux) oder als Windows-Dienst. Sie braucht:

- ausgehendes HTTPS zur Adresse Ihres Askwerk;
- Zugriff auf Ihre Datenbank, mit einem Datenbankbenutzer, der in den zugeordneten Tabellen **lesen, einfügen, ändern
  und löschen** darf (und den Katalog lesen, damit sie die Tabellen melden kann). Geben Sie ihm nur die Rechte, die
  Ihre Schritte brauchen;
- für Dateien: Schreibrecht im Ordner oder ein SFTP-Konto.

### Als Container

```sh
docker run -d --name askwerk-bridge --restart unless-stopped \
  -v askwerk-bridge:/app/data \
  -e Bridge__AskwerkUrl=https://umfragen.example.org \
  -e Bridge__Connections__crm__Provider=sqlserver \
  -e "Bridge__Connections__crm__ConnectionString=Server=crm-db;Database=Crm;User Id=askwerk_bridge;Password=…;TrustServerCertificate=true" \
  askwerk-bridge
```

Das Image bauen Sie aus dem Repository von Askwerk mit `docker build -f src/bridge/Dockerfile -t askwerk-bridge .`. Das
Volume behält den Schlüssel der Brücke, so bleibt sie nach einem Update verbunden.

### Als Windows-Dienst

Veröffentlichen Sie das Programm (`dotnet publish src/bridge/Askwerk.Bridge -c Release -r win-x64 -o C:\AskwerkBridge`),
legen Sie die Einstellungen in `C:\AskwerkBridge\bridge.json` ab und richten Sie den Dienst ein:

```powershell
sc.exe create "Askwerk Bridge" binPath= "C:\AskwerkBridge\askwerk-bridge.exe" start= auto
sc.exe start "Askwerk Bridge"
```

Nur das Konto des Dienstes sollte den Ordner lesen dürfen: `bridge.json` enthält die Passwörter, `data\bridge.key` den
Schlüssel der Brücke.

### Einstellungen

`bridge.json` neben dem Programm, oder dieselben Einstellungen als Umgebungsvariablen (`Bridge__AskwerkUrl`, …), die
Vorrang haben:

```json
{
  "Bridge": {
    "AskwerkUrl": "https://umfragen.example.org",
    "PollSeconds": 30,
    "AllowCustomSql": false,
    "Connections": {
      "crm": {
        "Provider": "sqlserver",
        "ConnectionString": "Server=crm-db;Database=Crm;User Id=askwerk_bridge;Password=…;TrustServerCertificate=true"
      }
    },
    "Folders": {
      "drop": { "Path": "\\\\fileserver\\umfragen\\ein" },
      "partner": { "Host": "sftp.example.org", "User": "askwerk", "Password": "…", "Path": "/upload" }
    }
  }
}
```

| Einstellung | Bedeutung |
|---|---|
| `AskwerkUrl` | die Adresse Ihres Askwerk |
| `Connections` | ein Eintrag je Datenbank, unter einem Namen, den Askwerk zeigt (hier `crm`); `Provider` ist `sqlserver`, `postgresql` oder `mysql` (auch für MariaDB) |
| `Folders` | ein Eintrag je Ordner für Dateien, unter einem Namen, den Askwerk zeigt: ein `Path`, den die Brücke erreicht, oder ein SFTP-Server (`Host`, `Port`, `User`, `Password` oder `PrivateKeyFile`, `Path`) |
| `PollSeconds` | wie oft sie nach neuen Antworten fragt; mindestens 10 |
| `KeyFile` | wo der Schlüssel aus dem Verbinden liegt; sonst `data/bridge.key` |
| `AllowCustomSql` | lässt Schritte mit eigenem SQL an dieser Brücke laufen; aus |

## Verbinden

Beim ersten Start zeigt die Brücke einen Code in ihrem Log (`docker logs askwerk-bridge` oder das Windows-Ereignisprotokoll):

```
Pair this bridge: in Askwerk, open Connections → Bridges → Pair a bridge and type the code K7Q-4WX-9P (valid until 09:15).
```

In Askwerk öffnen Inhaber und Administratoren **Verbindungen → Brücken**, wählen **Brücke verbinden** und geben den
Code und einen Namen ein.

![Eine Brücke verbinden: der Code der Brücke in drei Feldern und ein Name](images/bridge-pair.png)

Der Code gilt 15 Minuten; danach zeigt die Brücke einen neuen. Binnen einer Minute nach dem Verbinden meldet die Brücke,
was sie erreicht: jede Verbindung mit Datenbankversion, Tabellen und Spalten, jeden Ordner und ob eigenes SQL
eingeschaltet ist. **Läuft** heißt: Askwerk hat in den letzten drei Minuten von der Brücke gehört.

## Einrichten, was sie schreibt

Öffnen Sie die Brücke und wählen Sie **+ Neue Zuordnung**. Eine Zuordnung beginnt mit einem Rezept, nie leer:

![Sechs Anfänge: eine Tabelle, Kopf und Zeilen, wie im CRM, breite Tabelle, nur Dateien und Ihre eigenen Rezepte](images/bridge-recipes.png)

| Rezept | Schritte | Gut für |
|---|---|---|
| **Eine Tabelle, eine Zeile je Antwort** | Für jede Antwort | Auswertungen, eine einfache Antworttabelle |
| **Kopf und Zeilen** | Kopf anlegen, darunter Für jede Antwort | Systeme mit einem Fragebogen und seinen Zeilen |
| **Wie im CRM** | Person finden, Kontakt anlegen, Kopf anlegen, Für jede Antwort | CRMs mit Personen, Kontakten und Antwortzeilen |
| **Breite Tabelle** | eine Zeile je Antwortbogen anlegen, eine Spalte je Frage | flache Tabellen für Auswertungen |
| **Nur Dateien** | Datei schreiben | führende Systeme, die CSV oder Excel aus einem Ordner einlesen |
| **Ihre Rezepte** | wie gespeichert | den nächsten Kunden mit demselben führenden System |

Askwerk wählt die Tabellen, deren Namen passen (`person`, `contact`, `head`, `row`, …), und rät den Wert jeder Spalte
aus ihrem Namen; ändern Sie, was nicht passt.

### Der Editor

![Die Zuordnung: links die Schritte, rechts die Zeilen eines echten Antwortbogens](images/bridge-mapping.png)

- **Umfragen … Ändern** legt Name, Umfragen und Datenbank der Zuordnung fest und was geschieht, wenn sich ein
  Antwortbogen ändert.
- **Schritte** laufen einmal je Antwortbogen, von oben nach unten, alle in einer Transaktion. Das Ergebnis jedes
  Schritts hat einen **Namen** (`person`, `contact`, `head`), den spätere Schritte nutzen: der neue Schlüssel des
  Kontakts fließt in den Kopf, der des Kopfs in die Zeilen. Öffnen Sie einen Schritt, um ihn zu ändern; sein Etikett
  sagt **bereit**, was noch **offen** ist oder wie viele Fragen **nicht zugeordnet** sind.
- **Spalten** kommen aus der Meldung der Brücke. Pflichtspalten sind markiert und bleiben markiert, bis sie einen Wert
  haben; Spalten, die die Datenbank selbst füllt (Identity, Auto-Increment), fehlen; weitere Spalten liegen hinter
  **Zeigen**.
- **Die Vorschau** rechts zeigt, was ein echter, abgeschlossener Antwortbogen tun würde, Tabelle für Tabelle: die
  Zeilen, die er anlegt (`neu` für einen Schlüssel der Datenbank), was er nachschlägt, die Dateien, die er schreibt. Werte
  aus Ihrer Datenbank, etwa der Schlüssel der Person, stehen als Pfeil (`→ person.id`), denn Askwerk liest Ihre
  Datenbank nie. Die Pfeile oben führen zu älteren Bögen. Während Sie einrichten, wird nichts geschrieben.
- **+ Schritt hinzufügen** fügt eine der acht Arten unten hinzu. **Version N speichern** speichert; eine Zuordnung, die
  nicht zu den Tabellen passt, nimmt Askwerk nicht an.

### Die Schritte

| Schritt | Was er tut |
|---|---|
| **Finden** | schlägt eine Zeile über eine oder mehrere Spalten nach, z. B. `person`, wo `number` = External ID. Gibt es sie nicht: *Antwortbogen überspringen und auflisten*, *anhalten* (der Bogen schlägt fehl), *ohne sie weitermachen* oder *sie anlegen*. Sein Ergebnis ist die Spalte, die Sie wählen, meist der Schlüssel. |
| **Anlegen** | legt eine Zeile an; der Schlüssel, den die Datenbank vergibt, ist das Ergebnis des Schritts. |
| **Ändern** | ändert die zugeordneten Spalten einer Zeile, die ein Finden gefunden hat. |
| **Für jede Antwort** | legt eine Zeile je Antwort an oder je Frage (mehrere Optionen einer Frage zusammen, z. B. `Suche, Werbung`). Fragen lassen sich den Codes des führenden Systems zuordnen; die übrigen werden *als Text*, *wie sie sind* oder *gar nicht* geschrieben. |
| **Übersetzen** | eine Wertetabelle, z. B. `Ja → J`, `Nein → N`; andere Werte bleiben, wie sie sind, oder bleiben leer. Spätere Schritte nutzen sie als Wert. |
| **Übernehmen aus** | legt eine Zeile mit den Spalten der Zeile eines früheren Schritts an; gleichnamige Spalten werden sofort gefüllt. |
| **Datei schreiben** | CSV (UTF-8, Semikolons) oder Excel in einen Ordner der Brücke oder auf einen SFTP-Server; eine Zeile je Antwortbogen oder je Antwort; eine Datei je Antwortbogen, je Runde oder je Tag. |
| **Eigenes SQL** | eine eigene Anweisung mit Platzhaltern wie `@response.id` oder `@step:person.id`. Sie läuft nur, wenn `AllowCustomSql` an der Brücke eingeschaltet ist; sonst zeigt der Editor sie als ausgeschaltet. |

### Werte

| Wert | Was er ist |
|---|---|
| Antwortbogen-ID | die ID des Antwortbogens; geschrieben, ersetzt ein geänderter Bogen damit seine Zeilen |
| Abgeschlossen am | wann der Bogen abgeschlossen wurde, in UTC |
| Sprache, Version der Umfrage, Kurzcode, Titel der Umfrage | des Bogens und seiner Umfrage |
| External ID, E-Mail | der eingeladenen Person; leer bei anonymen Bögen |
| Feld · *Name* | eines der Felder, mit denen die Person eingeladen wurde, z. B. ein zweiter Schlüssel, den Ihr System neben der External ID mitgeschickt hat; leer, wenn die Person es nicht hat. Der Editor bietet die Felder der Personen der Umfrage an. |
| Variable | die Variable der Antwort, z. B. `SOURCE_2` für die zweite Option von `SOURCE` |
| Fragecode | die Variable der Frage, z. B. `SOURCE`, oder der Code des führenden Systems, wo zugeordnet |
| Fragetext | die Frage, wie gestellt, in der Hauptsprache der Umfrage |
| Wert (Code) | die Antwort als Code, z. B. `2` |
| Text der Antwort | die Antwort als Text, z. B. `Werbung` |
| Als Text (nicht zugeordnet) | die Antwort einer noch nicht zugeordneten Frage, als Text |
| Fester Text | ein Text, den Sie eingeben, in jeder Zeile gleich; `{response.id}` und andere Werte in Klammern werden gefüllt, z. B. `Askwerk {response.id}` |
| Schritt N · Spalte | eine Spalte der Zeile eines früheren Schritts, z. B. die `id` der Person |
| Frage SAT | die Antwort einer Frage, für eine Spalte je Frage |

Werte werden in den Typ der Spalte gewandelt: Zahlen in Zahlenspalten, Zeitpunkte in Datumsspalten (in UTC), IDs in
Spalten vom Typ `uniqueidentifier` oder `uuid`, `1`/`0` in Ja-Nein-Spalten. Passt ein Wert nicht (ein Text in einer
Zahlenspalte), schlägt dieser Bogen fehl, mit dem Grund in der Aktivität.

### Neue Fragen

Bekommt eine Umfrage neue Fragen, sagt es die Vorschau: *2 Fragen sind noch nicht zugeordnet (NEW_1, NEW_2). Sie
werden als Text geschrieben, bis Sie sie zuordnen.* **Jetzt zuordnen** öffnet den Schritt. Eine breite Tabelle bekommt
keine neuen Spalten von selbst: legen Sie sie in Ihrer Datenbank an und ordnen Sie sie dann zu.

### Wenn sich ein Antwortbogen ändert

Unter **Ändern**: *seine Zeilen ersetzen* (vorgegeben) oder *jeden Antwortbogen nur einmal schreiben*. Zum Ersetzen
muss die Brücke die Zeilen eines Bogens wiederfinden: über die Spalte mit der Antwortbogen-ID, über den Schlüssel der
Zeile, auf die sie zeigen, oder über die Schlüssel, die die Datenbank vergeben hat und die Askwerk je Bogen behält. Ein
Schritt ohne all das ist markiert; dann schreiben Sie jeden Bogen nur einmal.

## Was wo landet

Nehmen Sie die Antworten eines Bogens, `SAT` = 4 und `BEFORE` = Ja, von der Person mit der External ID `100200`.

**Eine Tabelle**, mit den Spalten `response_id`, `person_nr`, `question` und `value`:

| response_id | person_nr | question | value |
|---|---|---|---|
| 0199f1c2-…-0000000000aa | 100200 | SAT | 4 |
| 0199f1c2-…-0000000000aa | 100200 | BEFORE | 1 |

Vor dem Schreiben löscht die Brücke die Zeilen mit dieser Antwortbogen-ID.

**Wie im CRM**: `person` über `number` finden, dann `contact`, `answer_head` und `answer_row`, mit `Ja → J`:

| person.id *(gefunden)* | contact.id *(neu)* | person_id | type | memo |
|---|---|---|---|---|
| 5512 | 9931 | 5512 | 19 | Askwerk 0199f1c2-… |

| answer_head.id *(neu)* | contact_id | completed_on |
|---|---|---|
| 17 | 9931 | 2026-11-27 08:00 |

| head_id | question | value | free_text |
|---|---|---|---|
| 17 | SAT | 4 | |
| 17 | BEFORE | J | |
| 17 | NEW_1 | | Sehr gut |

Ändert sich dieser Bogen, löscht die Brücke die Zeilen unter Kopf 17, Kopf 17 und Kontakt 9931 und schreibt sie neu;
die Person bleibt. Ein Bogen von jemandem ohne Zeile in `person` wird übersprungen und aufgelistet.

**Nur Dateien**, eine Zeile je Antwort in `answers-2026-11-27.csv` im Ordner `drop`:

```
response;completed;person;question;value;label
0199f1c2-…;2026-11-27 08:00:00;100200;SAT;4;4
```

Ein Bogen wird geschrieben, sobald er **abgeschlossen** ist; angefangene Bögen werden nicht geschrieben. Die Brücke
merkt sich je Umfrage, wo sie steht: nach einer Pause oder einem Halt macht sie dort weiter.

## Personen aus einer Tabelle holen

Eine Brücke kann auch in die andere Richtung arbeiten: Sie liest Personen aus einer **Tabelle oder Sicht** Ihres
Leitsystems und lädt sie zu einer Umfrage ein. Sie richten das einmal ein; für den nächsten Versand ändern Sie die Werte
und drücken **Jetzt ausführen**. Askwerk erzeugt die persönlichen Links; eine [Dateilieferung](files.de.md)
*Persönliche Links* gibt die Liste weiter, etwa als CSV per E-Mail.

Öffnen Sie die Brücke und wählen Sie **+ Personen holen**:

1. **Von:** die Datenbank und die Tabelle oder Sicht. Nur die Tabellen, die die Brücke gemeldet hat, sind wählbar. Mit
   einer Sicht bleibt die Auswahl in der Hand des Leitsystems.
2. **Welche Zeilen:** Bedingungen wie `list_no ist 4, 5`; mehrere Werte werden mit Kommas getrennt, mehrere Bedingungen
   müssen alle zutreffen. Ohne Bedingung wird jede Zeile geholt; Speichern fragt einmal nach.
3. **In die Umfrage:** eine Umfrage.
4. **Wer ist wer:** die Spalte mit der **External ID** (Pflicht; sie findet die Person beim nächsten Lauf wieder), Vor-
   und Nachname und die E-Mail. Ohne E-Mail wird die Person per Brief eingeladen: Sie bekommt einen Link, nie eine
   E-Mail. Unter *Mehr* lesen Sie die Sprache und das Token des Links aus Spalten.
5. **Felder, die mit der Person reisen:** Haken Sie die Spalten an, zum Beispiel `contact_no`. Sie kommen mit jeder
   Antwort zurück (API, Brücke, Dateien), damit die Antworten über mehr als einen Schlüssel zugeordnet werden können.
6. **Einladungen:** nur Links (Brief, Druckerei) oder Einladungen per E-Mail an Personen mit E-Mail.
7. **Wann:** nur mit „Jetzt ausführen“, stündlich oder täglich zu einer Uhrzeit (in der Zeitzone der Organisation).

**Testen** liest die Zeilen und lädt niemanden ein: Es zeigt, wie viele passen, wie viele neu und wie viele schon in der
Umfrage sind, und die ersten 5 Zeilen, damit Sie die Spalten prüfen können. **Jetzt ausführen** lädt ein. Wer schon in
der Umfrage ist, behält seinen Link; Name und Felder werden aktualisiert. Wer nicht mehr passt, bleibt eingeladen. Eine
Zeile, die Askwerk nicht einladen kann, wird mit ihrer Nummer und dem Grund gelistet, etwa „Zeile 17: keine External ID“.
Ein Lauf liest höchstens 50.000 Zeilen.

## Beobachten, beheben, zurückgehen

Öffnen Sie eine Zuordnung, um zu sehen, was sie getan hat:

![Die Aktivität einer Zuordnung: Zahlen, das Ergebnis jedes Bogens und die Läufe](images/bridge-activity.png)

- **Heute geschrieben, Wartend, Übersprungen, Fehlgeschlagen, Letzter Lauf** auf einen Blick.
- **Jeder Antwortbogen** mit der Person, seiner Umfrage, **Geschrieben** (mit seinen Zeilen), **Übersprungen** (z. B.
  *no row in dbo.person with number 999999*) oder **Fehlgeschlagen** (z. B. ein Wert, zu lang für seine Spalte), und der
  Version, die ihn geschrieben hat.
- **Die N übersprungenen und fehlgeschlagenen noch einmal schreiben**: nach einer Behebung (die Person gibt es jetzt,
  die Spalte ist breiter) schreibt die Brücke sie bei ihrer nächsten Runde neu.
- **Die letzten 50 testen** schreibt die neuesten 50 abgeschlossenen Bögen und **nimmt alles zurück**. Das Ergebnis
  steht bei den Läufen, markiert als *Test*. So sehen Sie, dass Tabellen, Rechte und Werte passen, ohne etwas zu
  schreiben.
- **Pausieren** hält die Zuordnung an, bis Sie sie fortsetzen; **Zuordnung bearbeiten** öffnet den Editor. Wo die Brücke
  steht, bleibt erhalten, nichts wird doppelt geschrieben.

Jedes Speichern ist eine **Version**:

![Die Versionen: was sich gegenüber der Version davor geändert hat, und ein Weg zurück](images/bridge-versions.png)

**Zurückgehen** speichert eine frühere Version als neueste, so lässt sich auch das Zurückgehen rückgängig machen.

**Als Rezept speichern** behält die Schritte der Zuordnung unter *Ihre Rezepte*, um die nächste Zuordnung damit zu
beginnen. **Als Datei exportieren** lädt sie herunter (`….askwerk-recipe.json`); **Datei laden** unter *Ihre Rezepte*
liest eine solche Datei ein, etwa beim nächsten Kunden mit demselben führenden System. Rezepte enthalten Namen von
Tabellen und Spalten, nie Daten oder Passwörter.

**Entfernen** beendet die Zuordnung; was sie geschrieben hat, bleibt in Ihrer Datenbank. Entfernen Sie die Brücke
selbst, gilt ihr Schlüssel sofort nicht mehr; das Programm zeigt dann einen neuen Code und lässt sich neu verbinden.

## Wenn etwas schiefgeht

Ein Bogen, der übersprungen wird oder fehlschlägt, wird zurückgenommen und mit dem Grund aufgelistet; die anderen
laufen weiter. Erreicht die Brücke die Datenbank oder einen Ordner nicht, endet die Runde, wo sie ist, und die nächste
versucht es erneut, so geht nichts verloren.

| Bildschirm oder Aktivität sagt | Was tun |
|---|---|
| **Nicht gesehen** | Die Brücke hat sich drei Minuten nicht gemeldet. Prüfen Sie, ob sie läuft (`docker ps`, die Windows-Dienste) und ob sie die Adresse Ihres Askwerk per HTTPS erreicht. |
| nicht erreichbar | Die Brücke erreicht die Datenbank oder den Ordner nicht. Der Grund steht daneben; prüfen Sie Verbindungszeichenfolge, Servernamen, SFTP-Konto und Firewall. |
| The tables no longer fit the mapping: … | Eine Tabelle oder Spalte wurde umbenannt oder entfernt. Die Brücke meldet die Änderung; öffnen Sie die Zuordnung und wählen Sie neu. |
| Übersprungen: no row in … | Ein Finden fand seine Zeile nicht. Legen Sie sie im führenden System an (oder stellen Sie das Finden auf *sie anlegen*), dann **… noch einmal schreiben**. |
| Fehlgeschlagen: String or binary data would be truncated | Ein Wert ist länger, als die Spalte erlaubt. Machen Sie die Spalte breiter oder schreiben Sie einen kürzeren Wert (den Code statt des Texts), dann noch einmal schreiben. |
| … is no number for … | Ein Text soll in eine Zahlenspalte. Wählen Sie einen anderen Wert oder einen Schritt Übersetzen. |
| … permission denied / The DELETE permission was denied | Dem Datenbankbenutzer fehlen Rechte an dieser Tabelle. Geben Sie ihm, was die Schritte brauchen. |
| Eigenes SQL ist an dieser Brücke ausgeschaltet | Schalten Sie `AllowCustomSql` in den Einstellungen der Brücke ein oder entfernen Sie den Schritt. |
| Diesen Code gibt es nicht oder er ist abgelaufen | Codes gelten 15 Minuten; geben Sie den neuesten ein, den die Brücke zeigt. |

## Für Entwickler

- Die Brücke ist Open Source (Apache-2.0) im Repository von Askwerk, `src/bridge`. Sie nutzt die
  [Public API](../../api/responses.md) (Englisch) mit einem gewöhnlichen API-Schlüssel, der Umfragen und Antworten liest
  und beim Verbinden entsteht, und einige eigene Aufrufe (`/api/v1/bridge/…`: Arbeit, Meldung, Ergebnisse je Bogen,
  geschrieben, noch einmal, Personen).
- Personen holen ist eine Zuordnung mit `recipe` `people` und einem Objekt `people`: `table`, `where` (`column`,
  `values`), `externalId`, `firstName`, `lastName`, `email`, `language`, `token`, `fields` (`column`, `name`), `send`,
  `schedule` (`manual`, `hourly`, `daily`) und `at`. Die Arbeitsliste nennt `job` (`answers` oder `people`) und
  `runRequestedAt`, wenn ein Lauf fällig ist; die Brücke schickt die Zeilen in Seiten zu 1.000 an
  `POST /api/v1/bridge/people`. Dieser Aufruf lädt nur in die Umfrage der Zuordnung ein; der Schlüssel der Brücke
  braucht also kein Recht, Teilnehmende zu ändern.
- Die Schritte sind eine gemeinsame Bibliothek (`Askwerk.Bridge.Recipes`): Vorschau in Askwerk und Schreiben der Brücke
  planen einen Bogen mit demselben Code, so zeigt die Vorschau genau, was geschrieben wird. Eine Zuordnung liegt als
  JSON vor: `recipe`, `onChange` (`replace` oder `once`) und `steps`, jeder mit `kind` (`find`, `create`, `update`,
  `each-answer`, `translate`, `copy`, `file`, `sql`), `name` und den Feldern seiner Art. Ein exportiertes Rezept ist
  dasselbe JSON in `{"format": "askwerk-bridge-recipe", "version": 1, "name": …, "settings": …}`.
- Werte heißen wie in Askwerk: `response.*`, `participant.*`, `answer.*`, `survey.*`, `step:name.spalte`,
  `question:CODE`. Eigenes SQL nutzt dieselben Namen mit `@` als Platzhalter; daraus werden Parameter.
- Die Tests von Askwerk lassen die echte Brücke gegen SQL Server, PostgreSQL und MySQL laufen (`BridgeDatabaseTests`):
  eine Tabelle, Kopf und Zeilen, wie im CRM mit einem Finden, das anlegt, Übersetzen, je Frage, eigenem SQL sowie CSV-
  und Excel-Dateien; eine zweite Runde, die nichts doppelt schreibt; ein übersprungener Bogen, nach der Behebung neu
  geschrieben; und ein Test, der zurücknimmt.

<!-- SPDX-License-Identifier: Apache-2.0 -->
# Eine Umfrage aus LimeSurvey oder Qualtrics importieren

*English: [import.md](import.md)*

Eine Umfrage aus LimeSurvey oder Qualtrics kommt als Entwurf in Askwerk an. Sie bekommen ihre Seiten, Fragen,
Antwortmöglichkeiten, Sprachen, Begrüßungs- und Danketexte und die einfachen Bedingungen. Antworten und Teilnehmende
kommen nicht mit.

## Die Umfrage exportieren

- **LimeSurvey 3 oder neuer:** Umfrage öffnen, dann **Anzeigen/Exportieren → Umfragestruktur (.lss)**.
- **Qualtrics:** Umfrage öffnen, dann **Werkzeuge → Import/Export → Umfrage exportieren**. Sie bekommen eine
  `.qsf`-Datei.

Eine Datei darf bis zu 10 MB groß sein. Ein Umfrage-Export ist meist viel kleiner; eine größere Datei enthält
vermutlich die Antworten.

## Importieren

1. In **Umfragen** **Neue Umfrage** wählen, dann **Aus einer Datei**.
2. Die Datei in das Feld ziehen oder auswählen. Askwerk liest sie und zeigt, was es gefunden hat, zum Beispiel
   *LimeSurvey 6 · 4 Seiten · 23 Fragen · Deutsch, Englisch*. Dann folgen drei Zahlen: Fragen **unverändert
   übernommen**, **vereinfacht** und **weggelassen**. Zu jeder vereinfachten oder weggelassenen Frage sagt eine Zeile,
   was passiert ist.
3. Der Titel kommt aus der Datei. Ändern Sie ihn nach Belieben; nur Sie und Ihre Kolleginnen und Kollegen sehen ihn.
   Auch die Sprachen kommen aus der Datei.
4. **Anlegen** wählen. Die Umfrage öffnet sich als Entwurf im Designer. Nichts wird veröffentlicht.

![Neue Umfrage aus einer Datei](images/import-file.png)

Kann die Datei nicht gelesen werden, wird nichts angelegt, und das Feld sagt warum:

| Meldung | Was tun |
|---|---|
| Das ist kein Umfrage-Export. | Die Umfrage selbst exportieren (siehe oben), nicht ihre Antworten oder einen Bericht. |
| Die Datei ist beschädigt. | Erneut exportieren; die Datei hört vor ihrem Ende auf. |
| Die Datei ist größer als 10 MB. | Prüfen, ob es die Umfrage ist und nicht ihre Antworten. |
| Dieser LimeSurvey-Export ist zu alt. | In LimeSurvey 3 oder neuer öffnen und erneut exportieren. |
| Keine Fragen in dieser Datei. | Die Umfrage darin ist leer. |

## Prüfen, was sich geändert hat

Oben im Designer listet ein Hinweis die Dinge zu prüfen, zum Beispiel *Aus LimeSurvey importiert: 4 Dinge zu
prüfen*. Ein Code in der Liste springt zu seiner Frage. Der Hinweis bleibt für alle, bis jemand **Erledigt,
schließen** wählt.

![Der Hinweis im Designer](images/import-note.png)

Unverändert übernommen wird:

- Seiten (Gruppen in LimeSurvey, Blöcke und Seitenumbrüche in Qualtrics) mit ihren Titeln;
- Einfach- und Mehrfachauswahl, Auswahlliste, Ja/Nein, kurzer und langer Text, Zahl, Datum, Matrix, Rangfolge, NPS,
  Schieberegler, Textblöcke und Datei-Uploads;
- ob eine Antwort Pflicht ist, die zufällige Reihenfolge und eine Option „Sonstiges“ mit ihrem Textfeld;
- Texte in jeder Sprache der Datei; Formatierungen werden einfacher Text;
- Bedingungen, die eine frühere Frage mit einem Wert vergleichen, verbunden mit *und* oder mit *oder*. Sie werden zu
  **Zeigen, wenn**.

Vereinfacht wird, jeweils mit einer Zeile:

- Fragecodes, die Askwerk nicht erlaubt (zum Beispiel wird `2nd` zu `Q2ND`);
- ein Array mit zwei Skalen behält seine erste Skala; ein Array nach Spalten wird eine Matrix mit vertauschten Zeilen
  und Spalten;
- Kommentarfelder neben Auswahlen fallen weg;
- eine Frage mit mehreren Feldern (zum Beispiel mehrere Zahlen oder ein Formular) wird eine Frage je Feld;
- eine Bedingung, die Askwerk nicht lesen kann: die Frage wird immer gezeigt; setzen Sie **Zeigen, wenn** neu;
- Platzhalter in Texten (zum Beispiel `{TOKEN:FIRSTNAME}`) bleiben als einfacher Text stehen, Bilder in Texten fallen
  weg.

Weggelassen wird, jeweils mit einer Zeile: Gleichungen, Sprachwechsel, Arrays mit Zahlen oder Texten, Fragetypen, die
Askwerk nicht hat, und aus Qualtrics außerdem eingebettete Daten, Zufallsblöcke, Verzweigungen und Quoten.

## Wer importieren darf

Inhaber, Admins und Bearbeitende. Jeder Import steht im Audit-Log, mit dem Dateinamen und den drei Zahlen.

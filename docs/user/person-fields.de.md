<!-- SPDX-License-Identifier: Apache-2.0 -->
# Was Sie über die Personen wissen

*English: [person-fields.md](person-fields.md)*

Die Personen einer Umfrage bringen mit, was Sie schon über sie wissen: ihre Angaben wie Vorname und Ort, und die
Felder, die beim Hinzufügen oder Importieren aus Ihrem System kamen, etwa eine Mitgliedsnummer oder eine Region. Eine
Umfrage kann jedes davon nutzen, auf vier Arten. Askwerk bietet die Felder immer an: Sie wählen eines aus einer Liste,
mit Beispielen aus Ihren Personen. Den Namen eines Felds tippen Sie nie.

Felder wirken mit persönlichen Links. Der Link einer Person lädt nur ihre eigenen Werte, und nur für die Felder, die
diese Umfrage verwendet. Anonyme Links laden keine: Texte zeigen, was Sie für Personen ohne das Feld festgelegt haben,
und nichts verbindet eine Antwort mit einer Person.

## Beispiele, was möglich ist

- Personen mit Namen begrüßen: *Liebe:r {Vorname}, danke für Ihre Unterstützung im Jahr {Jahr}.*
- Nur die Mitglieder einer Zweigstelle fragen: eine Seite *nur wenn Mannr ist 611* zeigen.
- Überspringen, was Sie wissen: *Ihre Telefonnummer* beginnt mit der gespeicherten Nummer; die Person korrigiert sie,
  wenn sie sich geändert hat.
- Ergebnisse nach Gruppen lesen: **Mannr** als Spalte hinzufügen und auf *Mannr ist 611* filtern.

## Ein Feld in einem Text verwenden
<!-- go: survey.questions -->

1. Wählen Sie eine Frage, einen Seitentitel, den Willkommens- oder den Dankestext.
2. **Feld einfügen** neben dem Text listet die Felder: zuerst **Zur Person**, dann **Aus Ihrem System**, jedes mit
   einem Beispielwert und wie viele Personen es haben. Tippen Sie, um zu suchen.
3. Wählen Sie ein Feld. Es steht im Text als Feld-Markierung.
4. Klicken Sie die Markierung an, um **Wenn es leer ist** festzulegen: was Personen ohne das Feld und anonyme Links
   stattdessen lesen.

Unter der Frage zeigt **Vorschau als** den Text so, wie eine Ihrer Personen ihn liest; **‹** und **›** gehen zur
nächsten Person.

![Ein Feld im Text einer Frage](images/person-fields-texts.png)

## Eine Frage nur für bestimmte Personen zeigen
<!-- go: survey.questions -->

1. Wählen Sie eine Frage oder eine Seite und öffnen Sie **Weitere Einstellungen**.
2. Stellen Sie unter **Logik** die Einstellung **Diese Frage zeigen** auf **Nur wenn …**.
3. Die erste Liste bietet die Fragen davor und die Felder der Person an. Wählen Sie ein Feld, zum Beispiel **Mannr**.
4. Wählen Sie den Vergleich: **ist**, **ist nicht**, **ist eines von**, **ist leer** oder **ist nicht leer**; bei
   Zahlen auch **ist mindestens**, **ist höchstens** und **liegt zwischen**.
5. Die Werteliste zeigt die Werte Ihrer Personen und wie viele jeden haben. Wählen oder tippen Sie einen.

Die Felder der Person sind von Anfang an bekannt; eine Regel auf ein Feld wirkt also auch auf der ersten Seite.

![Eine Regel auf ein Feld der Person](images/person-fields-logic.png)

## Eine Antwort mit dem beginnen, was Sie wissen
<!-- go: survey.questions -->

1. Wählen Sie eine Frage und öffnen Sie **Weitere Einstellungen**.
2. **Startantwort** listet die Felder, die zur Frage passen: eine Auswahl beginnt mit der Option, deren Code oder
   Beschriftung zum Wert passt, eine Zahl mit einer Zahl, ein Datum mit einem Datum, ein Text mit jedem Feld.
3. Wählen Sie, was die Person sieht:
   - **Kann es ändern**: Die Antwort ist ausgefüllt und sagt *Aus Ihren Angaben. Ändern Sie es, wenn es nicht mehr
     stimmt.*
   - **Sieht es nicht**: Die Frage wird übersprungen und der Wert als Antwort behalten. Personen ohne den Wert werden
     weiterhin gefragt.

Die Frage zeigt in der Umfrage **Startantwort: Telefonnummer**; so sehen Sie auf einen Blick, woher eine Antwort kommt.

![Eine Startantwort aus einem Feld](images/person-fields-start.png)

## In Ergebnissen und Exporten
<!-- go: survey.results -->

Unter **Antworten**:

- **Spalten** listet die eigenen Spalten der Antwort, die Fragen und die Person mit Kästchen. **Person** mit dem
  Namen und die Felder, die die Umfrage verwendet, sind an.
- **Filter** bietet dieselben Felder mit den Werten Ihrer Personen an. *Mannr ist 611 ✕* zeigt den Filter; **✕**
  entfernt ihn.
- Eine Startantwort, die die Person geändert hat, ist hinterlegt und sagt, was sie war, zum Beispiel
  *✎ war 0650/2101713*.

**Exportieren** bietet **Felder der Person mitnehmen**. Jedes Feld wird eine Spalte mit `p_` und dem Feldnamen, zum
Beispiel `p_mannr`, und jede Startantwort, die die Person ändern konnte, bekommt eine Spalte, ob sie geändert wurde,
zum Beispiel `Q7_changed` mit 1 für geändert und 0 für behalten. Das gilt für CSV, Excel, SPSS, Stata und JSON. Ist ein Feldfilter gesetzt, nimmt der Export nur die Antworten, die er zeigt.

![Felder als Spalten und Filter](images/person-fields-results.png)

## Gut zu wissen

- Die Beispielwerte in den Listen sehen nur Personen, die Teilnehmende sehen dürfen.
- Ein Feld, das noch keine Ihrer Personen hat, wird nicht angeboten; fügen Sie die Personen zuerst hinzu oder
  importieren Sie sie.
- Beim Veröffentlichen wird geprüft, dass jede Startantwort ein Feld nennt und zu ihrer Frage passt.

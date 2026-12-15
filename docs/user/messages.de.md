<!-- SPDX-License-Identifier: Apache-2.0 -->
# Nachrichten

*English: [messages.md](messages.md)*

Askwerk verschickt drei E-Mails: die **Einladung**, die **Erinnerung** an alle, die noch nicht geantwortet haben, und
den **Dank** nach einer Antwort. Solange Sie einen Text nicht ändern, gilt der Text von Askwerk. Sie schreiben sie unter
**Bibliothek → Nachrichten**.

## Platzhalter
<!-- go: messages -->

Ein Platzhalter wird für jede Person ausgefüllt, wenn die E-Mail verschickt wird. Klicken Sie unter **Platzhalter
(klicken fügt ein)** auf einen, um ihn am Ende des Texts einzufügen.

- `{name}`: der Name der Person. `{link}`: ihr Link zur Umfrage.
- `{survey}`: der Titel der Umfrage. `{organisation}`: der Name Ihrer Organisation.
- `{deadline}`: das Datum, bis zu dem geantwortet werden soll. `{duration}`: etwa wie viele Minuten die Umfrage dauert.

Unter **Zur Person** stehen Platzhalter wie `{first_name}` oder `{external_id}`; sie bleiben leer, wenn eine Person
diese Angabe nicht hat. Einen unbekannten Platzhalter nennt Askwerk, und der Text wird erst gespeichert, wenn er behoben
ist.

## Test senden
<!-- go: messages -->

1. Wählen Sie links die Nachricht und ihre **Sprache**.
2. Wählen Sie unter **Vorschau mit** die Umfrage, die gezeigt werden soll.
3. Klicken Sie auf **Test an mich senden**.

Die E-Mail geht an Ihre eigene Adresse, mit Ihrem Namen anstelle des Namens der Person. Ist E-Mail noch nicht
eingerichtet, sagt Askwerk das; Inhaber richten sie in den Instanz-Einstellungen ein.

## Erste Frage in der E-Mail beantworten
<!-- go: messages -->

**Einladung** und **Erinnerung** haben den Schalter **Erste Frage in der E-Mail beantworten**. Ist er an, zeigt die
E-Mail die erste Frage der Umfrage, sodass man sie direkt in der E-Mail beantworten kann. Für Einladungen ist er an,
bis Sie ihn ändern.

Askwerk lässt die Frage weg, wenn sie nach einer Datei fragt oder wenn erst der Datenschutzhinweis der Umfrage
bestätigt werden muss.

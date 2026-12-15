<!-- SPDX-License-Identifier: Apache-2.0 -->
# Datenschutz

*English: [privacy.md](privacy.md)*

Der Datenschutz verlangt drei Dinge von einer Organisation, die Antworten sammelt: sie nur so lange aufzubewahren wie
nötig, die Daten einer Person auf Wunsch zu löschen und eine Umfrage anonym durchzuführen, wenn das versprochen wird.
Askwerk erledigt alles dort, wo man ohnehin nachsieht.

## Antworten aufbewahren
<!-- go: organisation -->

Eigentümer öffnen **Verwaltung → Organisation → Datenschutz** und wählen, wie lange Antworten aufbewahrt werden:
**solange es die Umfrage gibt** (Standard), **6 Monate**, **1 Jahr**, **2 Jahre** oder **3 Jahre**, gerechnet ab dem
Abschluss einer Antwort. Jede Nacht werden ältere Antworten mit ihren hochgeladenen Dateien gelöscht.

Eine kürzere Dauer sagt zuerst, was in der nächsten Nacht gelöscht wird, zum Beispiel *Heute Nacht 132 Antworten
löschen?*, und löscht nichts, bevor es bestätigt ist. Eine längere Dauer wird sofort gespeichert. Admins sehen die
Dauer; nur Eigentümer ändern sie.

Das Protokoll ist nicht betroffen: Es behält jeden Eintrag, auch einen pro Nacht, der sagt, wie viele Antworten
gelöscht wurden.

## Person löschen

Wenn jemand vergessen werden möchte, öffnen Eigentümer und Admins **Kontakte → Person löschen…** und geben die
E-Mail-Adresse oder externe ID der Person ein. Askwerk zeigt, was es über sie speichert: den Kontakt, jede Umfrage mit
ihren Antworten und Dateien und ihre Einladungen. Ein roter Knopf nennt, was gelöscht wird, zum Beispiel
**2 Antworten und den Kontakt löschen**.

- Antworten werden über den persönlichen Link, über die E-Mail-Adresse oder externe ID aus Ihrer App und über den
  Kontakt gefunden.
- **Auch aus den Kontakten und aus den Personen jeder Umfrage entfernen** (standardmäßig an) entfernt auch den Kontakt
  und die Einladungen; ohne das werden nur die Antworten gelöscht.
- Anonyme Antworten lassen sich nicht finden und bleiben.
- Sicherungen von vor heute enthalten die Daten, bis sie ersetzt werden.
- Das Protokoll hält fest, dass die Daten einer Person gelöscht wurden und wie viel, nie wer es war.

## Anonyme Antworten

In den **Einstellungen → Datenschutz** einer Umfrage sorgt **Anonyme Antworten** dafür, dass Askwerk keine Verbindung
zwischen einer Antwort und einer Person speichert:

- keine Verbindung zur eingeladenen Person, keine externe ID oder E-Mail-Adresse aus Ihrer App, keine IP-Adresse und
  kein Browser;
- Ergebnisse zeigen die Antwort als anonym, und Antworten lassen sich nicht über eine Brücke einer Person zuordnen;
- die Begrüßungsseite sagt, dass die Umfrage anonym ist.

Bei eingeladenen Personen vermerkt Askwerk nur, dass sie geantwortet haben, damit keine Erinnerungen mehr kommen und
ihr Link nicht zweimal antworten kann. Fragt die Umfrage nach einer E-Mail-Adresse oder Telefonnummer, nennen die
Einstellungen diese Frage: Personen können daran trotzdem erkennbar sein.

Der Schalter sperrt mit der ersten Antwort, damit eine Umfrage nicht erkennbar wird, nachdem Personen sie als anonym
beantwortet haben. Um es zu ändern, duplizieren Sie die Umfrage.

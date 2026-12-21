<!-- SPDX-License-Identifier: Apache-2.0 -->
# Antworten senden

Ein anderes System kann Antworten einer Umfrage an Askwerk senden: am Telefon, auf Papier oder an einem Terminal
erfasste Antworten oder eine Antwort, die das System selbst aufbewahrt hat. Sie werden geprüft, wie die Umfrage eine
antwortende Person prüft, wie jede Antwort gespeichert und erscheinen in Ergebnissen, Exporten und Webhooks.
Berechtigung: `responses:write`. Englisch: [responses-send.md](responses-send.md).

## Schritt für Schritt mit curl

1. Codebuch lesen: Es nennt jede Variable und ihre Codes (siehe [responses.md](responses.md#the-codebook)).

   ```sh
   curl -H "Authorization: Bearer $KEY" "https://surveys.example.org/api/v1/surveys/$SURVEY/codebook"
   ```

2. Die Antworten im langen Format senden, das ein Lesen liefert: ein `{variable, value}` je Variable.

   ```sh
   curl -X POST -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
        -H "Idempotency-Key: telefon-2026-12-21-0042" \
        "https://surveys.example.org/api/v1/surveys/$SURVEY/responses" \
        -d '{
              "participant": { "externalId": "100482" },
              "language": "de",
              "complete": true,
              "answers": [
                { "variable": "SAT", "value": "4" },
                { "variable": "SOURCE_2", "value": "1" },
                { "variable": "SOURCE_OTHER", "value": "Ein Freund" },
                { "variable": "BEFORE", "value": "1" }
              ]
            }'
   ```

   `201 Created` liefert die Antwort wie `GET …/responses/{id}`, mit `Location`.

3. Jederzeit zurücklesen:

   ```sh
   curl -H "Authorization: Bearer $KEY" "https://surveys.example.org/api/v1/surveys/$SURVEY/responses/$RESPONSE"
   ```

## Die Anfrage

| Feld | |
| --- | --- |
| `participant` | Wer geantwortet hat: `{ "id": … }`, `{ "externalId": …, "customerId"?: … }` oder `{ "token": … }` (das Token des persönlichen Links). Die Person muss zuerst zur Umfrage eingeladen sein (`POST …/participants`, `send` `false` für keine E-Mail). Ohne die Angabe ist die Antwort anonym, wie über den offenen Link der Umfrage. |
| `language` | Eine Sprache der Umfrage; ohne Angabe ihre Standardsprache. |
| `complete` | `true` schließt die Antwort ab. `false` oder keine Angabe lässt sie unvollständig. |
| `answers` | Höchstens 2000 Einträge `{ "variable", "value" }`. Werte wie beim Lesen: der Code der Option bei einer Auswahl, `1` für jede gewählte Option einer Mehrfachauswahl (`FRAGE_CODE`), der Code der Zeile bei einer Matrix (`FRAGE_ZEILE`), der Platz bei einer Rangfolge, eine Zahl bei Bewertung, NPS, Schieberegler und Zahl (`.` als Dezimalpunkt), `jjjj-mm-tt` bei Datum, Text bei offenen Fragen, `-99` für *Weiß nicht*, wo die Frage es anbietet. Ein leerer Wert löscht eine Antwort. |

- **Eine Person antwortet einmal.** Eine Person mit abgeschlossener Antwort erhält `409 already-answered`. Die
  unvollständige Antwort einer Person wird ergänzt: Erneutes Senden für sie liefert `200` mit derselben Antwort; jede
  gesendete Variable ersetzt die frühere Antwort dieser Frage, der Rest bleibt.
- **Geprüft wie in der Umfrage.** Antworten auf Fragen, die die Person nicht sähe (nach der Logik der Umfrage und
  ihren Feldern), werden abgelehnt, Werte müssen zur Frage passen, ein verpflichtender Datenschutzhinweis muss
  bestätigt sein (`1`), und mit `complete` braucht jede Pflichtfrage auf dem Weg der Person eine Antwort.
  Datei-Fragen und die Felder der Person können nicht gesendet werden.
- **Idempotency-Key** (optional, höchstens 200 Zeichen): Derselbe Schlüssel vom selben API-Schlüssel oder Client
  liefert innerhalb von 24 Stunden das erste Ergebnis erneut, ohne zweite Antwort. Verwenden Sie einen je Antwort.
- **Ereignisse**: Eine neue Antwort löst `response.started` aus, eine ergänzte `response.updated` und `complete`
  `response.completed`, wie wenn Personen in der Umfrage antworten. Das Audit-Protokoll nennt den Schlüssel oder
  Client (*Hat eine Antwort über die API gesendet*).
- Abgeschlossene Antworten können über die API weder geändert noch gelöscht werden.

## Fehler

`422 answers-invalid` nennt alle Probleme auf einmal in `errors`, jedes mit `variable` und `code`; nichts wird
gespeichert. Die Codes: `variable-unknown` (keine solche Variable), `variable-twice` (mehrfach gesendet),
`variable-read-only` (Datei-Frage, Link, Feld der Person oder Änderungsmarke), `value-invalid` (kein passender Code,
keine Zahl, kein Datum), `not-shown` (die Person sähe die Frage nicht), `required` (Pflichtfrage ohne Antwort, nur mit
`complete`), `privacy-required` (Datenschutzhinweis nicht bestätigt) und die Prüfungen der Umfrage selbst, z. B.
`number-out-of-range`, `option-unknown`, `text-too-long`.

Weitere Ablehnungen: `404 survey-not-found`, `404 participant-not-found`, `409 participant-ambiguous` (mehrere Personen
haben diese External ID: `customerId` oder `id` mitsenden), `409 not-published`, `409 closed`, `409 already-answered`.

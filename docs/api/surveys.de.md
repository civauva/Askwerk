<!-- SPDX-License-Identifier: Apache-2.0 -->
# Umfragen

Eine Integration kann eine Umfrage anlegen, ihren Entwurf ändern, sie veröffentlichen und beenden, alles mit
Askwerk JSON, dem Format, in dem auch der Designer speichert. Lesen braucht die Berechtigung `surveys:read`.
Anlegen, Ersetzen, Veröffentlichen und Beenden brauchen `surveys:write`. Schlüssel mit „Vollzugriff“ haben beide.
[English](surveys.md)

Jede Änderung steht im Audit-Log, mit dem API-Schlüssel oder OAuth-Client als Urheber. Als Ersteller der Umfrage
gilt die Person, die den Schlüssel oder Client angelegt hat. Veröffentlichen und Beenden laufen mit denselben
Prüfungen und lösen dieselben Webhooks aus (`survey.published`, `survey.closed`) wie im Designer.

## Askwerk JSON

Eine Umfrage-Definition hat `schemaVersion` (1), `languages`, `defaultLanguage` und `pages`, jede Seite mit ihren
`questions`. Jeder Text ist ein Objekt mit einem Eintrag pro Sprache. Das JSON-Schema gibt es ohne Schlüssel unter
`/api/v1/schemas/survey.json`; seine Id ist `https://askwerk.org/schemas/survey.json`, und das Schema-Paket
(`packages/schema/askwerk.schema.json`) enthält dieselbe Datei. Ein Beispiel steht in der
[englischen Fassung](surveys.md#askwerk-json).

Askwerk liest streng. Eine unbekannte Eigenschaft, eine fehlende Pflichtangabe oder ein falscher Wert wird mit
`invalid-definition` abgelehnt, und `errors` nennt jede Stelle, z. B.
`"definition.pages[0].questions[0].text": ["required"]`.

Die Codes sind `required`, `unknown`, `invalid`, `languages-required`, `default-language-not-offered`,
`pages-required`, `schema-version-unknown` und `asset-not-found` (ein Bild, das nicht zu den hochgeladenen Bildern
der Organisation gehört). Der Titel kann `title-required` oder `title-too-long` haben. Ob sich die Umfrage
veröffentlichen lässt (Texte in jeder Sprache, eindeutige Variablennamen usw.), wird beim Veröffentlichen geprüft.

## Umfrage anlegen

`POST /api/v1/surveys` mit `{ "title": "…", "definition": { …Askwerk JSON… } }`.

- **201:** die Antwort ist die Umfrage, wie `GET /api/v1/surveys/{id}` sie liefert, mit dem Status `draft`,
  `Location` und `ETag`. Das Feld `etag` im Inhalt hat denselben Wert.
- **Idempotency-Key (optional):** derselbe Schlüssel vom selben API-Schlüssel innerhalb von 24 Stunden liefert
  dieselbe Umfrage noch einmal und legt nichts an. Er darf höchstens 200 Zeichen lang sein.
- Veröffentlicht wird nichts.

## Definition lesen

`GET /api/v1/surveys/{id}/definition?version=…`

- **version:** `draft` (Standard), `published` (die neueste veröffentlichte Version) oder eine Versionsnummer.
- **Antwort:** Askwerk JSON mit `$schema`. Sie lässt sich unverändert zum Anlegen einer Umfrage oder zum Ersetzen
  eines Entwurfs senden.
- **404:** `version-not-found`, wenn es die Version nicht gibt.

## Entwurf ersetzen (If-Match)

`PUT /api/v1/surveys/{id}/definition` mit Askwerk JSON. Senden Sie das `ETag` des Entwurfs (aus dem Header `ETag`
oder dem Feld `etag` der Umfrage) als `If-Match`. So wird keine fremde Änderung überschrieben.

- **200:** der Entwurf ist ersetzt; das neue `ETag` steht im Header.
- **412 `stale`:** der Entwurf hat sich seit dem Lesen geändert. Lesen Sie ihn neu, übernehmen Sie Ihre Änderung
  und senden Sie das neue ETag.
- **428 `if-match-required`:** `If-Match` fehlte.
- **409 `survey-archived`:** eine archivierte Umfrage wird nicht geändert.

Veröffentlichte Versionen ändern sich nie. Um eine laufende Umfrage zu ändern, ersetzen Sie den Entwurf und
veröffentlichen ihn als nächste Version.

## Veröffentlichen

`POST /api/v1/surveys/{id}/publish` antwortet `{ "version": 1, "links": ["https://…/s/k3J9x2Qa"] }`.

- **If-Match (optional):** nur der Entwurf, der mit diesem ETag gelesen wurde, wird veröffentlicht.
- **409 `publish-checks-failed`:** `issues` nennt, was das Veröffentlichen verhindert, jeweils mit `code`,
  `severity`, `path` und `language`.
- **Weitere Ablehnungen:** 409 `template-not-publishable` oder `survey-archived`, und 412 `stale`.

## Beenden

`POST /api/v1/surveys/{id}/close`

- **204:** die Umfrage nimmt keine Antworten mehr an. Die Ergebnisse bleiben.
- **409 `not-published`:** die Umfrage ist ein Entwurf oder schon beendet.
- **If-Match (optional):** wie beim Veröffentlichen.

## ETag

Das ETag einer Umfrage ist die Versionsnummer ihres Entwurfs und dessen letzte Speicherung, z. B.
`"2-1765383600000"`. Das Veröffentlichen beginnt den nächsten Entwurf, daher ändert sich das ETag.
`GET /api/v1/surveys/{id}`, das Anlegen, das Lesen des Entwurfs und das Ersetzen liefern es mit.

## SDKs und MCP

- **SDKs:** `surveys.create`, `surveys.definition`, `surveys.replaceDefinition`, `surveys.publish` und
  `surveys.close`. Die letzten drei nehmen `ifMatch`.
- **MCP-Server:** hat `create_survey` und `publish_survey` (siehe [mcp.md](mcp.md)).

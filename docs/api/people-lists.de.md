<!-- SPDX-License-Identifier: Apache-2.0 -->
# Personenlisten

Ein Lead-System, das eine CSV mit Personen macht, kann sie direkt an Askwerk schicken, statt sie auf einen SFTP-Server
zu legen. Die Liste geht an eine Dateilieferung **Personen abholen** (Verbindungen → Dateilieferungen): Askwerk liest
sie mit den dort festgelegten Spalten und lädt die Personen in deren Umfrage ein, nur mit Link oder auch per E-Mail,
wie die Lieferung es sagt. Beide Aufrufe brauchen die Berechtigung `participants:write`. [English](people-lists.md)

## Die Lieferung finden

`GET /api/v1/file-deliveries` liefert die Lieferungen der Art *Personen abholen* mit `id`, `name`, `surveyId` und
`sendInvitations`. Eine Lieferung mit *Nur hochladen* hat keinen Server und läuft nie von selbst.

## Eine Liste schicken

`POST /api/v1/file-deliveries/{id}/lists` als `multipart/form-data` mit dem Feld `file`. Die Antwort ist zum Beispiel
`{ "status": "ok", "people": 2, "message": "2 people from 1 list." }`.

- **Die Datei** ist CSV (UTF-8 oder Windows-1252, `;` oder `,`) oder Excel, höchstens 10 MB, mit Überschriftenzeile.
  Das Teilnehmerformat von LimeSurvey geht so, wie es ist.
- **Personen** werden über die Externe ID innerhalb der Kundennummer erkannt, sonst über die E-Mail; bekannte Personen
  bekommen die neuen Angaben und behalten ihren Link. Eine Token-Spalte gibt neuen Personen das Token des Lead-Systems.
- **`status`** ist `warning`, wenn Zeilen ausgelassen wurden; `message` sagt, wie viele und warum. Das Hochladen steht
  auch in der Aktivität der Lieferung und im Audit-Log, mit dem Schlüssel als Urheber.
- **Fehler**: 400 `file-required`, `file-too-large`, `file-type` (nicht .csv, .txt oder .xlsx) oder `not-a-list`
  (keine Spalte für E-Mail oder Externe ID); 404 `delivery-not-found`; 409 `not-people-in`, `paused` oder `not-published`.

Beispiele mit curl und .NET stehen in der [englischen Fassung](people-lists.md#send-a-list). Die SDKs haben diese
beiden Aufrufe noch nicht; jeder HTTP-Client schickt sie wie dort gezeigt.

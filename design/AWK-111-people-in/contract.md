<!-- SPDX-License-Identifier: Apache-2.0 -->
# AWK-111 contract sketch: people in through a bridge, links as CSV

Additive. Nothing changes for existing bridges, mappings or file deliveries.

## 1. A mapping gets a job

`BridgeWorkMapping` (GET /api/v1/bridge/work) gains `job`: `answers` (every existing mapping) or `people`.
A `people` mapping has one survey and these `settings`:

```json
{
  "table": "dbo.contacts",
  "where": [ { "column": "client_no", "values": ["3"] }, { "column": "list_no", "values": ["4", "5"] } ],
  "externalId": "person_no",
  "firstName": "first_name", "lastName": "last_name", "email": null, "language": null, "token": null,
  "fields": [ { "column": "client_no", "name": "client_no" }, { "column": "contact_no", "name": "contact_no" } ],
  "send": false,
  "schedule": "manual"
}
```

- `where`: column equals one of the values; conditions are joined with AND. Columns and table must be ones the bridge
  reported (PUT /api/v1/bridge/report), else saving is refused. The bridge builds a parameterised SELECT; values are
  never put into the statement's text.
- `schedule`: `manual` (Run now only), `hourly`, `daily` with `at` ("06:00", the organisation's time zone).
- `runRequestedAt` (new, next to `testRequestedAt`): Run now was pressed.

## 2. What the bridge does

1. Reads the matching rows, at most 50,000 per run (more: the run fails and says so).
2. Sends them to the existing `POST /api/v1/surveys/{surveyId}/participants` in pages of 1,000, with `send` from the
   settings. A person is found again by External ID and keeps their link. No new endpoint; the bridge key gets the
   scope `participants:write` for the surveys of its `people` mappings only.
3. A row without an External ID is refused with its row number; it is never sent.

## 3. What it reports

`POST /api/v1/bridge/results` as today (`status`, `message`, `written` = invited + updated, `failed` = refused), plus
for `people` runs:

- `people`: `{ "matched": 412, "invited": 410, "updated": 2, "refused": [ { "row": 17, "reason": "no External ID" } ] }`
  (refused: the first 100).
- On a test: `matched`, the counts it would have, and `sample`: the first 5 rows as they would be sent
  (External ID, names, fields). Nothing is invited. (Open question 1 in W62.)

## 4. Personal links as CSV

`FileDeliveryRequest` / `FileDeliveryItem` (App API) gain, for `kind: links`:

- `linksFile`: `zip` (default, as today) or `csv`.
- `columns`: ordered list of `{ "source": "externalId" | "firstName" | "lastName" | "email" | "language" | "link" | "token" | "field:<name>", "heading": "person_no" }`;
  default externalId, name, email, link (as the ZIP's links.csv).
- `separator`: `;` (default), `,` or `\t`; `headingRow`: true (default).

The file is UTF-8 with BOM, named `<survey>-links-<yyyyMMdd-HHmmss>.csv` (the same stamp as the ZIP), and has only the people added since the
last delivery, as today.

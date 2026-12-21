<!-- SPDX-License-Identifier: Apache-2.0 -->
# Responses and the codebook

Endpoints for keeping a copy of the responses up to date, for example in a reporting database, need the scope
`responses:read`. Another system can also send responses, in the same format: see [Sending responses](responses-send.md)
(scope `responses:write`).

## One response

```sh
curl -H "Authorization: Bearer $KEY" "https://surveys.example.org/api/v1/surveys/$SURVEY/responses/$RESPONSE?language=de"
```

Answers one response exactly as an item of the list below; `404 response-not-found` when the survey has no such
response. A webhook's `response.started`, `response.updated` or `response.completed` names the `responseId` to read.

## Responses changed since a sequence

```sh
curl -H "Authorization: Bearer $KEY" "https://surveys.example.org/api/v1/surveys/$SURVEY/responses?since=0&limit=200&language=de"
```

```json
{
  "items": [{
    "id": "…", "status": "complete", "version": 3, "language": "de",
    "participant": { "email": "ana@example.org", "externalId": "100482", "fields": { "client": "3", "contact": "880112" }, "customerId": null },
    "startedAt": "…", "completedAt": "…", "changeSequence": 81234,
    "answers": [
      { "variable": "SAT", "value": "4", "label": "Zufrieden" },
      { "variable": "SOURCE_2", "value": "1", "label": "Werbung" }
    ]
  }],
  "nextSince": 81234
}
```

- Every new answer, change and completion gives a response a higher `changeSequence`. Store `nextSince` and pass it
  as `since` next time: you get each new or changed response once, and never miss one. When nothing changed,
  `items` is empty and `nextSince` stays the same.
- Responses come oldest change first, at most `limit` (200 when not given, at most 500). Ask again with the new
  `since` until `items` is empty.
- A changed response comes again in full; replace what you stored for its `id`.
- `answers` is in long format, one entry per variable of the codebook that has an answer: matrix rows are
  `QUESTION_ROW`, multiple choice gives `QUESTION_CODE` with value `1` for each chosen option (unchosen options are
  left out), and open questions give their text. `label` is the value's label in `language` (the survey's default
  language when not given).
- `participant.email` is set for personal invitations (`null` for someone invited by letter). `externalId` is the
  External ID the person was invited with, or the user a host system signed in; `null` otherwise.
- `participant.customerId` is the invited person's External Customer ID, `null` when they have none. A system that
  numbers people per customer finds a person by `externalId` within `customerId` (AWK-127).
- `participant.fields` holds the fields the person was invited with: the `fields` of the API, the extra columns of an
  import or of *Fetch people*. A system that knows a person by more than one key sends one as External ID and the
  others as fields, and finds the person again by all of them. It is `{}` for anonymous responses and people without
  fields.

## The codebook

```sh
curl -H "Authorization: Bearer $KEY" "https://surveys.example.org/api/v1/surveys/$SURVEY/codebook?language=de"
```

```json
{
  "version": 3, "language": "de",
  "variables": [
    { "variable": "SAT", "label": "Wie zufrieden sind Sie?", "numeric": true,
      "values": [{ "code": "1", "label": "Gar nicht" }, { "code": "5", "label": "Sehr" }],
      "question": "SAT", "type": "rating", "part": "answer", "partCode": null, "page": 1,
      "questionText": "Wie zufrieden sind Sie?" },
    { "variable": "SOURCE_2", "label": "Woher kennen Sie uns? – Werbung", "numeric": true,
      "values": [{ "code": "1", "label": "Werbung" }, { "code": "0", "label": "Nicht gewählt" }],
      "question": "SOURCE", "type": "multiple", "part": "option", "partCode": "2", "page": 1,
      "questionText": "Woher kennen Sie uns?" }
  ]
}
```

- `question` groups the variables of one question: a multiple choice has one variable per option (`part` `option`),
  a matrix one per row (`row`), and "Other, please specify" its own (`other`); `partCode` is the option's or row's
  code. `type` is the question's type as in the survey definition, `page` its page (1-based).
- `type` `privacy` is the survey's privacy notice, always its first question. Its mode decides what is stored:
  "Information only" stores nothing; "Must agree" stores a response only once the respondent agreed, so every
  response of such a survey has the agreement; "May agree to contact" stores the agreement when given, and without
  it the contact questions (every email and phone question, and those the author ticked) have no answers — taking
  the agreement back deletes them. A respondent may also withdraw their own unfinished response: it is deleted with
  its answers and is not listed again. A sync client that already copied that partial response is not told about
  the withdrawal: reconcile by response id, and drop copied partial responses that no longer appear in a full listing.
- The survey page withdraws with `DELETE /api/app/run/{surveyId}/response`, for the caller's own unfinished response
  (the browser's resume cookie, or a personal link's `?t=` token) to any survey, with or without a privacy notice:
  `204` when deleted, `404` when there is none, `409 already-completed` once it was sent.

- `type` `file` is a file upload (AWK-102): its variable holds the names of the attached files joined by `; `, and a
  second variable `<VARIABLE>_links` (`part` `links`) the links to them. Download one with
  `GET /api/v1/surveys/{surveyId}/files/{fileId}` and the scope `responses:read`; it comes as an attachment with the
  media type found from its content, and the download is in the audit log. Exports a person asks for in the designer
  link to the same file behind the designer's sign-in instead.

The codebook of the latest published version, with the same variables as the responses and every export. A survey
never published answers `409 not-published`.

An example that copies both into SQL Server is in [`docs/integrations/sql-server-sync`](../integrations/sql-server-sync/).

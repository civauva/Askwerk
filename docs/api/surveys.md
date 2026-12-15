<!-- SPDX-License-Identifier: Apache-2.0 -->
# Surveys

An integration can make a survey, change its draft, publish it and close it, all with Askwerk JSON, the format the
designer itself stores. Reading needs the scope `surveys:read`. Creating, replacing, publishing and closing need
`surveys:write`. "Full access" keys have both. [Deutsch](surveys.de.md)

Every change is in the audit log, with the API key or OAuth client as the one who made it. The survey's creator is
the person who made the key or client. Publishing and closing run the same checks and raise the same webhooks
(`survey.published`, `survey.closed`) as in the designer.

## Askwerk JSON

A survey definition has `schemaVersion` (1), `languages`, `defaultLanguage` and `pages`, each page with its
`questions`. Every text is an object with one entry per language. The JSON schema is served without a key at
`/api/v1/schemas/survey.json`; its id is `https://askwerk.org/schemas/survey.json`, and the schema package
(`packages/schema/askwerk.schema.json`) ships the same file.

```json
{
  "$schema": "https://askwerk.org/schemas/survey.json",
  "schemaVersion": 1,
  "languages": ["de", "en"],
  "defaultLanguage": "de",
  "pages": [
    { "id": "p1", "questions": [
      { "id": "q1", "variable": "SAT", "type": "rating", "required": true,
        "text": { "de": "Wie zufrieden sind Sie?", "en": "How satisfied are you?" },
        "scale": { "min": 1, "max": 5 } } ] }
  ]
}
```

Askwerk reads it strictly. An unknown property, a missing required one or a wrong value is refused with
`invalid-definition`, and `errors` names each place:

```json
{ "type": "https://askwerk.org/problems/invalid-definition", "status": 400,
  "errors": { "definition.pages[0].questions[0].text": ["required"] } }
```

The codes are `required`, `unknown`, `invalid`, `languages-required`, `default-language-not-offered`,
`pages-required`, `schema-version-unknown` and `asset-not-found` (an image that is not one of the organisation's
uploads). The title can have `title-required` or `title-too-long`. Whether the survey can be published (texts in
every language, unique variable names and so on) is checked when it is published.

## Create a survey

```sh
curl -X POST https://surveys.example.org/api/v1/surveys \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" -H "Idempotency-Key: crm-campaign-42" \
  -d '{ "title": "Customer feedback 2027", "definition": { …Askwerk JSON… } }'
```

- **201:** the answer is the survey as `GET /api/v1/surveys/{id}` returns it, with status `draft`, `Location` and
  `ETag`. The body's `etag` holds the same value.
- **Idempotency-Key (optional):** the same key from the same API key within 24 hours gives the same survey again
  and creates nothing. It can be at most 200 characters.
- Nothing is published.

## Read the definition

```sh
curl https://surveys.example.org/api/v1/surveys/$ID/definition?version=published -H "Authorization: Bearer $KEY"
```

- **version:** `draft` (the default), `published` (the newest published version) or a version number.
- **Answer:** Askwerk JSON with `$schema`. It can be sent unchanged to create a survey or to replace a draft.
- **404:** `version-not-found` when there is no such version.

## Replace the draft (If-Match)

Send the draft's `ETag` (from the `ETag` header or the survey's `etag`) as `If-Match`. That way no one else's change
is overwritten.

```sh
curl -X PUT https://surveys.example.org/api/v1/surveys/$ID/definition \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" -H 'If-Match: "1-1765383600000"' \
  -d '{ …Askwerk JSON… }'
```

- **200:** the draft is replaced; the new `ETag` is in the header.
- **412 `stale`:** the draft changed since you read it. Read it again, apply your change and send the new ETag.
- **428 `if-match-required`:** there was no `If-Match`.
- **409 `survey-archived`:** an archived survey is not changed.

Published versions never change. To change a running survey, replace the draft, then publish it as the next
version.

## Publish

```sh
curl -X POST https://surveys.example.org/api/v1/surveys/$ID/publish -H "Authorization: Bearer $KEY"
```

```json
{ "version": 1, "links": ["https://surveys.example.org/s/k3J9x2Qa"] }
```

- **If-Match (optional):** only the draft that was read with that ETag is published.
- **409 `publish-checks-failed`:** `issues` lists what blocks publishing, each with `code`, `severity`, `path` and
  `language`.
- **Other refusals:** 409 `template-not-publishable` or `survey-archived`, and 412 `stale`.

## Close

```sh
curl -X POST https://surveys.example.org/api/v1/surveys/$ID/close -H "Authorization: Bearer $KEY"
```

- **204:** the survey takes no more responses. The results stay.
- **409 `not-published`:** the survey is a draft or already closed.
- **If-Match (optional):** as for publishing.

## ETag

A survey's ETag is its draft's version number and last save, e.g. `"2-1765383600000"`. Publishing starts the next
draft, so the ETag changes. `GET /api/v1/surveys/{id}`, creating, reading the draft and replacing it all answer
with it.

## SDKs and MCP

- **SDKs:** `surveys.create`, `surveys.definition`, `surveys.replaceDefinition`, `surveys.publish` and
  `surveys.close`. The last three take `ifMatch`.
- **MCP server:** has `create_survey` and `publish_survey` (see [mcp.md](mcp.md)).

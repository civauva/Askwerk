# AWK-125 · Contract sketch · Public API, surveys (B1)

Decision: these operations become public in `/api/v1`. All of them use the same application handlers as the App API, so the checks, the audit entries and the webhooks exist only once. The audit actor is the API key or OAuth client.

## Endpoints

| # | Method and path | Scope | What it does |
|---|---|---|---|
| 1 | `POST /api/v1/surveys` | surveys:write | Creates a draft from Askwerk JSON |
| 2 | `GET /api/v1/surveys/{id}/definition?version=draft\|published\|N` | surveys:read | Exports the definition as Askwerk JSON, with an ETag |
| 3 | `PUT /api/v1/surveys/{id}/definition` | surveys:write | Replaces the draft (If-Match) |
| 4 | `POST /api/v1/surveys/{id}/publish` | surveys:write | Publishes the draft (If-Match) |
| 5 | `POST /api/v1/surveys/{id}/close` | surveys:write | Stops taking responses (If-Match) |
| 6 | `GET /api/v1/schemas/survey.json` | none (public) | The JSON schema for Askwerk JSON |

### 1 · Create
```http
POST /api/v1/surveys
Authorization: Bearer awk_…
Idempotency-Key: 7f1c…            (optional; the same key within 24 h gives the same survey)
Content-Type: application/json

{ "title": "Customer feedback 2027",
  "definition": { "$schema": "https://askwerk.org/schemas/survey.json", "schemaVersion": 1,
                  "languages": ["de","en"], "defaultLanguage": "de",
                  "pages": [ { "id": "p1", "questions": [ { "id": "q1", "type": "rating", "variable": "nps", … } ] } ] } }
```
- **201:** `Location: /api/v1/surveys/{id}`, `ETag: "…"`, and the body is the survey as `GET /surveys/{id}` returns it, with status draft.
- **400:** a problem `invalid-definition`, with `errors` keyed by JSON path, e.g. `definition.pages[0].questions[2].variable`. It is also returned for an image that does not belong to this organisation.
- **401/403:** a missing key, or a key without the scope surveys:write.
- **Created by:** the person who made the key or client. That keeps `created_by` filled, so no data-model change is needed.
- **Audit:** the action is `survey.created`, with the source `api`.

### 2 · Export the definition
```http
GET /api/v1/surveys/{id}/definition?version=published
→ 200  ETag: "3-1765383600000"   Content-Type: application/json
{ "$schema": "https://askwerk.org/schemas/survey.json", "schemaVersion": 1, "languages": [...], "pages": [...] }
```
- **version:** `draft` (the default), `published` (the newest published version), or a version number.
- **404:** the survey or the version does not exist, also for another organisation's survey.
- **Round trip:** what this endpoint returns can be sent unchanged to endpoints 1 and 3.

### 3 · Replace the draft
```http
PUT /api/v1/surveys/{id}/definition
If-Match: "3-1765383600000"
{ …Askwerk JSON… }
```
- **200:** returns the new `ETag`.
- **400:** a problem `invalid-definition`, as for endpoint 1.
- **412:** a problem `stale`; someone changed the draft since it was read.
- **428:** a problem `if-match-required`; the If-Match header is required on this write.
- **409:** a problem `archived`.

### 4 · Publish
```http
POST /api/v1/surveys/{id}/publish
If-Match: "3-…"                    (optional; it makes sure the version that was read is the one that gets published)
→ 200 { "version": 3, "links": { "survey": "https://…/s/abc" } }
```
- **409:** a problem `publish-checks-failed`, with `issues: [{ code, severity, path, language }]`. These are the same checks as in the designer. It also answers `template-not-publishable` and `archived`.
- **412:** a problem `stale`.
- **Webhook:** `survey.published`, as today.

### 5 · Close
```http
POST /api/v1/surveys/{id}/close
If-Match: "…"                      (optional)
→ 204
```
- **409:** a problem `not-published`.
- **412:** a problem `stale`.
- **Webhook:** `survey.closed`, as today.

### 6 · JSON schema
- **Where it comes from:** the schema is generated from the C# survey definition with .NET's own `JsonSchemaExporter`. That adds no new dependency.
- **Where it lives:** the file is committed at `src/frontend/packages/schema/askwerk.schema.json`, under Apache-2.0. The API serves it at `/api/v1/schemas/survey.json` without a key, and its `$id` is `https://askwerk.org/schemas/survey.json`.
- **Tests:** a snapshot test pins the schema. A second test checks that every definition the export returns is valid against the schema.

## ETag
- **Value:** `"<draft version number>-<draft saved at, unix ms>"`. A weak ETag is never used.
- **Which endpoints send it:** endpoints 1, 2 and 3, and the `GET /surveys/{id}` that already exists.

## MCP tools (seven in all)
| Tool | Scope | Input |
|---|---|---|
| `create_survey` | surveys:write | title, definition (Askwerk JSON) |
| `publish_survey` | surveys:write | surveyId |
| `list_responses` | responses:read | surveyId, status?, limit?, cursor? |

The four existing tools stay unchanged.

## Shipped with the endpoints
- The OpenAPI snapshot.
- The SDKs (TS, C#, Python), regenerated.
- Tests for authorisation and tenant isolation.
- `docs/api/surveys.md`, in EN and DE.
- The changelog.
- `agents/public-api.md`, under "Public so far".

## Not in B1
- Editing single pages or questions.
- Reopening a survey, and closing dates.
- Templates, themes and archiving.

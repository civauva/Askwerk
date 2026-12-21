# AWK-138 · B2 Public API: responses and people — outline

Already there: bulk participant import with personal links (`POST /api/v1/surveys/{id}/participants`, up to 1000
people, own tokens, `send: false` for links only). B2 adds the rest.

## 1 · Read one response

`GET /api/v1/surveys/{surveyId}/responses/{responseId}?language=de` · scope `responses:read`

Returns the same `PublicResponse` the list returns (long format: variable, value, label; who answered). 404
`response-not-found`.

## 2 · Submit a response

`POST /api/v1/surveys/{surveyId}/responses` · new scope `responses:write`

```json
{
  "participant": { "externalId": "4711" },
  "language": "de",
  "complete": true,
  "answers": [
    { "variable": "SAT", "value": "4" },
    { "variable": "SOURCE_2", "value": "1" },
    { "variable": "IMPROVE", "value": "Parking was hard to find." }
  ]
}
```

- Answers in the **same long format the read returns**: variable and value (codes from the codebook), so a response
  read from one survey can be sent back as it is.
- Who: `participant` by `externalId`, `token` or `id`; left out, the response is anonymous (only when the survey takes
  answers by open link).
- Checked against the published version like the survey checks a respondent: unknown variable, value not in the
  codebook, a required answer missing when `complete` is true. 422 `answers-invalid` lists every problem with its
  variable.
- 409 `already-answered` when the person has answered and the survey allows one response; 409 `not-published` /
  `closed`.
- `complete: false` keeps it partial; it can be sent again for the same person to fill it in (the answers given replace
  those variables).
- An `Idempotency-Key` header makes a retry safe: the same key within 24 hours returns the first result.
- Returns 201 with the response as read. The audit log says it came by the API key; webhooks fire as for the survey.

## 3 · Webhook events

| Event | When | Data |
|---|---|---|
| `response.started` | a response starts (survey or API) | surveyId, responseId, participantId (null if anonymous), version |
| `response.updated` | a page of answers is saved, or the API changes a partial response | surveyId, responseId, changeSequence |
| `participant.created` | a person is added to a survey (app, import, API, bridge) | surveyId, participantId, externalId |

No links and no answers in the events: the receiver reads them with its key (the link is a secret).

Connections → webhooks offer the three new events; existing webhooks keep what they chose.

## 4 · Around it

- SDKs (TypeScript, C#, Python) regenerated; MCP tools `get_response` and `submit_response`.
- Docs EN/DE: endpoint reference, a "send responses from your system" walkthrough with curl.
- Tests: API tests first for each rule above; an e2e check via the Developers hub "Try it".

Not in B2: deleting responses by API (privacy already erases a person), editing a completed response.

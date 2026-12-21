<!-- SPDX-License-Identifier: Apache-2.0 -->
# Sending responses

Another system can send a survey's responses to Askwerk: answers taken on the phone, on paper or in a kiosk, or a
response the system kept itself. They are checked as the survey checks a person answering it, stored like any
response and show in Results, exports and webhooks. Scope: `responses:write`. German: [responses-send.de.md](responses-send.de.md).

## A walkthrough with curl

1. Read the codebook: it names each variable and its codes (see [responses.md](responses.md#the-codebook)).

   ```sh
   curl -H "Authorization: Bearer $KEY" "https://surveys.example.org/api/v1/surveys/$SURVEY/codebook"
   ```

2. Send the answers in the long format a read returns: one `{variable, value}` per variable.

   ```sh
   curl -X POST -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
        -H "Idempotency-Key: phone-2026-12-21-0042" \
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

   `201 Created` answers the response as `GET …/responses/{id}` does, with `Location`.

3. Read it back at any time:

   ```sh
   curl -H "Authorization: Bearer $KEY" "https://surveys.example.org/api/v1/surveys/$SURVEY/responses/$RESPONSE"
   ```

## The request

| Field | |
| --- | --- |
| `participant` | Who answered: `{ "id": … }`, `{ "externalId": …, "customerId"?: … }` or `{ "token": … }` (the token of their personal link). The person must be invited to the survey first (`POST …/participants`, send `false` for no email). Left out, the response is anonymous, as by the survey's open link. |
| `language` | One of the survey's languages; its default language when left out. |
| `complete` | `true` finishes the response. `false` or left out keeps it partial. |
| `answers` | At most 2000 items `{ "variable", "value" }`. Values as a read returns them: the option's code for a choice, `1` for each chosen option of a multiple choice (`QUESTION_CODE`), the row's code for a matrix (`QUESTION_ROW`), the place for a ranking, a number for ratings, NPS, sliders and numbers (`.` as the decimal point), `yyyy-mm-dd` for dates, text for open questions, `-99` for *Don't know* where the question offers it. An empty value clears an answer. |

- **A person answers once.** A person with a complete response gets `409 already-answered`. A person's partial
  response is filled in: sending again for them answers `200` with the same response; each variable sent replaces
  that question's earlier answer, the rest stay.
- **Checked as in the survey.** Answers to questions the person would not see (by the survey's logic and their
  fields) are refused, values must fit the question, a required privacy notice must be agreed (`1`), and with
  `complete` every required question on the person's way needs an answer. File questions and the person's fields
  cannot be sent.
- **Idempotency-Key** (optional, at most 200 characters): the same key from the same key or client within 24 hours
  answers the first result again, without a second response. Use one per response you send.
- **Events**: a new response raises `response.started`, a filled-in one `response.updated`, and `complete`
  `response.completed`, as when people answer in the survey. The audit log names the key or client
  (*Sent a response by the API*).
- Completed responses cannot be changed or deleted by the API.

## Errors

`422 answers-invalid` lists every problem at once in `errors`, each with its `variable` and `code`; nothing is stored:

```json
{
  "type": "https://askwerk.org/problems/answers-invalid",
  "status": 422,
  "errors": [
    { "variable": "SAT", "code": "number-out-of-range" },
    { "variable": "NOPE", "code": "variable-unknown" },
    { "variable": "BEFORE", "code": "required" }
  ]
}
```

| Code | Meaning |
| --- | --- |
| `variable-unknown` | No such variable in the codebook. |
| `variable-twice` | The variable was sent more than once. |
| `variable-read-only` | A file question, a link, a person's field or a changed mark: these are not sent. |
| `value-invalid` | Not a code, number or date the variable takes. |
| `not-shown` | The person would not see this question. |
| `required` | A required question has no answer (only with `complete`). |
| `privacy-required` | The privacy notice was not agreed. |
| others | The survey's own checks, e.g. `number-out-of-range`, `number-not-whole`, `option-unknown`, `text-too-long`, `date-too-early`, `answer-invalid`. |

Other refusals: `404 survey-not-found`, `404 participant-not-found`, `409 participant-ambiguous` (several people have
this External ID: send `customerId` or `id`), `409 not-published`, `409 closed`, `409 already-answered`.

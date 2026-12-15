<!-- SPDX-License-Identifier: Apache-2.0 -->
# Lists of people

A lead system that makes a CSV of people can send it straight to Askwerk instead of putting it on an SFTP server.
The list goes to a **Fetch people** file delivery (Connections → File deliveries): Askwerk reads it with the columns
set on that delivery and invites the people into its survey, by link only or also by email, as the delivery says.
Both calls need the scope `participants:write`. [Deutsch](people-lists.de.md)

## Find the delivery

```http
GET /api/v1/file-deliveries
Authorization: Bearer <key>
```

```json
[{ "id": "0193…", "name": "Lists from the CRM", "surveyId": "0192…", "sendInvitations": false }]
```

Only Fetch people deliveries are listed. A delivery set to *Upload only* has no server and never runs on its own.

## Send a list

```http
POST /api/v1/file-deliveries/{id}/lists
Authorization: Bearer <key>
Content-Type: multipart/form-data; boundary=…

--…
Content-Disposition: form-data; name="file"; filename="people-2027-01.csv"
Content-Type: text/csv

attribute_1 <briefanrede>;firstname;lastname;email;attribute_2 <personnr>;attribute_3 <kdnr>;token
…
```

```json
{ "status": "ok", "people": 2, "message": "2 people from 1 list." }
```

- **The file** is CSV (UTF-8 or Windows-1252, `;` or `,`) or Excel, at most 10 MB, with a header row. LimeSurvey's
  participant format works as it is.
- **People** are matched by External ID within the customer number, then by email; known people get the new details
  and keep their link. A token column gives new people the lead system's own token.
- **`status`** is `warning` when lines were left out; `message` says how many and why, as a run does. The upload also
  shows in the delivery's activity and in the audit log, with the key as its author.
- **Errors**: 400 `file-required`, `file-too-large`, `file-type` (not .csv, .txt or .xlsx) or `not-a-list` (no email
  or External ID column); 404 `delivery-not-found`; 409 `not-people-in`, `paused` or `not-published`.

With curl:

```sh
curl -H "Authorization: Bearer $ASKWERK_KEY" -F "file=@people-2027-01.csv" \
  https://surveys.example.org/api/v1/file-deliveries/$DELIVERY/lists
```

In .NET:

```csharp
using var form = new MultipartFormDataContent { { new ByteArrayContent(File.ReadAllBytes("people-2027-01.csv")), "file", "people-2027-01.csv" } };
var result = await http.PostAsync($"api/v1/file-deliveries/{deliveryId}/lists", form);
```

The SDKs do not have these two calls yet; any HTTP client sends them as above.

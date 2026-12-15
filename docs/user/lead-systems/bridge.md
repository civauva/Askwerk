<!-- SPDX-License-Identifier: Apache-2.0 -->
# The bridge

*Deutsch: [bridge.de.md](bridge.de.md) · Back to [Connecting your lead system](README.md)*

The bridge is a small program that runs **in your network, next to your database**, and writes the answers into it.
You install it once; from then on everything is set up and watched in Askwerk, under **Connections → Bridges**.

## When to use it

Use the bridge when your lead system is **a database inside your network** (SQL Server, PostgreSQL, MySQL or MariaDB)
with no API Askwerk could call and no file import. If your system imports files, [file deliveries](files.md) need
nothing installed; if it has an API, the [API way](../../api/connect-a-crm.md) is the most direct.

What the bridge does:

- **It only calls out.** It asks Askwerk over HTTPS every 30 seconds whether there is anything to write. Nothing has to
  reach the bridge from outside: no open port, no VPN.
- **Passwords stay on the bridge.** Database and SFTP passwords are in the bridge's settings. Askwerk knows only the
  names of connections, folders, tables and columns, which the bridge reports. It never sees a row of your database.
- **One transaction per response.** Each response is written completely or not at all. When a response changes, its
  old rows are replaced, so nothing is written twice.
- **No SQL from the browser.** What the bridge writes is put together from steps, tables, columns and values you pick;
  it builds the statements itself, with parameters. Your own SQL runs only if it is switched on at the bridge.

## Install it

The bridge is the same program as a container (Linux) or as a Windows service. It needs:

- outbound HTTPS to your Askwerk's address;
- access to your database, with a database user that may **read, insert, update and delete** in the tables you will
  map (and read the catalogue, so it can report the tables). Give it only the rights your steps need;
- for files: write access to the folder, or an SFTP account.

### As a container

```sh
docker run -d --name askwerk-bridge --restart unless-stopped \
  -v askwerk-bridge:/app/data \
  -e Bridge__AskwerkUrl=https://surveys.example.org \
  -e Bridge__Connections__crm__Provider=sqlserver \
  -e "Bridge__Connections__crm__ConnectionString=Server=crm-db;Database=Crm;User Id=askwerk_bridge;Password=…;TrustServerCertificate=true" \
  askwerk-bridge
```

Build the image from Askwerk's repository with `docker build -f src/bridge/Dockerfile -t askwerk-bridge .`. The volume
keeps the bridge's key, so it stays paired after an update.

### As a Windows service

Publish the program (`dotnet publish src/bridge/Askwerk.Bridge -c Release -r win-x64 -o C:\AskwerkBridge`), put the
settings into `C:\AskwerkBridge\bridge.json`, and register it:

```powershell
sc.exe create "Askwerk Bridge" binPath= "C:\AskwerkBridge\askwerk-bridge.exe" start= auto
sc.exe start "Askwerk Bridge"
```

Let only the service's account read the folder: `bridge.json` holds the passwords and `data\bridge.key` the bridge's
key.

### Settings

`bridge.json` beside the program, or the same settings as environment variables (`Bridge__AskwerkUrl`, …), which win:

```json
{
  "Bridge": {
    "AskwerkUrl": "https://surveys.example.org",
    "PollSeconds": 30,
    "AllowCustomSql": false,
    "Connections": {
      "crm": {
        "Provider": "sqlserver",
        "ConnectionString": "Server=crm-db;Database=Crm;User Id=askwerk_bridge;Password=…;TrustServerCertificate=true"
      }
    },
    "Folders": {
      "drop": { "Path": "\\\\fileserver\\surveys\\in" },
      "partner": { "Host": "sftp.example.org", "User": "askwerk", "Password": "…", "Path": "/upload" }
    }
  }
}
```

| Setting | Meaning |
|---|---|
| `AskwerkUrl` | your Askwerk's address |
| `Connections` | one entry per database, by a name Askwerk shows (here `crm`); `Provider` is `sqlserver`, `postgresql` or `mysql` (also for MariaDB) |
| `Folders` | one entry per folder for files, by a name Askwerk shows: a `Path` the bridge reaches, or an SFTP server (`Host`, `Port`, `User`, `Password` or `PrivateKeyFile`, `Path`) |
| `PollSeconds` | how often it asks for new answers; at least 10 |
| `KeyFile` | where the key from pairing is kept; `data/bridge.key` unless set |
| `AllowCustomSql` | lets Custom SQL steps run at this bridge; off |

## Pair it

When the bridge starts for the first time, it shows a code in its log (`docker logs askwerk-bridge`, or the Windows
event log):

```
Pair this bridge: in Askwerk, open Connections → Bridges → Pair a bridge and type the code K7Q-4WX-9P (valid until 09:15).
```

In Askwerk, owners and admins open **Connections → Bridges**, choose **Pair a bridge**, type the code and a name.

![Pairing a bridge: the code from the bridge in three boxes and a name](images/bridge-pair.png)

The code is valid for 15 minutes; the bridge shows a new one after that. Within a minute of pairing the bridge reports
what it reaches: each connection with its database version and its tables and columns, each folder, and whether custom
SQL is switched on. **Running** means Askwerk heard from the bridge in the last three minutes.

## Set up what it writes

Open the bridge and choose **+ New mapping**. A mapping starts from a recipe, never from blank:

![Six starts: one table, head and rows, CRM style, wide table, files only, and your own recipes](images/bridge-recipes.png)

| Recipe | Steps | Good for |
|---|---|---|
| **One table, one row per answer** | For each answer | reports, a simple answers table |
| **Head and rows** | Create the head, For each answer under it | systems with a questionnaire and its lines |
| **CRM style** | Find the person, Create a contact, Create the head, For each answer | CRMs with people, contacts and answer rows |
| **Wide table** | Create one row per response, a column per question | flat tables for reports |
| **Files only** | Write a file | lead systems that import CSV or Excel from a folder |
| **Your recipes** | as saved | the next customer with the same lead system |

Askwerk picks the tables whose names fit (`person`, `contact`, `head`, `row`, …) and guesses each column's value from
its name; change what does not fit.

### The editor

![The mapping: steps on the left, the rows of a real response on the right](images/bridge-mapping.png)

- **Surveys … Change** sets the mapping's name, its surveys, the database and what happens when a response changes.
- **Steps** run once per response, top to bottom, all in one transaction. Each step's result has a **name** (`person`,
  `contact`, `head`) that later steps use: the new key of the contact flows into the head, the head's into the rows.
  Open a step to change it; its pill says **ready**, what is still **to fix**, or how many questions are **not mapped**.
- **Columns** come from the bridge's report. Required columns are marked and flagged until they have a value; columns
  the database fills itself (identity, auto increment) are left out; further columns are behind **Show**.
- **The preview** on the right shows what a real, completed response would do, table by table: the rows it adds
  (`new` for a key the database gives), what it looks up, the files it writes. Values from your database, such as the
  person's key, show as arrows (`→ person.id`), because Askwerk never reads your database. The arrows above go to older
  responses. Nothing is written while you set it up.
- **+ Add step** adds one of the eight kinds below. **Save version N** saves; Askwerk refuses a mapping that does not
  fit the tables.

### The steps

| Step | What it does |
|---|---|
| **Find** | looks up a row by one or more columns, e.g. `person` where `number` = the External ID. If it is not there: *skip the response and list it*, *stop* (the response fails), *go on without it*, or *create it*. Its result is the column you choose, usually the key. |
| **Create** | adds a row; the key the database gives it is the step's result. |
| **Update** | changes the mapped columns of a row a Find found. |
| **For each answer** | adds one row per answer, or per question (several options of one question joined, e.g. `Search, Ads`). Questions can be mapped to the lead system's codes; the others are written *as text*, *as they are*, or *left out*. |
| **Translate** | a value table, e.g. `Ja → J`, `Nein → N`; other values are kept or left empty. Later steps use it as a value. |
| **Copy from** | creates a row with the columns of an earlier step's row; columns of the same name are filled at once. |
| **Write a file** | CSV (UTF-8, semicolons) or Excel into a folder of the bridge or onto an SFTP server; one row per response or per answer; one file per response, per round or per day. |
| **Custom SQL** | a statement of your own, with placeholders such as `@response.id` or `@step:person.id`. It runs only if `AllowCustomSql` is switched on at the bridge; the editor shows it as switched off otherwise. |

### Values

| Value | What it is |
|---|---|
| Response ID | the response's ID; written, it lets a changed response replace its rows |
| Completed at | when the response was completed, in UTC |
| Language, Survey version, Survey code, Survey title | of the response and its survey |
| External ID, Email | of the invited person; empty for anonymous responses |
| Field · *name* | one of the fields the person was invited with, e.g. a second key your system sent besides the External ID; empty when the person has none. The editor offers the fields of the survey's people. |
| Variable | the answer's variable, e.g. `SOURCE_2` for the second option of `SOURCE` |
| Question code | the question's variable, e.g. `SOURCE`, or the lead system's code where mapped |
| Question text | the question as asked, in the survey's main language |
| Value (code) | the answer as a code, e.g. `2` |
| Label | the answer as text, e.g. `Ads` |
| As text (not mapped) | the answer of a question not mapped yet, as text |
| Fixed text | a text you type, the same in every row; `{response.id}` and other values in braces are filled in, e.g. `Askwerk {response.id}` |
| step N · column | a column of an earlier step's row, e.g. the person's `id` |
| Question SAT | one question's answer, for a column per question |

Values are converted to the column's type: numbers into number columns, times into date columns (in UTC), IDs into
`uniqueidentifier` or `uuid` columns, and `1`/`0` into yes-no columns. A value that does not fit (a text in a number
column) fails that response, with the reason in the activity.

### New questions

When a survey gets new questions, the preview says so: *2 questions are not mapped yet (NEW_1, NEW_2). They are
written as text until you map them.* **Map now** opens the step. A wide table gets no new columns by itself: add them in
your database, then map them.

### When a response changes

Under **Change**: *replace its rows* (the default) or *write each response once*. To replace, the bridge must find a
response's rows again. It does so by the column with the response ID, by the key of the row they point to, or by the
keys the database gave them, which Askwerk keeps per response. A step that has none of these is flagged; then write
each response once.

## What lands where

Take the answers of one response, `SAT` = 4 and `BEFORE` = Ja, by the person with External ID `100200`.

**One table**, with the columns `response_id`, `person_nr`, `question` and `value`:

| response_id | person_nr | question | value |
|---|---|---|---|
| 0199f1c2-…-0000000000aa | 100200 | SAT | 4 |
| 0199f1c2-…-0000000000aa | 100200 | BEFORE | 1 |

Before writing, the bridge deletes the rows with this response ID.

**CRM style**, finding `person` by `number`, then `contact`, `answer_head` and `answer_row`, with `Ja → J`:

| person.id *(found)* | contact.id *(new)* | person_id | type | memo |
|---|---|---|---|---|
| 5512 | 9931 | 5512 | 19 | Askwerk 0199f1c2-… |

| answer_head.id *(new)* | contact_id | completed_on |
|---|---|---|
| 17 | 9931 | 2026-11-27 08:00 |

| head_id | question | value | free_text |
|---|---|---|---|
| 17 | SAT | 4 | |
| 17 | BEFORE | J | |
| 17 | NEW_1 | | Very good |

When this response changes, the bridge deletes the rows under head 17, head 17 and contact 9931, then writes them
again; the person stays. A response by someone with no `person` row is skipped and listed.

**Files only**, one row per answer into `answers-2026-11-27.csv` in the folder `drop`:

```
response;completed;person;question;value;label
0199f1c2-…;2026-11-27 08:00:00;100200;SAT;4;4
```

A response is written once it is **completed**; partial responses are not written. The bridge keeps its place per
survey: after a pause or a stop it goes on where it was.

## Fetch people from a table

A bridge can also go the other way: it reads people from a **table or view** in your lead system and invites them to a
survey. You set it up once; for the next mailing you change the values and press **Run now**. Askwerk makes the
personal links; a *Personal links* [file delivery](files.md) sends the list on, for example as a CSV by email.

Open the bridge and choose **+ Fetch people**:

1. **From:** the database and the table or view. Only the tables the bridge reported can be chosen. A view keeps the
   selection in the lead system's hands.
2. **Which rows:** conditions such as `list_no is 4, 5`; several values are separated by commas, several conditions
   must all be true. Without a condition every row is fetched; Save asks once to confirm that.
3. **Into the survey:** one survey.
4. **Who is who:** the column with the **External ID** (required; it finds the person again on the next run), first and
   last name, and the email. Without an email the person is invited by letter: they get a link, never an email. Under
   *More* you can read the language and the link's token from columns.
5. **Fields that travel with the person:** tick the columns, for example `contact_no`. They come back with every
   response (API, bridge, files), so the answers can be matched by more than one key.
6. **Invitations:** links only (letter, print shop), or send invitation emails to people with an email.
7. **When:** only with Run now, every hour, or every day at a time (in the organisation's time zone).

**Test** reads the rows and invites no one: it shows how many match, how many are new and how many are already in the
survey, and the first 5 rows so you can check the columns. **Run now** invites. People who are already in the survey
keep their link; their names and fields are updated. Someone who no longer matches stays invited. A row Askwerk cannot
invite is listed with its number and why, for example "row 17: no External ID". At most 50,000 rows are read in one run.

## Watch it, fix it, go back

Open a mapping to see what it did:

![A mapping's activity: counts, each response's result and the runs](images/bridge-activity.png)

- **Written today, Waiting, Skipped, Failed, Last run**, at a glance.
- **Each response** with the person, its survey, **Written** (with its rows), **Skipped** (e.g. *no row in dbo.person
  with number 999999*) or **Failed** (e.g. a value too long for its column), and the version that wrote it.
- **Write the N skipped and failed again**: after a fix (the person exists now, the column is wider), the bridge writes
  them again on its next round.
- **Test the last 50** writes the newest 50 completed responses and **rolls everything back**. The result shows in the
  runs, marked *Test*. It proves that the tables, rights and values fit, without writing anything.
- **Pause** stops the mapping until you resume it; **Edit mapping** opens the editor. The bridge's place is kept, so
  nothing is written twice.

Each save is a **version**:

![The versions: what changed against the version before, and a way back](images/bridge-versions.png)

**Go back** saves an earlier version again as the newest, so going back can be undone too.

**Save as recipe** keeps the mapping's steps under *Your recipes*, to start the next mapping from them. **Export as a
file** downloads them (`….askwerk-recipe.json`); **Import a file** under *Your recipes* reads such a file, for example
at the next customer with the same lead system. Recipes hold table and column names, never data or passwords.

**Remove** stops the mapping; what it wrote stays in your database. Removing the bridge itself stops its key at once;
the program then shows a new code and can be paired again.

## When something goes wrong

A response that is skipped or fails is rolled back and listed with its reason; the others go on. When the bridge cannot
reach the database or a folder, the round stops where it is and the next round tries again, so nothing is lost.

| The screen or activity says | What to do |
|---|---|
| **Not seen** | The bridge has not called for three minutes. Check that it runs (`docker ps`, the Windows services), and that it reaches your Askwerk's address over HTTPS. |
| cannot be reached | The bridge does not reach the database or folder. The reason stands beside it; check the connection string, the server's name, the SFTP account and the firewall. |
| The tables no longer fit the mapping: … | A table or column was renamed or removed. The bridge reports the change; open the mapping and choose again. |
| Skipped: no row in … | A Find did not find its row. Create it in the lead system (or set the Find to *create it*), then **Write … again**. |
| Failed: String or binary data would be truncated | A value is longer than its column allows. Make the column wider, or write a shorter value (the code instead of the label), then write again. |
| … is no number for … | A text goes into a number column. Choose another value or a Translate step. |
| … permission denied / The DELETE permission was denied | The database user lacks rights on that table. Grant what the steps need. |
| Custom SQL is switched off at this bridge | Switch on `AllowCustomSql` in the bridge's settings, or remove the step. |
| The code is unknown or has run out | Codes are valid for 15 minutes; type the newest one the bridge shows. |

## For developers

- The bridge is open source (Apache-2.0) in Askwerk's repository, `src/bridge`. It uses Askwerk's
  [Public API](../../api/responses.md) with an ordinary API key that reads surveys and answers, which pairing creates,
  plus a few calls of its own (`/api/v1/bridge/…`: work, report, results per response, written, replay, people).
- Fetch people is a mapping with `recipe` `people` and a `people` object: `table`, `where` (`column`, `values`),
  `externalId`, `firstName`, `lastName`, `email`, `language`, `token`, `fields` (`column`, `name`), `send`, `schedule`
  (`manual`, `hourly`, `daily`) and `at`. The work list says `job` (`answers` or `people`) and `runRequestedAt` when a
  run is due; the bridge sends the rows to `POST /api/v1/bridge/people` in pages of 1,000. That call invites into the
  mapping's own survey only, so the bridge's key needs no right to change participants.
- The steps are one shared library (`Askwerk.Bridge.Recipes`): Askwerk's preview and the bridge's writing plan a
  response with the same code, so the preview shows exactly what is written. A mapping is stored as JSON: `recipe`,
  `onChange` (`replace` or `once`) and `steps`, each with `kind` (`find`, `create`, `update`, `each-answer`,
  `translate`, `copy`, `file`, `sql`), `name` and the fields of its kind. An exported recipe is the same JSON in
  `{"format": "askwerk-bridge-recipe", "version": 1, "name": …, "settings": …}`.
- Values are named in Askwerk's words: `response.*`, `participant.*`, `answer.*`, `survey.*`, `step:name.column`,
  `question:CODE`. Custom SQL uses the same names as placeholders with `@`; they become parameters.
- Askwerk's tests run the real bridge against SQL Server, PostgreSQL and MySQL (`BridgeDatabaseTests`): one table, head
  and rows, CRM style with a Find that creates, Translate, per question, Custom SQL and CSV and Excel files; a second
  round that writes nothing twice; a skipped response written again after the fix; and a test that rolls back.

<!-- SPDX-License-Identifier: Apache-2.0 -->
# Askwerk Bridge: a design sketch (AWK-104, W48)

**Status:** round 2 (2026-11-27): steered from Askwerk's screens, as the owner asked. Mockups `w48b-*.png`. Nothing is
built. Round 1 (file-steered, `w48-*.png`) is kept below for reference.

## Why

Askwerk handles every survey task. Each customer keeps their own **lead system**: the system where their people and
the final answers live. Systems with an API already connect through Askwerk's five ways in (`agents/extensibility.md`):

1. files in and out
2. the public API
3. webhooks
4. embed
5. automation platforms

Many lead systems have no usable API. They are an old database, or they only exchange files. Some can't be reached
from outside either. The bridge serves them.

## What it is

A small, separate program that runs **in the customer's network**, next to the lead system.

- **Askwerk side:** it talks to Askwerk only through the public API, as any other client does. Askwerk knows nothing
  about it and gets no new mechanism (`extensibility.md`: "no plugin system").
- **Lead system side:** it reads and writes through **connectors**: a SQL database, a folder of files (local or
  SFTP), or plain HTTP.
- **How it's steered:** by a **mapping file**, not code. A mapping for one kind of lead system is a **recipe** that
  can be copied to the next customer with the same system.
- **Direction:** it **only calls out**. It polls Askwerk every minute, so the lead system's network needs no open
  port. Webhooks can speed it up where the bridge is reachable, but are never required.
- **Licence:** open source, Apache-2.0, like the API docs and examples, so customers and partners can add recipes.
  Recipes for one customer's system live with that customer, never in Askwerk's repository.

## The three jobs

| Job | From → to | Typical use |
|---|---|---|
| **People in** | lead system → Askwerk invitations | a selection of donors or customers becomes a survey's participants, each with their External ID; the personal links (and QR codes) go back for letters |
| **Answers out** | Askwerk responses → lead system | each finished response is written into the lead system within a minute: one transaction per response, or one file per batch |
| **Questions out** | Askwerk codebook → lead system | when a survey is published, its questions and choices are written, so reports in the lead system can name them |

Each job in a mapping file is one **flow**: a trigger, a source, a target and the fields between them.

## Connectors

| Connector | Reads | Writes |
|---|---|---|
| `sql` | a query (people) | statements with named parameters, in one transaction per response |
| `files` | CSV or Excel dropped in a folder (people) | CSV or Excel per batch (answers, links) |
| `sftp` | as `files`, on an SFTP server | as `files` |
| `http` | GET with paging (people) | POST or PUT per response |

## Mapping file (example, CSV in and SQL out)

```yaml
askwerk:
  url: https://surveys.example.org
  key: ${ASKWERK_KEY}                 # from the environment, never in the file

connections:
  crm:   { type: sql, provider: sqlserver, connection: ${CRM_DB} }
  drop:  { type: files, folder: \\fileserver\surveys\in, done: \\fileserver\surveys\done }

flows:
  - name: Donors for the spring survey
    job: people-in
    trigger: file                      # whenever a CSV lands in the folder
    from: drop
    survey: kz26b7mq
    fields: { externalId: Nummer, name: Name, email: Email }
    links-back: { to: drop, file: "{file}-links.csv" }   # for the letter with a QR code

  - name: Answers into the CRM
    job: answers-out
    trigger: every minute
    to: crm
    surveys: [kz26b7mq]
    each-response: |
      insert into survey_answer_head (response_id, person_id, completed_on)
      values (@response.id, @participant.externalId, @response.completedAt);
    each-answer: |
      insert into survey_answer (response_id, question, value, label)
      values (@response.id, @answer.question, @answer.value, @answer.label);
```

- **Placeholders:** `@response.*`, `@participant.*`, `@answer.*` and `@question.*` come from the API's responses and
  codebook, so the file uses Askwerk's vocabulary only.
- **Lookups:** a statement can also look something up first, for example `select id from person where number =
  @participant.externalId`. That covers lead systems whose ids differ from the External ID.

## How it stays safe

- **Exactly once in effect:** the bridge stores its position per survey (Askwerk's `nextSince`) in a small state file
  and treats a response id it has seen as done. A response comes again only after a change, and is then written again
  as the mapping says (update or skip).
- **One transaction per response** (SQL): either all rows or none.
- **Dry run:** `bridge test` runs every flow against the real systems, rolls everything back, and prints what it
  would have written.
- **Failures:** a flow that fails keeps its position, retries with backoff, and after an hour shows **stuck**. Files it
  can't read go to a `failed` folder with the reason beside them.
- **Secrets:** only in the environment or the OS secret store; the mapping file can be shared.

## Deployment

- One container (Linux) or one Windows service, the same program.
- Needs outbound HTTPS to Askwerk, and access to the lead system's database or folders.
- No database of its own; the state file sits next to the mapping file.

## Setup: three variants to choose from (mockups)

| | Where flows are set up | For | Against |
|---|---|---|---|
| **A** | the mapping file only, plus `bridge test` | nothing new anywhere; versionable | an IT person edits YAML |
| **B** | the mapping file, plus a small status page on the bridge (flows, last run, errors, Test) | the customer sees at a glance that it runs | a second small web page to keep secure |
| **C** | in Askwerk: Connections → "Connect through a bridge"; the bridge fetches its flows from Askwerk | one place, Askwerk's look, presets | Askwerk stores system-specific mappings as data; a new API surface |

**Recommended: B.** The file stays the single source of truth, which is simple and versionable. The status page answers
the question people actually ask, "is it running?", without moving lead-system knowledge into Askwerk.

## Decision (owner, 2026-11-27)

There are three ways to connect a lead system, and each customer uses the one that fits:

| Way | For | Status |
|---|---|---|
| **API** (API, webhooks, Connections) | systems with their own API | exists |
| **Files** (file deliveries) | systems that import and export files | build first |
| **Bridge** | databases inside the customer's network | build second |

**Documentation is part of "done" for each step, not a step at the end:**
- **Entry page.** "Connecting your lead system" opens with the chooser.
- **Each way** gets four parts:
  - when to use it
  - step-by-step setup with screenshots
  - what lands where, with example files or rows
  - what to do when something goes wrong
- **Bridge only:** install, pairing, firewall (outbound HTTPS only), local switches, one page per recipe.
- **For developers:** the step vocabulary, the placeholders and the file formats, with the API and webhook docs
  linked rather than repeated.
- **Languages:** German and English. Each Connections screen links to its page.
- **Examples:** taken from the test runs, so they can't drift.

## Round 2: everything steered from Askwerk (owner, 2026-11-27)

The owner wants to steer everything from the GUI, with files generated by the app. The bridge stays, but as a thin
agent, and Askwerk's screens become the place where everything is set up and watched.

| Sheet | What it shows |
|---|---|
| `w48b-overview.png` | who does what: Askwerk on screen, the bridge in the customer's network, the lead systems |
| `w48b-engine.png` | the engine: eight step kinds, with named results that flow into later steps |
| `w48b-pair.png` | pairing a bridge with a one-time code; the bridge reports what it reaches |
| `w48b-builder.png` | the mapping: steps on the left, a live preview of a real response's rows on the right |
| `w48b-recipes.png` | starting from a recipe: one table, head and rows, CRM style, wide table, files only, your own |
| `w48b-status.png` | activity, skipped and failed responses with reasons, replay, versions with a diff and a way back |
| `w48b-files.png` | file deliveries without a bridge: answers and letter links by SFTP or email; fetching people |

**Guard rails:**
- **Passwords stay on the bridge.** Askwerk knows only the connection's name.
- **No free SQL from the browser.** The step kinds cover the usual cases. Custom SQL runs only if it is switched on
  locally at the bridge.
- **Least rights.** The bridge's database user may write only to the tables mapped.
- **Mappings are customer settings, stored as data,** like a webhook URL. Askwerk still knows no lead system.

**The engine:**
- **Steps:** Find, Create, Update, For each answer, Translate, Copy from, Write a file, and Custom SQL (local switch).
- **Per response:** one transaction, run once; each step's result has a name the next steps use.
- **Values:** in Askwerk's words: `response.*`, `participant.*`, `answer.*`, `question.*`, `survey.*`.

**The screen:**
- a live preview on real responses, plus "Test the last 50"
- columns offered from the bridge's report, with required columns flagged
- new questions written as text until they are mapped
- versions with a diff and a way back, and replay after a fix

**Files without a bridge:** lead systems that only exchange files get Askwerk-made deliveries (CSV, Excel, letter links
with QR codes) by SFTP or email, on a schedule or per answer, and Askwerk fetches people from SFTP. This is "files in
and out" made automatic.

**Rule change needed:** `agents/extensibility.md` says "no new mechanism" for integration. Bridges and file deliveries
are a deliberate extension that the owner decides on; the rule is updated with the build.

**Cost, honestly:** the step engine and the schema-aware editor with live preview are the biggest parts, more than the
earlier host-specific receiver. Proposed order:
1. file deliveries (no bridge)
2. the bridge with pairing, status and the "one table" and "head and rows" recipes
3. the full step editor

## New dependencies (bridge only, not Askwerk)

| Package | Licence | For |
|---|---|---|
| Microsoft.Data.SqlClient | MIT | SQL Server |
| Npgsql | PostgreSQL (OSS) | PostgreSQL |
| MySqlConnector | MIT | MySQL, MariaDB |
| Oracle.ManagedDataAccess.Core | **Oracle licence, not OSS** | Oracle: optional, only if a customer needs it |
| SSH.NET | MIT | SFTP |
| YamlDotNet | MIT | the mapping file |
| ClosedXML | MIT | Excel files |

## Open questions for the owner

1. Setup variant A, B or C?
2. A separate repository, such as `askwerk-bridge`, or a folder in Askwerk's repository with its own licence?
3. Which connectors first? Proposed: `sql` (SQL Server) and `files`, then `sftp`, then `http`.

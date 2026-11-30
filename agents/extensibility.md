# extensibility.md — how Askwerk integrates with other systems

Askwerk does the work; other systems only feed it and read it. Integration means getting questions and answers in and out without hassle, and letting another system trigger or be told about what happened. Nothing more.

## What integration is
1. Files in and out (primary). One Import button and one Export button, on the survey and on the results. Drop a LimeSurvey, Qualtrics, CSV or Excel file and get a draft; pick a format and get the file. Formats: see "Import and export formats" below.
2. Public API. REST + OpenAPI 3.1, generated SDKs, MCP server. It exposes a deliberately chosen subset of what the GUI can do (`public-api.md`, What is public), in the same JSON and CSV formats as the files, so automation never needs a second vocabulary.
3. Webhooks. Settings → Webhooks: paste a URL, tick events, see deliveries, retry. Signed (HMAC), retried with backoff, logged. Fire and forget: a webhook never blocks a respondent or waits for a reply.
4. Embed. Publish screen → copy a snippet (script or iframe), URL prefill, postMessage events for the host page (`public-api.md`, Embed).
5. Automation platforms (n8n, Zapier, Make) are built on 2 and 3 only.

## Connecting a lead system: three ways (owner, 2026-11-27, AWK-104)
Each customer keeps their own lead system (CRM, HR system, own database); Askwerk does every survey task. A lead system connects in one of three ways, chosen by what it can do:
- **API**: it has an API or a developer calls Askwerk's (2 and 3 above, set up under Connections → Systems).
- **Files**: it imports and exports files. File deliveries (W49, AWK-105) are "files in and out" made automatic: Askwerk makes the files and delivers them by SFTP or email, or fetches lists of people from SFTP, on a schedule (Connections → File deliveries).
- **Bridge**: it is only a database inside the customer's network (W50, AWK-106). A separate program there (`src/bridge`, Apache-2.0) only calls out: it pairs with a one-time code, gets an ordinary API key (surveys:read, responses:read), reports its tables, reads answers through the public API and writes them by a recipe set up in Askwerk (Connections → Bridges). Askwerk stores the mapping as the customer's settings and plans its rows with the same library the bridge uses (`Askwerk.Bridge.Recipes`), for the live preview. Database passwords stay on the bridge; no SQL comes from the browser. Step 3 (W51, AWK-107) made the mapping a list of steps (Find, Create, Update, For each answer, Translate, Copy from, Write a file, Custom SQL) with named results, versions and per-response activity with replay; Custom SQL runs only when switched on at the bridge, and file targets (folders, SFTP) are configured on the bridge like databases.
- Askwerk stays agnostic: nothing in Askwerk is built for one lead system. A customer's connection is their settings (data), never code in Askwerk's repository.
- Every way is documented in `docs/user/lead-systems/` in English and German, with examples taken from the tests; documentation is part of done.

## Import and export formats
- Import (survey definition → draft): Askwerk JSON (`askwerk.schema.json`), LimeSurvey (`.lss`, `.lsa`), Qualtrics (`.qsf`), CSV and Excel question lists. Anything that cannot be mapped is listed in the import report, never silently dropped.
- Export (results): CSV, Excel, SPSS and Stata (CSV plus a generated `.sps` / `.do` syntax file with variable labels, value labels and types), Askwerk JSON. Every export follows the codebook of the survey version (`data-model.md`, rule 3).
- Export (definition): Askwerk JSON, codebook (CSV and PDF).
- Detailed mapping rules per format are written in the work item that builds that converter and then documented in `docs/api/`.

## What integration is not
- No plugin system, no runtime-loaded code, no extension manifests, no synchronous hooks, no third-party code in the runner or the designer.
- External systems never change how Askwerk designs, runs or analyses a survey.
- Self-hosters who want another storage, email or export format add it in the open-source code through the existing interfaces (`IExporter`, `IImporter`, `IStorageProvider`, `IEmailProvider`) like any contributor. These interfaces exist for Askwerk's own providers; they are not a public plugin API and carry no compatibility promise.

## Rules for agents
- A feature request phrased as "let users plug in X" is answered with import/export, the API or webhooks. If none fits, stop and ask; do not add a new mechanism.
- Every format and every webhook event is documented once in `docs/api/` and does not change within a major version.
- Import and export must be reachable in at most two clicks from the survey and from the results.

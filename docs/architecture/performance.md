# Performance

Askwerk's budgets are requirements (agents/AGENTS.md):

- the survey's first paint is under 1 s on a mid-range phone;
- API p95 is under 200 ms for reads and under 500 ms for writes, with 1 M responses in one survey.

`bin/perf.sh` proves them on the production image. Run it before a release and after changes to the runner or to the results or response paths. It takes minutes, so `bin/test-all.sh` does not run it.

## What it does

1. Builds the image (skip with `ASKWERK_SKIP_BUILD=1`) and starts it with a fresh PostgreSQL.
2. Sets up an owner, an API key and a published survey with three pages and nine questions: rating, NPS, single and multiple choice, matrix, number, short and long text, date. It answers the survey once through the runner.
3. Copies that response in PostgreSQL until the survey has 1 M responses (`ASKWERK_PERF_RESPONSES`). The answers vary, and one in ten responses stays partial.
4. Measures each request with 20 concurrent users for 30 seconds (`ASKWERK_PERF_USERS`, `ASKWERK_PERF_SECONDS`) and reports p50, p95 and p99. A request fails its budget on a p95 over budget or on any error.
5. Opens the survey 7 times with a cold cache on Chrome's "Mid-tier mobile" profile: 4× slower CPU and Fast 4G (165 ms round trip, 9 Mbit/s). It takes the median first contentful paint.

Reports land in `perf-results/` (git-ignored). The script exits 1 when a budget fails. `ASKWERK_PERF_KEEP=1` leaves the stack running, and `ASKWERK_PERF_REUSE=1` measures it again without seeding.

## Measured on 2026-12-10

One survey with about 1 M responses on a developer machine (Docker Desktop, WSL 2).

| Request | p95 | Budget |
| --- | --- | --- |
| Start page, survey cards | 121 ms | 200 ms |
| Survey list sorted by responses | 32 ms | 200 ms |
| Survey bar | 12 ms | 200 ms |
| Results overview as it opens (complete) | 14 ms | 200 ms |
| Results overview, all responses | 12 ms | 200 ms |
| Responses, first page of 50 | 38 ms | 200 ms |
| One response | 10 ms | 200 ms |
| Public API, one survey | 152 ms | 200 ms |
| Public API, page of 100 responses | 138 ms | 200 ms |
| Runner opens the survey | 17 ms | 200 ms |
| Start a response | 17 ms | 500 ms |
| Save a page of answers | 23 ms | 500 ms |
| Finish a response | 20 ms | 500 ms |
| Runner first contentful paint (median) | 736 ms | 1 000 ms |

## The Results overview is kept ready

Counting and summarising 1 M responses takes about 13 s, even with good query plans. That is too slow to run each time someone opens the overview. Askwerk therefore stores each survey's overview and reads it in every language.

- **Under 10 000 responses:** the overview is computed again as soon as anything changed. It is always current.
- **10 000 responses or more:** the page shows the stored numbers with **Updated 12:41**, and Askwerk refreshes them in the background. Refreshes are at least a minute apart, and at least five times as long apart as one computation takes.
- **The first opening:** a large survey's very first overview, for example right after an upgrade to this version, is computed while that person waits.
- **Status:** all, complete (how the overview opens) and partial are each kept ready.
- **Filters:** a period or a version is computed on request and can take seconds at 1 M responses. People who ask for the same view while nothing changed share one computation.

Withdrawn, erased and expired responses mark the stored overview as behind.

The survey list, the cards on the start page, the survey bar and the Public API's surveys show a large survey's response count, key results and last 14 days from the same stored overview, so they can be up to about a minute behind as well.

## Fixed by this proof

- **Connection pool:** a burst of more than about 100 requests at once failed with "remaining connection slots are reserved". The app's pool now holds at most 50 connections unless `ASKWERK_DB` sets `Maximum Pool Size`. Requests beyond that wait for a free connection.
- **Response list:** the list sorted every response to show 50. It now reads its index, and it keeps the total count while nothing has changed.
- **Shared memory:** Docker gives PostgreSQL 64 MB of shared memory, and parallel queries over a large survey ran out of it. The compose file gives it 256 MB.
- **Response counts:** the start page counted every response of every survey on each view, 15 to 30 seconds with 1 M responses. Large surveys now come from their stored overview.
- **Results queries:** without row counts the database planner probed every answer of every response, which took over 9 minutes at 1 M responses. Large surveys now use hash joins.

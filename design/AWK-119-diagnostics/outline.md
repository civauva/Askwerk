# AWK-119 Diagnostics (gap plan A5) — outline

Status: approved by the owner on 2026-12-09 with mockup W66 (w66-diagnostics.html / .png) as proposed: installation administrators only, counters and errors since the last start, the OTLP address stays an environment variable.

## Why
observability.md promises a Diagnostics screen under This Askwerk and Askwerk's own meters and traces for jobs,
webhooks, email, responses and sign-in. Neither exists: today only the browser apps have a meter, and someone
who runs Askwerk without a monitoring system sees nothing but console logs and `/health/ready`.

## What people get
1. **This Askwerk → Diagnostics (installation administrators only).** One page, refreshed every 30 seconds:
   - one line that sums it up ("Everything is working", or "Working, with 2 things to look at"), the version,
     how long Askwerk has been running;
   - **Parts:** database (ready, how fast it answers), background work (when it last ran), email (set up, failed
     today), file storage (free space), monitoring (none: logs go to the console, or the OTLP address in use);
   - **Last hour**, in 5-minute steps: requests (median and slowest 5 %), server errors, responses started and
     finished, failed sign-ins and locked accounts, errors in the browser apps;
   - **Background work** per kind: waiting now, how long the oldest waits, done and failed in the last 24 hours,
     the last failure in one line;
   - **Recent errors:** the last 200 error-level log entries since Askwerk started, with where, what, and the
     reference people see in error messages, with Copy.
2. **Own meters and traces** (`Askwerk.*`), exported over OTLP when an endpoint is set: background jobs (queue
   depth, wait, duration, failures per kind), webhook deliveries (outcome, latency), emails (sent, failed),
   responses (started, finished), sign-in (failures, lockouts). The screen reads the same counters.

## Not in A5
- Setting the OTLP endpoint in the app (it stays an environment variable; the screen shows which is in use).
- Diagnostics per organisation, or for organisation owners.
- Keeping counters or errors across restarts or across several instances (the screen says "since Askwerk
  started" and shows this instance).
- Alerts or emails when something fails (the audit-chain email stays the only one).

## Anti-goals
- Personal data on the screen: no email addresses, names, answers or tokens in errors, only ids and the reference.
- A monitoring system to install: the screen works on the default install.

## Work (estimates, agent time)
- Outline and mockup W66 approved — 30 min
- Own meters and traces: jobs, webhooks, email, responses, sign-in (tests first) — 60 min
- Diagnostics API: health, version, uptime, rates, queue, failures, recent errors (tests first) — 60 min
- Screen: This Askwerk → Diagnostics, DE/EN — 50 min
- Docs, mockup match, full run, commit locally — 30 min

<!-- SPDX-License-Identifier: Apache-2.0 -->
# Diagnostics

*Deutsch: [diagnostics.de.md](diagnostics.de.md)*

Whoever runs Askwerk can see at a glance whether it is working, without a monitoring system. Installation
administrators open **This Askwerk → Diagnostics**. The page reads again every 30 seconds; **Refresh** reads at once.

![Diagnostics](images/diagnostics.png)

The line at the top sums it up: **Everything is working**, or how many things are worth a look. Next to it are the
version and how long Askwerk has been running.

## Parts

- **Database**: ready, and how fast it answers.
- **Background work**: when Askwerk last looked for work to do. It looks every 15 seconds; after 5 minutes without a
  round, the part turns amber.
- **Email**: how many emails went out in the last 24 hours and how many failed, or *Not set up*.
- **File storage**: free space where Askwerk keeps uploaded files, exports and backups; amber below 1 GB.
- **Monitoring**: where Askwerk sends traces, metrics and logs, or *None: logs go to the console*. Set it with the
  standard `OTEL_EXPORTER_OTLP_ENDPOINT` environment variable; it takes effect when Askwerk starts.

## Last hour

Requests to Askwerk with their median time and the time the slowest 5 % take; server errors; responses started and
finished; failed sign-ins and locked accounts; errors in browsers, in the designer and in surveys. The small bars show
the hour in 5-minute steps.

## Background work

For each kind of work (invitations and reminders, webhooks, file deliveries, exports, closing dates, and the nightly
retention, audit check and backup): how much waits now and for how long the oldest has waited, how much was done and
how much failed in the last 24 hours, and the last failure. Failed work is tried again, up to 5 times.

## Recent errors

The last 200 errors since Askwerk started: when, where (the request, or the designer or survey page) and what. The
**reference** is the one people see in an error message, so a report like "Reference: 7d3e2c10…" can be found here;
**Copy** puts the whole reference on the clipboard. Email addresses, query strings and long numbers are removed.

## Good to know

- Counters and errors count since Askwerk last started and are gone after a restart. For history, connect a monitoring
  system (see Monitoring).
- With more than one Askwerk instance, each page shows the instance that answered.

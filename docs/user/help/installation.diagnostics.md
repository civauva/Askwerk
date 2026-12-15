<!-- SPDX-License-Identifier: Apache-2.0 -->
# Diagnostics

Whether this Askwerk is working, at a glance, without a monitoring system. The page reads again every 30 seconds. Only installation administrators see it.

## What you can do here

- [Read again now](#diagnostics-refresh): **Refresh** reads at once instead of waiting 30 seconds.
- [Check the parts](#diagnostics-parts): **Database**, **Background work**, **Email**, **File storage** and **Monitoring**, each with its state.
- [Find a reported error](#diagnostics-errors): Look for the reference from the error message under **Recent errors**; **Copy** takes the whole reference.

## Parts of this page

- [Summary](#diagnostics-state): **Everything is working**, or how many things are worth a look, with the version and how long Askwerk has been running.
- [Last hour](#diagnostics-hour): Requests, server errors, responses, failed sign-ins and errors in browsers.
- [Background work](#diagnostics-work): What waits now, and what was done or failed in the last 24 hours.
- [Recent errors](#diagnostics-errors): The last 200 errors since Askwerk started.

## Questions people ask

- [What do the parts mean?](../diagnostics.md#parts)
- [How do I find an error someone reported?](../diagnostics.md#recent-errors)
- [Why are the counters back at zero?](../diagnostics.md#good-to-know)

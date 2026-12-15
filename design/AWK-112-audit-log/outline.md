<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# AWK-112 — Audit log screen (outline)

A3 of gap plan AWK-P30; spec in `agents/observability.md` (Audit log: GUI). Mockup: `w64-audit-log.html` (W64).

## Where
- **Administration → Audit log**: the organisation's log, for its owners and admins.
- **Administration → This Askwerk → Audit log**: the installation's own log (setup, organisations,
  administrators, installation settings, backups, account events), for installation administrators.
- One screen for both, one API shape: `GET /api/app/audit` and `GET /api/app/installation/audit`.

## The list
- Newest first, 50 at a time with "Show more". Columns: When, Who, What, Item.
- **Who**: the person's name; an API key or OAuth client by its name with a tag; "Askwerk" with the tag
  *job* for background work (closing dates, file deliveries, backups, the nightly check).
- **What**: a plain sentence per action ("Published a survey"), from one table of action texts in DE and EN;
  an unknown action shows its code.
- **Item**: the survey, person, key or setting, with a short detail (version, count, old → new role).
- **Filters**: search (names and items), Anyone / a person or key, Everything / a kind (people and sign-in,
  surveys, results and exports, settings, integrations), Last 7 / 30 / 90 days / all / chosen dates.
- A click opens the entry beside the list: when, who (with email), the item with a link, **What changed** as
  before → after per field (from the stored diff), the entry's number and trace id.

## Export
- **Export ▾**: CSV (for Excel: when, who, what, item, changes as text) and JSON (every field, the diff and
  the hashes), always of the filtered list. The export itself is an audit entry ("Exported the audit log").

## Integrity
- **Verify now** recomputes the chain: "Intact · checked today 03:30" or "Broken".
- A nightly job (03:30 local time) checks every chain; it writes an entry with the job as actor.
- When a chain is broken: a red banner on the screen naming the first changed entry, the row marked
  "changed afterwards", and an email to the installation administrators (organisation logs also to that
  organisation's owners).

## Jobs as actors
Background work writes entries as *job* with the job's name (closing dates, file deliveries, backups, retention,
the nightly check), instead of *system*.

## Not in this item
- An audit tab on survey and settings pages (later; the survey Status card already shows its last events).
- Public API `audit:read` (not yet decided public).
- Retention and partitioning of the audit table (A4; data-model.md is corrected to say it is not partitioned yet).

<!-- SPDX-License-Identifier: Apache-2.0 -->
# Audit log

*Deutsch: [audit-log.de.md](audit-log.de.md)*

**Administration → Audit log** shows who did what in your organisation, and when. Owners and admins read it.

## What is recorded?
<!-- go: audit -->

Everything people, API keys and Askwerk itself did in the organisation: who, when, and what changed. Answers to
surveys are not recorded here.

Entries are never changed or deleted, also not when responses are deleted after their keeping period. Exporting the
log is recorded too.

## Find an entry
<!-- go: audit -->

1. Type a name or an item into the search field.
2. Narrow the list with **Who**, **Kind** and **Period**. The list starts with the **Last 30 days**.
3. Choose an entry. It opens beside the list with **What changed**.

An entry about a survey has **Open the survey**. **Show more** below the list loads older entries.

## Export the log
<!-- go: audit -->

Choose **Export** and then:

- **CSV**: the entries the filters show, for a spreadsheet;
- **JSON**: with every change and the hashes.

## Is the log intact?
<!-- go: audit -->

Askwerk checks the log every night. **Verify now** checks it at once. **Intact** means no entry was changed or removed.

**Broken** means someone with direct access to the database changed or removed an entry. Askwerk never does that
itself. A banner names the entry, and the entries before it are as they were written. The owners are emailed. Export
the log at once and keep a backup from before the change.

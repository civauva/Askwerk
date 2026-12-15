# AWK-113 Privacy (gap plan A4) — outline

Status: approved by the owner on 2026-12-09 with mockup W65 (w65-privacy.html / .png): one period per organisation, the anonymous switch locks with the first response, the audit log is kept.

## Why
The specs promise three things that do not exist yet (architecture.md "GDPR", data-model.md, observability.md):
staff erase one person's data when they ask for it (GDPR Art. 17), responses are kept only as long as the
organisation decides (Art. 5 (1) e), and a survey can be anonymous so that nobody, not even an administrator in
the database, can tell whose answers are whose. Today `survey.anonymity_mode` is a column nothing reads, there is
no retention setting and no erasure.

## What people get
1. **Keep responses (Organisation → Privacy, owners).** Presets: as long as the survey exists (default),
   6 months, 1 year, 2 years, 3 years — counted from when a response was finished (a started one from its last
   change). Every night a job deletes older responses with their answers and files. Choosing a shorter period
   shows first how many responses that removes tonight. The audit log records "Deleted old responses" with the
   count; the log itself is not shortened.
2. **Erase a person (Contacts, owners and admins).** "Erase a person…" in the Contacts bar and in a contact's
   row menu. Find them by email or External ID; Askwerk shows what it found — responses in which surveys,
   uploaded files, the contact and their invitations — and erases it with one red button that names what goes
   ("Erase 3 responses and the contact"); it cannot be undone. The audit log records "Erased a person's data" with counts only, never the email or ID, so the log
   does not keep what was erased. A note says backups made before today still hold it until they are replaced.
   Anonymous responses cannot be found, and the dialog says so.
3. **Anonymous responses (survey Settings → Privacy).** One switch. On: Askwerk stores no link between a
   response and a person — no invited person, no External ID or email from a host app, no IP or browser. The
   person's invitation only learns "answered" (so reminders stop), never which response. Results show
   "anonymous"; the person view and the bridge's "write answers to the person" say they do not work for this
   survey; an email or phone question gets a warning. The welcome page's "anonymous" fact follows the switch.
   Once the first response is in, the switch is locked (turning it off would make earlier answers look
   identified, turning it on would not make them anonymous).

## Not in A4
- Shortening the audit log (it is kept; partitioning it by month waits for the performance step A6).
- A separate period per survey, or per kind of data.
- Erasing a person's sign-in account (that is Members / Administrators).
- Small-group protection in Results (hiding groups below n answers).

## Anti-goals
- An anonymous survey from which the database can connect a response with a person.
- An erasure or a purge that leaves answers, files or the person's email anywhere in Askwerk's own tables,
  including the audit log.
- A retention change that deletes responses without showing how many first.

## Work (estimates, agent time)
- Outline and mockup W65 approved — 30 min
- Retention: setting, nightly purge job, preview count, audit (tests first) — 70 min
- Erase a person: find, preview, erase, audit with counts (tests first) — 80 min
- Anonymous responses: switch, runner and invitations store nothing, lock, Results/person/bridge notes — 80 min
- Screens: Organisation Privacy, Erase dialog, Settings Privacy, DE/EN — 60 min
- Docs, mockup match, full run, commit locally — 30 min

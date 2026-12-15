<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# AWK-108 — Backups from the app (outline, round 2)

Owner, 2026-12-09: backup and restore are done from the app, not only by scripts on the server.
Mockup: `w61-backups.html` (W61).

## What a backup holds
Everything an install keeps: the database (settings, surveys, answers, audit log) and the files volume
(`/var/lib/askwerk/files`: uploaded pictures and files, the generated data key, the sign-in keys).
One archive, `askwerk-<instance>-<YYYYMMDD-HHMM>.askwerk-backup`: a manifest (Askwerk version, last migration,
date, organisations, sizes, SHA-256 of every part), the database dump and the files. With a backup password
the whole archive is encrypted (AES-256-GCM, key derived from the password; .NET's own crypto, no package).

## Administration → This Askwerk → Backups (installation administrators only)
- One line on top that says what is true: "Last backup today 03:00 · 412 MB · on SFTP backup.example.org.
  Next tomorrow 03:00." and **Back up now**.
- **Schedule**: Off · Daily · Weekly, at a time; keep the last N (default 14).
- **Where**: On this server (a folder on the data volume; a note says this does not protect against losing
  the server) or SFTP (the same connection fields and Test as file deliveries).
- **Backup password**: optional, recommended. Without it the archive holds the data key in plain form; the
  page says so.
- **List**: date, size, where, made by (schedule or a person), result; Download, Delete. A failed backup
  shows why, and the installation administrators get an email.
- Every backup, download, deletion and restore is in the audit log; downloads are exports.
- A backup runs as a job, so the page never waits; there is no downtime.

## Restore in the setup wizard (a fresh install)
- The first screen of the wizard asks: **Set up a new Askwerk** or **Restore a backup**.
- Restore: choose the file (or drop it) → the password if it has one → Askwerk checks it and shows what is in
  it (name, version, date, organisations, people, surveys, responses, size) → **Restore**.
- A backup from a newer Askwerk is refused ("update Askwerk first"). An older one is restored and then updated
  by the migrations, as on an upgrade.
- Askwerk restarts itself after the restore (Docker starts it again) and shows the sign-in page; everyone signs
  in as before.
- Who reaches a fresh install first may restore into it, just as they may set it up: the same rule as today.

## Scripts stay
`bin/backup.sh` and `bin/restore.sh` call the same code inside the container (for cron and for an install
that does not start), so there is one archive format.

## How the dump is made (decision needed)
- **A (recommended):** the PostgreSQL client tools (`pg_dump`, `pg_restore`, PostgreSQL licence, about 15 MB)
  in the image. Proven format, exact restore.
- **B:** our own export and import in .NET. No new tool, but a lot more code that must restore every table
  exactly, and every future migration has to keep it right.

## Tests
- Backend: the archive format (manifest, checksums, encryption, refused when tampered or from a newer version),
  the job, the schedule and retention, authorisation (installation administrators only), audit entries.
- Frontend: the Backups page and the restore steps, in both languages.
- Deployment (full run): fresh install with data → Back up now → download → wipe → restore in the wizard →
  sign in, data and pictures are there, the audit chain is intact.
- Upgrade (release candidates): the previous release with data, upgraded to the current image.

## Not in this item
- Restoring over an install that is in use (use a fresh install; the scripts can do it with `--yes`).
- Other storage than this server and SFTP.

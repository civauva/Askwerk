<!-- SPDX-License-Identifier: Apache-2.0 -->
# Backups

*Deutsch: [backups.de.md](backups.de.md)*

A backup holds this whole Askwerk: organisations, people, surveys, answers, files and settings. Installation
administrators open **This Askwerk → Backups** to make backups, set a schedule and choose where they go.

## Back up now
<!-- go: installation.backups -->

Choose **Back up now**. The list follows the backup until it is done; then **Download** in its row saves a copy on
your computer. Only one backup runs at a time.

## Set a schedule
<!-- go: installation.backups -->

1. Under **Schedule**, choose **Daily** or **Weekly**. For weekly backups, choose the day.
2. Set the time and how many backups to keep, from 1 to 365.
3. Choose **Save**.

When there are more backups than you keep, the oldest are deleted. The line at the top says when the next backup runs.

## Where backups go
<!-- go: installation.backups -->

Under **Where**, choose **On this server** or **SFTP server**.

- **On this server**: a backup is lost together with the server. Download it, or choose an SFTP server.
- **SFTP server**: enter **User**, **Server**, **Port**, **Password or key** and **Folder**. **Test connection** checks
  that Askwerk can sign in and write to the folder.

## The backup password
<!-- go: installation.backups -->

The **Backup password** is recommended. It encrypts every backup and needs at least 8 characters. Without it a backup
cannot be restored, so keep it somewhere other than this server.

Without a password, a backup holds the key to your stored secrets unencrypted; keep it as safe as the data.
**Remove password** makes backups from then on unencrypted.

## Restore a backup
<!-- go: installation.backups -->

A backup is restored into a new, empty Askwerk, when it is set up:

1. Start Askwerk with the same data key (`ASKWERK_DATA_KEY`) the backup was made with.
2. On the first screen, choose **Restore a backup**.
3. Choose the backup file. If it is encrypted, enter its password and choose **Check**.
4. Choose **Restore**. Askwerk restarts with the restored data, and you sign in.

A backup from a newer Askwerk version is refused; update Askwerk first.

## When a backup fails
<!-- go: installation.backups -->

The backup's row shows **Failed** and the reason, and the administrators get an email. **Try again** starts a new
backup. Downloads, deletions and every backup are recorded in the audit log.

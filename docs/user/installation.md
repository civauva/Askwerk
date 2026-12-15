<!-- SPDX-License-Identifier: Apache-2.0 -->
# This Askwerk

*Deutsch: [installation.de.md](installation.de.md)*

Whoever runs Askwerk looks after it as a whole: its organisations, its administrators, its settings, backups and
health. Installation administrators find all of that under **This Askwerk** in the sidebar.

## Who looks after this Askwerk?
<!-- go: installation.administrators -->

Installation administrators. They see every organisation on this Askwerk and the installation's settings, and they
find **This Askwerk** in the sidebar. The first one is created when Askwerk is set up.

Owners and admins of an organisation look after their own organisation only.

## Add an administrator
<!-- go: installation.administrators -->

1. Open **This Askwerk → Administrators**.
2. Enter the email of an existing account and choose **Add**.

If there is no account with that email, the person has to join an organisation first. **Remove** at the end of a row
takes the role away; the person keeps their account and their organisations. The last administrator always stays.

## Create an organisation
<!-- go: installation.organisations -->

1. Open **This Askwerk → Organisations** and choose **New organisation**.
2. Enter the **Name**. The **Short name** follows it; you can change it.
3. Enter the **First owner's email** and choose **Create**.

An existing account becomes the owner at once. Anyone else gets an invitation by email; when email is not set up,
Askwerk shows a link to send the owner yourself.

## Suspend or delete an organisation
<!-- go: installation.organisations -->

The buttons at the end of an organisation's row:

- **Suspend** marks it **Suspended**; **Resume** makes it **Active** again.
- **Delete…** closes it: its members can no longer work in it. Its data is removed after 30 days; until then
  **Restore** brings it back.
- **Remove data…** on a deleted organisation removes everything now. Type its short name to confirm. This cannot be
  undone; backups made before today still hold the data until they expire.

## Partners and their customers
<!-- go: installation.organisations -->

A partner is an organisation that looks after other organisations, its customers. Turn on **Partner** in an
organisation's row to make it one. Then **Supported by** chooses the partner for each other organisation, or **None**.
A partner with customers stays a partner until its partnerships end.

## Set up email
<!-- go: installation -->

Askwerk sends invitations, reminders and sign-in codes by email. Without a mail server, invitations are links to pass
on.

1. Open **This Askwerk → Installation**.
2. Under **Email**, enter **Server**, **Port**, **User**, **Password** and **Sender**.
3. Choose **Send a test email** to try the settings, then **Save**.

Askwerk sends only to servers that offer STARTTLS. **Send without encryption** is only for a mail relay inside your own
network.

## Why can't I change a setting?
<!-- go: installation -->

A setting marked **Set in configuration** is fixed in the installation's configuration, for example in its environment
variables. Change it there. The **Address** cannot be changed here at all: sign-in
and survey links use it, and changing it would break them.

## What does the installation's audit log record?
<!-- go: installation.audit -->

**This Askwerk → Audit log** records everything about this Askwerk as a whole: setup, organisations, administrators,
settings, backups and sign-ins. Who did it, when, and what changed. Entries are never changed or deleted. What happens
inside an organisation is in that organisation's own audit log.

## Check that the log is intact
<!-- go: installation.audit -->

Every entry is chained to the one before it, so a change made directly in the database shows. Askwerk checks the chain
every night. **Verify now** checks it at once and shows **Intact** or **Broken**.

If the log is broken, a banner names the first changed entry and the people responsible are emailed. Export the log
then and keep a backup from before the change.

## Export the audit log
<!-- go: installation.audit -->

Set the search and the filters, then choose **Export**:

- **CSV** for Excel, with the entries shown.
- **JSON** with every change and the hashes.

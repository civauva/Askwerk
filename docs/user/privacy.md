<!-- SPDX-License-Identifier: Apache-2.0 -->
# Privacy

*Deutsch: [privacy.de.md](privacy.de.md)*

Data protection law asks three things of an organisation that collects answers: keep them only as long as needed,
erase one person's data when they ask, and run a survey anonymously when that is promised. Askwerk does each where
people already look.

## Keep responses
<!-- go: organisation -->

Owners open **Administration → Organisation → Privacy** and choose how long responses are kept: **as long as the
survey exists** (the default), **6 months**, **1 year**, **2 years** or **3 years**, counted from when a response was
finished. Every night, older responses are deleted with their answers and uploaded files.

Choosing a shorter time first says what goes the next night, for example *Delete 132 responses tonight?*, and deletes
nothing until it is confirmed. A longer time saves at once. Admins see the period; only owners change it.

The audit log is not affected: it keeps every entry, including one per night that says how many responses were
deleted.

![Keep responses](images/privacy-retention.png)

## Erase a person

When someone asks to be forgotten, owners and admins open **Contacts → Erase a person…** and enter the person's email
address or External ID. Askwerk lists what it holds about them: the contact, each survey with their responses and
files, and their invitations. One red button names what goes, for example **Erase 2 responses and the contact**.

- Responses are found by the personal link, by the email address or External ID your app passed on, and through the
  contact.
- **Also remove them from Contacts and from the people of every survey** (on by default) removes the contact and the
  invitations too; without it only the responses go.
- Anonymous responses cannot be found and stay.
- Backups made before today still hold the data until they are replaced.
- The audit log records that a person's data was erased and how much, never who it was.

![Erase a person](images/privacy-erase.png)

## Anonymous responses

In a survey's **Settings → Privacy**, **Anonymous responses** makes Askwerk keep no link between a response and a
person:

- no link to the invited person, no External ID or email address from your app, no IP address or browser;
- results show the response as anonymous, and answers cannot be sent to a person through a bridge;
- the welcome page says the survey is anonymous.

For people you invite, Askwerk only notes that they answered, so reminders stop and their link cannot answer twice.
If the survey asks for an email address or a phone number, Settings names that question: people may still be
recognisable by it.

The switch locks with the first response, so a survey cannot become identifiable after people answered it as
anonymous. To change it, duplicate the survey.

![Anonymous responses](images/privacy-anonymous.png)

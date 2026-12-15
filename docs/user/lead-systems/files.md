<!-- SPDX-License-Identifier: Apache-2.0 -->
# File deliveries

*Deutsch: [files.de.md](files.de.md) · Back to [Connecting your lead system](README.md)*

Askwerk makes the files and delivers them, or fetches lists of people, on a schedule. Nothing is installed at your
side; your lead system reads and writes files as it does today.

## When to use them

Use file deliveries when your lead system can import and export **CSV or Excel files**, usually from a folder on an
SFTP server, and has no API Askwerk could call. If it has an API, the [API way](../../api/connect-a-crm.md) is faster:
answers arrive within seconds instead of on a schedule.

| Kind | What Askwerk does | Typical use |
|---|---|---|
| **Answers** | writes the answers completed since the last delivery as CSV or Excel | every morning, the answers go to the fundraising office's import folder |
| **Personal links** | writes a ZIP with a list of each person's link and one QR code per person | the print shop merges the links and QR codes into a letter mailing |
| **Fetch people** | reads CSV or Excel lists from an SFTP folder and invites the people in them | the lead system drops a list of donors each evening; Askwerk invites them |

Deliveries go to an **SFTP** folder or an **email** address. Fetching people works from SFTP only.

## Set one up

Owners and admins open **Connections → File deliveries** and choose **+ New file delivery**.

![The form for a new file delivery: what, survey, format, where to, when and a name](images/files-new.png)

1. **What:** Answers, Personal links or Fetch people.
2. **Survey:** the survey whose answers or people it is about.
3. **Format** (answers): Excel or CSV; one row per response or one row per answer; labels, codes or both. Personal
   links: a ZIP with QR codes, or a CSV with the columns you choose (see below).
4. **Deliver to:**
   - **SFTP:** the server's name, the port (usually 22), the user name, the folder, and the password or private key
     (paste the whole key, from `-----BEGIN` to the end). The password or key is stored encrypted and never shown
     again; to change it, type a new one.
   - **Email:** the address. Files over 20 MB need SFTP.
5. **When:**
   - **Every day at** a time, in your installation's time zone.
   - **Every hour**, on the hour.
   - **Soon after something new**: Askwerk looks every 5 minutes and delivers only when there is something new.
6. **Name** it so you recognise it, or keep the suggestion.

Save, then choose **Send a test file now**. A test sends a file as a real run would (for answers: every completed
answer so far) but moves nothing on, so the next real run still delivers everything new. For *Fetch people*, the test
only looks into the folder and lists the files waiting.

![A delivery with its plan, its actions and its activity](images/files-activity.png)

**Run now** runs the delivery at once, as if it were planned. **Pause** stops it until you resume it; **Change** and
**Delete** do what they say.

## What lands where

### Answers

Each run writes the answers **completed since the last run**, so every answer arrives once. A run with nothing new
writes no file and shows *Nothing new*. The file is named after the survey and the time, in your installation's time
zone, for example `spring-donor-survey-20261127-060000.xlsx`.

A CSV with one row per response and labels looks like this; the columns are the survey's variables, as in every
export:

```csv
response_id,status,version,language,started_at,completed_at,duration_seconds,SAT,SOURCE_1,SOURCE_2,SOURCE_OTHER,BEFORE,EMAIL
0199f1c2-0000-7000-8000-0000000000aa,complete,1,en,2026-11-27T08:14:25Z,2026-11-27T08:14:25Z,0,4,,,,Ja,
```

The full example is [examples/answers.csv](examples/answers.csv). CSV files start with a byte order mark, so Excel reads
umlauts correctly.

### Personal links

Each run writes the people **added since the last run** as a ZIP:

- `links.csv` with one line per person: External ID, name, email (empty for people invited by letter), personal link
  and the QR code's file;
- `qr/0001-100200.png` and so on: one QR code per person, carrying their personal link.

```csv
external_id,name,email,link,qr_file
100200,Erika Muster,,https://surveys.example.org/s/kz26b7mq?t=Qm9vR2lYb2xs,qr/0001-100200.png
100201,Jonas Berger,jonas@acme.at,https://surveys.example.org/s/kz26b7mq?t=Qm9vR2lYb2xs,qr/0002-100201.png
```

The full example is [examples/links.csv](examples/links.csv). People without an email address get only their link,
never an email; people come into a survey that way through the API with an External ID and no email, or through
*Fetch people*.

**As a CSV with chosen columns.** Choose **CSV** instead of *ZIP with QR codes* when the list goes to a mailing tool or
back into your lead system. Tick the columns you need, give each the heading the receiver expects, and put them in
order: External ID, first name, last name, name, email, language, personal link, token, and every field that travels
with the people (for example `contact_no`). Under **More** choose the separator (`;` by default, `,` or tab) and
whether the first line holds the headings. The file is UTF-8 and is named like `donor-survey-links-20261209-140500.csv`:

```csv
person_no;contact_no;last;access_code;survey_url
100482;880112;Berger;Qm9vR2lYb2xs;https://surveys.example.org/s/kz26b7mq?t=Qm9vR2lYb2xs
```

### Fetch people

Each run reads the CSV and Excel files lying directly in the folder (at most 20 per run):

- **Columns** are recognised as in the import dialog: an email column, a name (or first and last name), a language,
  and the person's number as External ID (headers such as *External ID*, *Personennummer*, *Personalnummer* or *CRM ID*).
  Birthdate (*Geburtsdatum*, *gebdat*), street, ZIP, city and customer number are read too. Other columns become fields
  for placeholders in messages.
- **LimeSurvey participant lists** work as they are: a header `attribute_3 <kdnr>` counts as `kdnr`, so the name in
  the brackets is the column's name and the field's name.
- **The encoding** may be UTF-8 or Windows-1252 (what Excel on Windows often writes): umlauts and ß come through either
  way.
- **Columns set by hand** win over the guess: when a header is your system's own word, open the delivery, choose
  *Show the columns of a sample file…* under *Columns* and pick what each column is — for example `kdnr` as *Customer
  number*, `briefanrede` as a field named `letter_salutation`, or *Not read*. The sample file only shows the columns:
  nobody is invited and it is not kept. Only what differs from the guess is saved (marked *set*); every other column
  stays a guess, so new columns in later lists are still read. By API, the delivery's `peopleColumns` (`header`,
  `role`, and for a field its `field` name) do the same.
- **A token column** (*Token*, *Link token*, *Access token*) gives a new person the token your system made: their link
  is then `…/s/{code}?t={token}`, the same link your system printed or mailed. A token has 8 to 100 letters, digits,
  `-` and `_`, and is used once per survey; without one, Askwerk makes one. Known people keep the link they have.
- **Each person** is matched by External ID within their customer number, then by email; known people get the new
  details and keep their link. The same External ID under two customer numbers is two people, since many systems
  number people per customer.
  Someone with an External ID and no email is invited by letter: they get a personal link and never an email.
- **Invitation emails** go out only when you ticked *Also send each person an invitation email*.
- **The file** moves to the subfolder `done` afterwards. A file that is not a list of people (no email or External ID
  column) moves to `failed`.

The run's message says how many people came from how many lists, and how many lines could not be read and why.

**Upload a list instead.** A list does not have to come from a folder. Open the delivery and choose *Upload a list…*
(CSV or Excel, at most 10 MB): it is read with the same columns and invited the same way, and it shows in the
activity at once. Under *By API* is the address your system sends its lists to (scope `participants:write`; see
[Lists of people](../../api/people-lists.md)). Without a server, set *Lists come from* to *Upload only*: nothing is
planned and nothing runs on its own. A paused delivery takes no lists.

## When something goes wrong

Every run is listed under **Activity** with what it did. A failed run is tried again at the next planned time; nothing
is lost, because the next run still delivers everything since the last successful one.

| The activity says | What to do |
|---|---|
| The SFTP server could not be reached. | Check the server's name and port, and that the server lets Askwerk's address in. |
| The SFTP server refused the user name, password or key. | Type the password or paste the key again under **Change**. |
| The folder does not exist on the SFTP server. | Create the folder, or correct it under **Change**. |
| The SFTP user may not write to or read from the folder. | Give the user rights on the folder. |
| The SFTP server's key changed since the first connection. | Askwerk remembers the server's key on the first connection and sends nothing to a server with another key. If the server was replaced on purpose, choose **Trust the new key**; otherwise ask your IT, because someone may be pretending to be your server. |
| The file is too large for email (over 20 MB). | Deliver it by SFTP. |
| Email is not set up for this installation. | Ask whoever runs Askwerk to set up email, or deliver by SFTP. |
| Too many rows for Excel; choose CSV. | Choose CSV under **Change**. |
| Nothing new | Nothing to do: there was nothing to deliver. |
| … lines not read (no email or External ID) | Those lines of a list had neither; the rest were invited. |
| … lines not read (token already used in this survey) | Another person of the survey has that token. Give each person their own token. |
| … lines not read (token not 8 to 100 letters, digits, - or _) | Make the token longer, or leave out other characters. |
| … lines not read (no name) | A new person needs a first and last name, or a name. |

## For developers

- The examples on this page come from Askwerk's own tests (`FileDeliveriesApiTests`), so they always show what Askwerk
  really writes.
- File deliveries are set up in the app; the [Public API](../../api/responses.md) offers the same answers for systems
  that prefer to fetch them.

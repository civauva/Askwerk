<!-- SPDX-License-Identifier: Apache-2.0 -->
# Messages

*Deutsch: [messages.de.md](messages.de.md)*

Askwerk sends three emails: the **Invitation**, the **Reminder** for people who have not answered, and the **Thank
you** after an answer. Until you change a text, Askwerk's own text is used. You write them in **Library → Messages**.

## Placeholders
<!-- go: messages -->

A placeholder is filled in for each person when the email goes out. Click one under **Placeholders (click to add)** to
add it at the end of the text.

- `{name}`: the person's name. `{link}`: their link to the survey.
- `{survey}`: the survey's title. `{organisation}`: your organisation's name.
- `{deadline}`: the date to answer by. `{duration}`: about how many minutes the survey takes.

Under **About the person** are placeholders such as `{first_name}` or `{external_id}`; they stay empty for a person
without that detail. When a placeholder is unknown, Askwerk names it, and the text is not saved until it is fixed.

## Send a test
<!-- go: messages -->

1. Choose the message on the left and its **Language**.
2. Under **Preview with**, pick the survey to show.
3. Click **Send test to me**.

The email goes to your own address, with your name in place of the person's. If email is not set up yet, Askwerk says
so; an owner sets it up in the instance settings.

## Answer the first question in the email
<!-- go: messages -->

**Invitation** and **Reminder** have the switch **Answer the first question in the email**. With it on, the email shows
the survey's first question, so people can answer it right in the email. It is on for invitations until you change it.

Askwerk leaves the question out when it asks for a file, or when people must agree to the survey's privacy notice
first.

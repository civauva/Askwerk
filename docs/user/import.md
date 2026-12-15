<!-- SPDX-License-Identifier: Apache-2.0 -->
# Import a survey from LimeSurvey or Qualtrics

*Deutsch: [import.de.md](import.de.md)*

A survey made in LimeSurvey or Qualtrics comes into Askwerk as a draft. You get its pages, questions, answer options,
languages, welcome and thank-you texts, and the simple conditions. Answers and participants do not come along.

## Export the survey

- **LimeSurvey 3 or newer:** open the survey, then **Display/Export → Survey structure (.lss)**.
- **Qualtrics:** open the survey, then **Tools → Import/Export → Export survey**. You get a `.qsf` file.

A file can be up to 10 MB. A survey export is usually much smaller, so a bigger file is probably the answers.

## Import it

1. In **Surveys**, choose **New survey**, then **From a file**.
2. Drop the file into the box or choose it. Askwerk reads it and shows what it found, for example *LimeSurvey 6 · 4
   pages · 23 questions · German, English*. Three numbers follow: questions **taken over as they were**,
   **simplified** and **left out**. Each simplified or left-out question gets one line that says what happened.
3. The title comes from the file. Change it if you like: only you and your colleagues see it. The languages also come
   from the file.
4. Choose **Create**. The survey opens in the designer as a draft. Nothing is published.

![New survey from a file](images/import-file.png)

If the file cannot be read, nothing is created and the box says why:

| Message | What to do |
|---|---|
| This is not a survey export. | Export the survey itself (see above), not its answers or a report. |
| The file is damaged. | Export it again; the file stopped before its end. |
| The file is bigger than 10 MB. | Check that it is the survey, not its answers. |
| This LimeSurvey export is too old. | Open it in LimeSurvey 3 or newer and export it again. |
| No questions in this file. | The survey in it is empty. |

## Check what changed

At the top of the designer, a note lists the things to check, for example *Imported from LimeSurvey: 4 things to
check*. A code in the list jumps to its question. The note stays for everyone until someone chooses **Done, close**.

![The note in the designer](images/import-note.png)

What is taken over as it was:

- pages (LimeSurvey groups, Qualtrics blocks and page breaks), with their titles;
- single and multiple choice, dropdown, yes/no, short and long text, number, date, matrix, ranking, NPS, slider, text
  blocks and file uploads;
- whether an answer is required, random order, and an "Other" option with its text field;
- texts in every language of the file; formatting becomes plain text;
- conditions that compare one earlier question with a value, joined by *and* or by *or*. These become **Show when**.

What is simplified, each with its line:

- question codes that Askwerk does not allow (for example `2nd` becomes `Q2ND`);
- an array with two scales keeps its first scale; an array by column becomes a matrix with rows and columns swapped;
- comment fields beside choices are left out;
- a question with several fields (for example several numbers or a form) becomes one question per field;
- a condition Askwerk cannot read: the question shows always, so set **Show when** again;
- placeholders in texts (for example `{TOKEN:FIRSTNAME}`) stay as plain text, and pictures in texts are left out.

What is left out, each with its line: equations, language switches, arrays of numbers or texts, question types
Askwerk does not have, and from Qualtrics also embedded data, randomizers, branches and quotas.

## Who can import

Owners, admins and editors. Each import is in the audit log, with the file name and the three numbers.

# AWK-123 Import surveys from LimeSurvey and Qualtrics (gap plan E5): outline

Status: waiting for the owner's approval, together with wireframe W67 (`w67-import.html` / `.png`).

## Why
People who already have surveys in LimeSurvey or Qualtrics should not have to type them again. Both tools export
a survey as one file: LimeSurvey as `.lss` (XML) and Qualtrics as `.qsf` (JSON). Askwerk reads that file, makes a
new draft survey from it, and says plainly what it could not carry over.

## What people get
1. **New survey → Start with: "From a file"** (a fourth choice next to Blank, From a survey kit and From a sample).
   The person drops or picks one `.lss` or `.qsf` file (at most 10 MB). Askwerk reads it right away and shows:
   - what it found: the title, which tool and version, pages, questions and languages;
   - three counts: **taken over as they were**, **simplified** and **left out**, with one line per question
     for the last two (for example "Q7 Array (5 point): became a matrix with a 1–5 scale");
   - the title (prefilled from the file, can be changed); the languages come from the file.
   Create makes the draft survey and opens it in the designer. Nothing is published.
2. **In the designer: "Imported from LimeSurvey: 4 things to check"**, a note above the first page with the same
   lines. Each line jumps to its question. The note stays until someone closes it, for every editor of the survey.
3. **Errors in plain words:** not a LimeSurvey or Qualtrics survey export, a file that is damaged, too big, or a
   format version that is too old. Nothing is created then.
4. **Audit log:** "Imported a survey from LimeSurvey" with the file name and the counts.

## What is taken over
| In the file | In Askwerk |
|---|---|
| Groups (LimeSurvey), blocks and page breaks (Qualtrics) | Pages with their titles |
| Question code (LimeSurvey title, Qualtrics DataExportTag) | The question's variable |
| Question text, help text, mandatory or force response | Text, help, Required |
| Single choice: list (radio), 5-point choice, gender; MC single answer | Single choice; "Other" becomes Other |
| Dropdown (LimeSurvey `!`, Qualtrics DL) | Dropdown |
| Multiple choice (LimeSurvey `M`, Qualtrics MC multiple answer) | Multiple choice |
| Yes/no | Yes/no |
| Short, long and huge text; Qualtrics TE | Short text / long text; email validation becomes the email format |
| Numerical input | Number |
| Date/time | Date (date, date-time or time) |
| Arrays and Qualtrics matrix (Likert, single answer) | Matrix with the same rows and columns |
| Ranking (LimeSurvey `R`, Qualtrics RO) | Ranking |
| Text display, Qualtrics DB | Text block |
| NPS (Qualtrics NPS) | NPS |
| Slider (Qualtrics) | Slider |
| File upload | File upload |
| All languages of the survey | The same languages; the base language becomes the default |
| Welcome and end text (LimeSurvey), end of survey message (Qualtrics) | Welcome page text, end page text |
| Simple conditions: "show if Q1 is A1", "is one of", "answered", numbers at least/at most | Show when on the question |
| Option order random | Random order |

## What is simplified (with a line in the report)
- Array types that ask two things (dual scale, numbers, texts): one matrix with the first scale; or left out
  when that would change the meaning.
- Multiple choice with comments: multiple choice; the comments are left out.
- Multiple short text and multiple numerical: one question per sub-question.
- Conditions that combine and/or in more than one level, or compare with other answers: the question keeps
  showing always, and the line says which condition to set again.
- HTML in texts: kept as plain text with line breaks; pictures inside texts are left out.

## What is left out (with a line in the report)
Equations and hidden calculations, quotas, assessments, piping (`{Q1}` stays as text and is marked), JavaScript,
themes and looks, participants, tokens and answers, randomised blocks, embedded data, Qualtrics heat maps,
hot spots, graphic sliders, signatures and drill-downs.

## Not in E5
- Importing answers or participants: only the survey definition.
- Askwerk's own JSON and a CSV/Excel question list (that is B3; it will use the same "From a file" choice and
  the same report).
- Exporting to LimeSurvey or Qualtrics.
- Importing through the Public API.

## Anti-goals
- A file that runs anything: no scripts, no outside requests, no pictures fetched from the file's links.
  The XML reader has DTDs and external entities switched off.
- A half-made survey: either the draft is created with its report, or nothing.

## Dependencies
None. .NET's own XML and JSON readers read both formats.

## Work (estimates, agent time)
- Outline and wireframe W67 approved: 30 min
- LimeSurvey reader (3.x and 4–6 formats) with tests from sample files: 120 min
- Qualtrics reader with tests from sample files: 90 min
- Import endpoint, report, audit, the designer note: 60 min
- New survey → From a file, the report in the dialog (tests first): 45 min
- Docs EN/DE, CHANGELOG, full run, local commit: 30 min

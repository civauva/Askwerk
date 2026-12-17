<!-- SPDX-License-Identifier: Apache-2.0 -->
# What you know about the people

*Deutsch: [person-fields.de.md](person-fields.de.md)*

The people of a survey bring what you already know about them: their details, such as first name and city, and the
fields that came from your system when you added or imported them, such as a member number or a region. A survey can
use any of them, in four ways. Askwerk always offers the fields: pick one from a list, with examples from your
people. You never type a field's name.

Fields work with personal links. Each person's link loads only that person's values, and only for the fields this
survey uses. Anonymous links load none: texts show what you set for people without the field, and nothing ties a
response to a person.

## Examples of what you can do

- Greet people by name: *Dear {first name}, thank you for your support in {year}.*
- Ask only the members of one branch: show a page *only when Mannr is 611*.
- Skip what you know: *Your phone number* starts with the number on file; the person corrects it if it changed.
- Read the results by group: add **Mannr** as a column and filter to *Mannr is 611*.

## Use a field in a text
<!-- go: survey.questions -->

1. Choose a question, or a page title, the welcome or the thank-you text.
2. **Insert field** beside the text lists the fields: **About the person** first, then **From your system**, each with
   an example value and how many people have it. Type to search.
3. Pick a field. It shows in the text as a pill.
4. Click the pill to set **When it is empty**: what people without the field, and anonymous links, read instead.

Below the question, **Preview as** shows the text as one of your people reads it; **‹** and **›** step to the next
person.

![A field in a question's text](images/person-fields-texts.png)

## Show a question only for some people
<!-- go: survey.questions -->

1. Choose a question or a page, and open **More settings**.
2. Under **Logic**, set **Show this question** to **Only when …**.
3. The first list offers the questions before it and the person's fields. Pick a field, for example **Mannr**.
4. Choose how to compare: **is**, **is not**, **is one of**, **is empty** or **is not empty**; numbers also offer
   **is at least**, **is at most** and **is between**.
5. The value list shows the values your people have, with how many have each. Pick one or type one.

People's fields are known from the start, so a rule on a field also works on the first page.

![A rule on a person's field](images/person-fields-logic.png)

## Start an answer with what you know
<!-- go: survey.questions -->

1. Choose a question and open **More settings**.
2. **Starts with** lists the fields that suit the question: a choice starts with the option whose code or label
   matches the value, a number with a number, a date with a date, a text with any field.
3. Choose what the person sees:
   - **Can change it**: the answer is filled in and says *From your details. Change it if it is no longer right.*
   - **Does not see it**: the question is skipped and the value is kept as the answer. People without the value are
     still asked.

The question shows **Starts with Telefonnummer** in the survey, so you see at a glance where an answer comes from.

![A starting answer from a field](images/person-fields-start.png)

## In results and exports
<!-- go: survey.results -->

Under **Responses**:

- **Columns** lists the questions and the person's fields with checkboxes. The fields the survey uses are on; a
  **Person** column with the name goes with them.
- **Filter** offers the same fields with the values your people have. *Mannr is 611 ✕* shows the filter; **✕**
  removes it.
- A starting answer the person changed is shaded and says what it was, for example *✎ was 0650/2101713*.

**Export** offers **Include the person's fields**. Each field becomes a column named `p_` and the field, for example
`p_mannr`, and each starting answer the person could change gets a column that says whether it was changed, for
example `Q7_changed` with 1 for changed and 0 for kept. This works for CSV, Excel, SPSS, Stata and JSON. With a field filter on, the export takes only the responses it shows.

![Fields as columns and filters](images/person-fields-results.png)

## Good to know

- Only people who may see participants see the example values in the lists.
- A field that none of your people has yet is not offered; import or add the people first.
- Publishing checks that every starting answer names a field and suits its question.

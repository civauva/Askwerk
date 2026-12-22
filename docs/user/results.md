<!-- SPDX-License-Identifier: Apache-2.0 -->
# Results

*Deutsch: [results.de.md](results.de.md)*

**Results** shows what respondents answered: an **Overview** with a card per question, every single response under
**Responses**, and exports.

## Filter the results
<!-- go: survey.results -->

Above the results:

- **Status** shows **All** responses, only **Complete** ones or only **Partial** ones.
- **Time** limits them to **Today**, the **Last 7 days** or the **Last 30 days**.
- **Version** shows the responses to one published version; it appears once there are several.

An export takes the responses as filtered.

## Read single responses
<!-- go: survey.results -->

1. Choose **Responses** beside **Overview**.
2. **Search answers** finds responses by what was answered.
3. Click a row to open the response. **‹** and **›** step to the previous and the next one. Each question shows its answer under it; a question left open says *Not answered*.

### See a response as the person saw it

In the open response, **Answers | As they saw it** switches between the list of answers and the survey's own pages: in its look, in the language the person answered in, in the version they answered, their answers chosen. Nothing can be clicked or changed.

- Each page says when the person saved it (*seen 13:37*). Older responses show their pages without times.
- A starting answer the person changed says what it was (*✎ was Graz Center*).
- A page the logic skipped is one grey line saying why. A partial response ends with *Stopped here*.
- **Full size** (the icon at the top, beside **‹ › ✕**) opens it wide over the list, page by page: the pages on the left with their times, **‹** and **›** to step, **Computer | Phone** for the size. **✕** or Escape goes back.
- Askwerk keeps your choice for the next response, in this browser.

### Sort, group and choose columns

- Click a column's name to sort by it: first the highest (or newest, Z–A), then the lowest. Responses without an answer come last.
- **Group: None ▾** groups the responses by status, the day, week or month they started, language, a choice or scale question, or a field of the person. Each group shows how many responses it has and the average of every number column (*ø 4.3*). Click a group to open or close it; a group shows its first 20, **Show all** the rest. The export and the overview are not grouped.
- **Columns ▾** finds a column, shows or hides it (**Show all**, **Hide all**) and moves it by dragging **⋮⋮** (or Alt+↑ and Alt+↓). **Started** always shows.
- Drag a column's edge to widen it; a double-click on the edge takes it back.
- Askwerk keeps the sort, the group, the columns and their widths for you in this survey, in this browser. **Reset** in **Columns** goes back to the start.

## Export responses
<!-- go: survey.results -->

1. Choose **Export** at the top. It shows once the survey has responses.
2. Choose a format: **Excel (.xlsx)**, **CSV**, **SPSS (.csv + .sps)**, **Stata (.csv + .do)** or **Askwerk JSON**.
3. Choose **Export**.

For Excel and CSV, **More** sets the layout and whether answers come as labels, codes or both. You can close the
dialog while the file is prepared: **Export ready** says when it can be downloaded. The file is kept for a while, then
deleted, and every download is in the audit log.

## Why are there no results?
<!-- go: survey.results -->

Results appear once the survey is published; until then the page says **Not published**. A published survey without
answers shows its link, ready to copy and share.

# AWK-101 Privacy notice — design

Status: approved by the owner on 2026-11-25, with the mockup next to this file (privacy-notice.html / .png).

## Why
Organisations in the EU must tell respondents, before they answer, what happens with their data (GDPR / DSGVO Art. 13), and for some surveys they need the respondent's agreement — either to take part at all, or to use the email address and phone number given in the survey for later contact (e.g. a fundraiser's donor communication). Today an author can only approximate this with a text block and a one-option "I agree" switch; nothing guarantees that contact data is not stored without agreement, and every author has to write the legal text from scratch.

## Goals
- A question type **Privacy notice** (DE **Datenschutzhinweis**) that sits at the very beginning of a survey.
- A ready-made notice text in English and German, with the organisation-specific parts as **visible placeholders** the author must replace.
- One setting decides how the survey behaves:
  - **Information only** — the notice; nothing to tick.
  - **Must agree** — an "I agree" switch; without it the respondent cannot take part, and nothing of theirs is stored.
  - **May agree to contact** — an "I agree" switch; without it the survey goes on, but the contact questions are not shown and nothing is stored for them.
- The server enforces the behaviour; Results, the export and the PDF show it.

## Non-goals
- Legal advice or a legally checked text: the template is a starting point the organisation adapts.
- More than one notice per survey, several purposes to agree to separately, or a double opt-in by email.
- Cookie banners, consent records outside the survey's own answers, or changing what Participants stores from invitations (the invitation's address belongs to the organisation's own list).
- Using the notice's answer in logic conditions (the "contact" mode already covers what is needed).

## Anti-goals (a failure even if it "works")
- An answer to a contact question stored for someone who did not agree in "May agree to contact".
- Anything stored for someone who did not agree in "Must agree".
- A survey published with a placeholder still in the notice.
- An organisation name or link of a real organisation in the template.

## Approaches (chosen: 1)
1. **A real question type** (chosen by the owner). New type in the shared schema; runner, designer, server checks, Results, export and PDF know it. The server enforces agreement. Costs the most code; the only way to guarantee "no contact data without agreement".
2. A preset of existing parts (text block + one-option switch + skip rules). Quick, but an author can break the rules unnoticed, the server does not know it is about privacy, and "only first" cannot be guaranteed. Rejected for that reason.
3. A survey-level setting instead of a question. Ruled out by the owner: it is a question type.

## What was decided with the owner
- It is its own question type with the three modes as its setting; the survey behaves by the mode.
- Placeholders are visible and must be replaced; the whole thing is internationalised (EN + DE template, placeholders in each language).
- "May agree to contact": the contact questions are by default every **Email** and **Phone** question (short text with format email / phone); the author can tick further questions in the setting. Without agreement those questions are not shown and nothing is stored for them.
- The approach: a real question type.

## The question type
Schema (`packages/schema/src/definition.ts`), additive:
- `QuestionType` gains `"privacy"`.
- `Question.text` is the notice's heading ("Information on data protection" / "Informationen zum Datenschutz").
- New `Question.notice?: TranslatedText` — the notice itself (several paragraphs; links written as plain URLs are shown as links).
- New `Question.privacy?: { mode: "inform" | "required" | "contact"; agree?: TranslatedText; contact?: readonly string[] }` — the mode; the switch's label (default "I agree" / "Ich stimme zu"); for "contact", the ids of questions the author ticked **in addition** to the Email and Phone questions.
- `required` is true for "required", false otherwise (the switch is optional in "contact").
- The stored answer is the option code `agreed` when the switch is on; no answer when off; "inform" stores nothing.

Checks (designer `definition-checks.ts` and server `DefinitionChecks.cs`, same codes):
- `privacy-not-first` — a privacy notice must be the first question of the first page (the welcome page may come before it).
- `privacy-twice` — at most one per survey.
- `privacy-placeholder` — the notice (in any of the survey's languages) still contains one of the template's placeholders; blocks publishing, like other errors. Detection is by the exact placeholder strings of the template (all languages), not by any square brackets, so an organisation may use brackets in its own text.
- `privacy-contact-unknown` — a ticked contact question no longer exists (it is then ignored, warning only).
- Missing translation of the notice in a survey language: the existing translation check.

## The template (shipped in the schema package, EN and DE)
German (from the owner's text, organisation-specific parts replaced):

> **Informationen zum Datenschutz**
> Da uns Ihre Meinung wichtig ist, werden wir die Antworten auf dem Fragebogen speichern, um in Zukunft noch besser und gezielter über unsere Themen berichten zu können. Die Bekanntgabe der E-Mail-Adresse und der Telefonnummer dient [Zweck der Kontaktdaten, z. B. der künftigen Spendenkommunikation]. Gemäß Artikel 15 DSGVO haben Sie das Recht, Auskunft über die zu Ihrer Person gespeicherten persönlichen Daten zu erhalten und jederzeit gemäß Artikel 16 ff. DSGVO die Berichtigung, Löschung und Sperrung einzelner personenbezogener Daten zu verlangen. Informationen zum Datenschutz: [Link zur Datenschutzerklärung]. Sie können diese auch gerne schriftlich bei [Organisation] anfordern und jederzeit der Verwendung Ihrer Daten widersprechen. Für Ihre Datenschutzbegehren bitten wir Sie, [Link zum Datenschutz-Webservice] zu nützen – eine postalische oder elektronische Nachricht ist aber genauso möglich.

English (a faithful translation of the German, accepted by the owner):

> **Information on data protection**
> Because your opinion matters to us, we will store your answers to this questionnaire so that we can report on our topics even better and more specifically in future. The email address and phone number you give are used for [purpose of the contact data, e.g. future donor communication]. Under Article 15 GDPR you have the right to information about the personal data stored about you, and under Articles 16 ff. GDPR you may at any time request the correction, deletion and blocking of individual personal data. Information on data protection: [Link to the privacy policy]. You may also request it in writing from [Organisation] and object to the use of your data at any time. For data protection requests please use [Link to the data protection web service] – a letter or an email is just as fine.

Placeholders: `[Organisation]`, `[Link zur Datenschutzerklärung]` / `[Link to the privacy policy]`, `[Link zum Datenschutz-Webservice]` / `[Link to the data protection web service]`, `[Zweck der Kontaktdaten, z. B. …]` / `[purpose of the contact data, e.g. …]`. In "Information only" and "Must agree" the purpose sentence still fits ("are used for …"); the author edits it like the rest. Survey languages without a template get an empty notice (and the translation check says so).

## For the author (designer)
- "Privacy notice" in the question-type menu (all add paths). Added, it goes to the first place of page 1 whatever was selected, with the template in each survey language that has one. Changing an existing question's type to it is not offered.
- On the canvas: a card showing the heading, the notice (wrapping) with placeholders highlighted (a tinted chip), the switch when the mode has one, and a short line naming the mode.
- Inspector: heading, notice (multi-line), "What the respondent does" (three choices with one line each), the switch label, and for "May agree to contact" the list of contact questions: Email and Phone questions shown ticked and greyed ("always"), every other later question as a checkbox.
- A placeholder left shows as a problem in the inspector at once (as with other setting problems) and in the publish checks with a jump to it.
- The notice cannot be moved below another question (drag and Alt+arrow refuse, with the reason).

## For the respondent (runner)
- The notice is the first thing after the welcome page (classic: at the top of page 1; one-at-a-time: its own step).
- **Information only**: heading and notice; Next as usual.
- **Must agree**: heading, notice, "I agree" switch (the existing consent switch look). Next without the switch → a closing screen: "Without your agreement we can't take your answers. Thank you for your time." (DE "Ohne Ihre Zustimmung können wir Ihre Antworten nicht aufnehmen. Danke für Ihre Zeit."), with a "Back" to change one's mind. Choosing the closing screen discards the started response.
- **May agree to contact**: heading, notice, switch. Without it the contact questions are not shown (as if hidden by logic); with it they show. Going back and switching it off removes the contact answers on the next save.
- Accessibility: the switch is a labelled checkbox; the closing screen moves the focus to its heading (as other page changes now do).
- Counting (welcome facts, publish dialog): the notice is not a question (like text blocks).

## Server (enforced)
- `AnswerRules.CheckPage`: "required" without `agreed` → `privacy-required` (the runner never sends that page; the check guards the API).
- Routing / visibility (`SurveyLogic`): in "contact" mode without `agreed`, the contact questions count as hidden; saving drops (does not store) answers to hidden questions, as it does for logic-hidden ones — the builder checks that this already holds and makes it hold.
- Declining in "required" before agreeing: nothing to discard (no response exists yet, see the calls below). Withdrawing later: a run endpoint deletes the caller's own response (resume token) and its answers; the event is logged as a count, no personal data.
- The Public API's definition schema gains the type (additive); the contract snapshot, app-client and SDKs are regenerated in the same change; `docs/api` mentions the type.

## Calls made after the builder check (marked as mine; the owner may overrule)
- **No response before agreement in "Must agree".** The runner shows the notice before it starts a response (Start is called only when the notice is agreed); someone who leaves at the notice leaves nothing behind, not even an empty partial row or a participant link. Declining therefore needs no discard endpoint — nothing exists yet. For personal links the participant's "opened" state may still be recorded (that is the organisation's own invitation list, as before).
- **Answer in the email.** In "Must agree" the clickable answers in the invitation are not offered (the designer greys the setting with the reason; the server refuses an answer with Start for such a survey). In "May agree to contact" they stay, unless the email's question is a contact question (then they are not offered).
- **Taking agreement back** (confirmed by the owner): "Must agree" — switching it off after later pages were saved asks "Withdraw your agreement? Your answers will be deleted." and, confirmed, deletes the response and ends with the closing screen. "May agree to contact" — switching it off removes the contact questions' answers on the whole route at the next save (only contact questions; other logic-hidden answers keep today's behaviour).
- **Sign-in handover identity** (a host app passing who the respondent is) is the host's own data, like the invitation address: unchanged by the notice.

## Results, export, PDF
- Results overview: a card for the notice — "Agreed N · Not agreed M" (contact mode), "Agreed N" (required; those who declined are not stored), nothing for "inform" (the card says "Shown to everyone").
- Responses table and detail: "Privacy: agreed" / "not agreed".
- Export (CSV/Excel/SPSS): one column with the question's variable, 1 = agreed, empty = not; the codebook names the type and the mode.
- PDF: the heading, the notice, and a printed tick box "I agree" for "required" and "contact"; placeholders print as they are (the PDF is a working copy).

## Constraints
- Two product languages; every new string EN + DE. No real organisation names. No new dependency.
- The runner's size budget (it is at 118 of 120 kB gzipped): the notice reuses the text-block and consent-switch code.
- Published versions are immutable; changing the mode takes effect with the next version.

## Left to the builder
- Field and code names inside the limits above; the exact storage of `agreed` (an option code on the answer row).
- Where the template lives in the schema package and how placeholders are highlighted.
- Whether discarding a declined response deletes the row or marks it and a job deletes it — as long as nothing personal remains.

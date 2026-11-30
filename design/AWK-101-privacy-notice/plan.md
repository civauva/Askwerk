# Privacy notice (AWK-101) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A question type "Privacy notice" (DE "Datenschutzhinweis"), first on page 1, with a ready-made EN/DE template whose placeholders block publishing, and three modes — Information only, Must agree, May agree to contact — enforced on the server and shown in Results, export and PDF.

**Architecture:** The type lives in the shared schema (TS) and the domain model (C#), with the same check codes on both sides. The server decides what is stored (agreement required, contact questions hidden without agreement); the runner mirrors it for the respondent. The template and its placeholders live in one JSON file in the schema package, read by the TS code and cross-checked by a C# test.

**Tech Stack:** .NET 10 / EF Core / PostgreSQL; React/TypeScript (designer, runner), Vitest, xUnit, Playwright e2e.

**Spec:** `design/AWK-101-privacy-notice/design.md` (approved 2026-11-25) with the mockup `privacy-notice.html` / `.png`.

## Global Constraints
- Every user-facing string in EN and DE; no real organisation names or links anywhere (template, tests, fixtures).
- No new dependency (npm or NuGet).
- Runner bundle ≤ 120 kB gzipped (it is at ~118 kB): reuse the text-block and consent-switch code.
- Check codes, identical in TS and C#: `privacy-not-first`, `privacy-twice`, `privacy-placeholder` (error, blocks publishing), `privacy-contact-unknown` (warning). Answer problem code: `privacy-required`.
- The stored answer is option code `agreed`; "inform" stores nothing.
- Published versions are immutable; the App API and Public API definition schemas change additively; regenerate the contract snapshot, app-client and SDKs in the same commit (`ASKWERK_UPDATE_SNAPSHOTS=1 dotnet test Askwerk.Tests.Api --filter PublicApiContractTests`, then `corepack pnpm run generate` in `src/frontend/packages/app-client`, then `node src/sdks/generate.mjs`).
- Commits: `#AWK-101: <type>(<scope>): <summary>`, identity `Dražan Kosić <34009017+civauva@users.noreply.github.com>`, no attribution lines.
- Pure TDD per `agents/testing.md`: each step's test fails first.

## Review Focus
1. **Required contact question without agreement** (contact mode): the respondent must still be able to finish — a hidden contact question never blocks Next or Complete. → Task 3 test `Complete_ContactModeWithoutAgreement_IgnoresRequiredContactQuestion`; Task 4 test "contact mode: a required email question hidden without agreement doesn't block Weiter".
2. **Language switch on the notice page** (EN ↔ DE mid-page): the switch state and the shown notice follow; nothing is lost. → Task 4 test "switching language keeps the agreement".
3. **Coming back** (resume token / personal link on another device) to a must-agree survey that was agreed: the notice shows agreed, no second agreement asked, no new response. → Task 3 test `Start_MustAgree_ResumedResponse_KeepsAgreement`.
4. **One-at-a-time layout**: the notice is its own step, and the progress count excludes hidden contact questions. → Task 4 test "one-at-a-time: the notice is step 1; hidden contact questions are not counted".
5. **Notice removed in a later version**: responses of the old version keep their Privacy column in Results/export; the new version has none. → Task 6 test `Export_OldVersionWithNotice_KeepsPrivacyColumn`.

---

### Task 1: Schema — type, template, placeholders, checks (TS)

**Files:**
- Modify: `src/frontend/packages/schema/src/definition.ts` (QuestionType, Question)
- Create: `src/frontend/packages/schema/src/privacy-template.json`, `src/frontend/packages/schema/src/privacy.ts`
- Modify: `src/frontend/packages/schema/src/definition-checks.ts`, `src/frontend/packages/schema/src/counts.ts`, `src/frontend/packages/schema/src/index.ts`
- Test: `src/frontend/packages/schema/src/privacy.test.ts`, `definition-checks.test.ts`, `counts.test.ts`

**Interfaces:**
- Produces:
  - `QuestionType` gains `"privacy"`; `Question.notice?: TranslatedText`; `Question.privacy?: PrivacySettings`
  - `type PrivacyMode = "inform" | "required" | "contact"`; `interface PrivacySettings { readonly mode: PrivacyMode; readonly agree?: TranslatedText; readonly contact?: readonly string[] }`
  - `privacy-template.json`: `{ "en": { "heading": string, "notice": string, "agree": string, "placeholders": string[] }, "de": { … } }` — texts exactly as in the design doc (EN and DE), `agree` "I agree" / "Ich stimme zu".
  - `privacyTemplate(language: LanguageCode): { heading: string; notice: string; agree: string } | null`
  - `privacyPlaceholders: readonly string[]` (all languages' placeholders)
  - `newPrivacyNotice(id: string, variable: string, languages: readonly LanguageCode[]): Question` — mode "inform", required false, heading/notice/agree from the template for each language that has one (others left empty, so the translation check names them)
  - `contactQuestionIds(definition: SurveyDefinition, notice: Question): readonly string[]` — every short-text with format email/phone after the notice, plus `notice.privacy.contact` ids that exist.
  - `privacyNoticeOf(definition: SurveyDefinition): Question | undefined`

- [ ] **Step 1: Write the failing tests** — `privacy.test.ts`: `privacyTemplate("de").notice` contains `[Organisation]` and "Artikel 15 DSGVO"; `privacyTemplate("fr")` is null; `newPrivacyNotice("p","PRIVACY",["en","de"])` has type privacy, mode inform, `text.de === "Informationen zum Datenschutz"`; `contactQuestionIds` returns the email and phone ids plus a ticked id and drops an unknown id. `definition-checks.test.ts`: notice second on page 1 → `privacy-not-first`; on page 2 → `privacy-not-first`; two notices → `privacy-twice`; notice text with `[Link to the privacy policy]` in en → `privacy-placeholder` (error); own text `[siehe unten]` → no finding; contact id that doesn't exist → `privacy-contact-unknown` (warning). `counts.test.ts`: a survey of notice + 2 questions counts 2 questions.
- [ ] **Step 2: Run** `corepack pnpm exec vitest run` in `src/frontend/packages/schema` — expected: the new tests FAIL.
- [ ] **Step 3: Implement** the types, the JSON (import with `import template from "./privacy-template.json"`), the functions above, the four checks in `definition-checks.ts` (placeholder detection by `privacyPlaceholders` substrings in `notice` and `text` per survey language), and "privacy is not a question" in `counts.ts`; export from `index.ts`.
- [ ] **Step 4: Run** the schema tests and `corepack pnpm -r --filter "./frontend/**" exec tsc --noEmit` — PASS (other packages may need a `case "privacy"` where a switch is exhaustive; add `never`-safe handling that treats it like `text-block` until Tasks 4–6).
- [ ] **Step 5: Commit** `#AWK-101: feat(schema): the privacy notice type, its template and checks`

### Task 2: Domain — type, checks, answer rule, contact visibility (C#)

**Files:**
- Modify: `src/backend/Askwerk.Domain/Surveys/SurveyDefinition.cs` (QuestionType.Privacy, `Notice`, `Privacy` on Question)
- Create: `src/backend/Askwerk.Domain/Surveys/PrivacyNotice.cs`
- Modify: `DefinitionChecks.cs`, `AnswerRules.cs`, `SurveyLogic.cs`, `SurveyFronts`-style counting in `src/backend/Askwerk.Api/App/Surveys/SurveyFronts.cs` (privacy is not a question)
- Test: `src/backend/Askwerk.Tests.Domain/Surveys/PrivacyNoticeTests.cs`, existing `DefinitionChecksTests`, `AnswerRulesTests`, `SurveyLogicTests`

**Interfaces:**
- Consumes: the JSON from Task 1 (C# keeps its own placeholder list; a test reads `src/frontend/packages/schema/src/privacy-template.json` from the repo and asserts equality).
- Produces:
  - `enum QuestionType { …, Privacy }` serialised as `"privacy"`; `record PrivacySettings(PrivacyMode Mode, TranslatedText? Agree = null, IReadOnlyList<string>? Contact = null)`; `enum PrivacyMode { Inform, Required, Contact }` (`"inform" | "required" | "contact"`)
  - `static class PrivacyNotice { IReadOnlyList<string> Placeholders; Question? Of(SurveyDefinition d); bool Agreed(Question notice, IReadOnlyDictionary<string, AnswerValue> answers); IReadOnlySet<string> ContactQuestionIds(SurveyDefinition d, Question notice) }`
  - `AnswerRules.CheckPage` returns `privacy-required` for a required notice without `agreed`; an answer other than option `agreed` → `invalid-option`.
  - `SurveyLogic.Route` treats contact questions as not shown when the notice is in Contact mode and not agreed.

- [ ] **Step 1: Write the failing tests** — `PrivacyNoticeTests`: placeholders equal the JSON's; `ContactQuestionIds` = email + phone + ticked; `Agreed` true only for option `agreed`. `DefinitionChecksTests`: the four codes as in Task 1 (same fixtures). `AnswerRulesTests`: required notice without answer → `privacy-required`; with `agreed` → none; inform notice with an answer → ignored. `SurveyLogicTests`: contact mode not agreed → route lacks the email question; agreed → contains it; required/inform modes → unchanged.
- [ ] **Step 2: Run** `dotnet test Askwerk.slnx --filter "FullyQualifiedName~Askwerk.Tests.Domain"` from `src/` — new tests FAIL.
- [ ] **Step 3: Implement** the model, `PrivacyNotice`, the checks (same codes and severities as TS), the answer rule and the routing; counting excludes privacy.
- [ ] **Step 4: Run** the domain tests — PASS.
- [ ] **Step 5: Commit** `#AWK-101: feat(domain): the privacy notice on the server, its checks and who sees contact questions`

### Task 3: Run API — no response before agreement, withdrawal, contact answers, email answers

**Files:**
- Modify: `src/backend/Askwerk.Api/App/Run/RunController.cs` (Start `POST response`, `PUT response/pages/{pageId}`, `POST response/complete`; new `DELETE response`)
- Modify: `src/backend/Askwerk.Api/App/Messages/MessageComposer.cs` (answer in email), `src/backend/Askwerk.Api/App/Messages/MessagesController.cs` (refuse turning it on for a must-agree survey: 409 `answer-in-email-privacy`)
- Modify: contract snapshot, `src/frontend/packages/app-client` (`openapi.json`, `schema.ts`, `run.ts` gains `withdraw(surveyId): Promise<void>`), SDKs, `docs/api` (definition schema: the privacy type)
- Test: `src/backend/Askwerk.Tests.Api/RunnerApiTests.cs`, `PrivacyRunApiTests.cs` (new), `InvitationsApiTests.cs`, `MessagesApiTests.cs`, `PublicApiContractTests`

**Interfaces:**
- Consumes: Task 2's `PrivacyNotice`.
- Produces:
  - `POST run/{id}/response` for a must-agree survey: requires `answers` to contain the notice with `agreed` (else 400 `privacy-required`); any other answer in `answers` for such a survey → 400 `answer-in-email-privacy`. With agreement it creates the response and stores the notice's answer.
  - `PUT response/pages/{pageId}`: after storing, deletes stored answers of contact questions when the notice (contact mode) is not agreed — across all pages, contact questions only.
  - `DELETE run/{id}/response` (resume token or `?t=`): deletes the caller's own response and its answers; 204; 404 when none; logs `run.response-withdrawn` as a count (no ids beyond survey).
  - `MessageComposer`: no answer-in-email for must-agree surveys, nor when the first answerable question is a contact question in contact mode.

- [ ] **Step 1: Write the failing tests** (`PrivacyRunApiTests`): `Start_MustAgree_WithoutAgreement_Is400AndStoresNothing` (no response row exists after); `Start_MustAgree_WithAgreement_CreatesResponseWithAgreed`; `Start_MustAgree_ResumedResponse_KeepsAgreement` (Review Focus 3); `Start_MustAgree_WithEmailAnswer_Is400`; `SavePage_ContactNotAgreed_StoresNoContactAnswers`; `SavePage_ContactAgreedThenWithdrawn_RemovesContactAnswersOnLaterPages`; `Complete_ContactModeWithoutAgreement_IgnoresRequiredContactQuestion` (Review Focus 1); `Withdraw_DeletesOwnResponse_204`, `Withdraw_OtherSurveysResponse_404`. `InvitationsApiTests`: must-agree invitation has no clickable answers; contact-mode invitation whose first question is an email question has none. `MessagesApiTests`: turning answer-in-email on for a must-agree survey → 409.
- [ ] **Step 2: Run** `dotnet test Askwerk.slnx --filter "FullyQualifiedName~PrivacyRunApiTests|FullyQualifiedName~InvitationsApiTests|FullyQualifiedName~MessagesApiTests"` — FAIL.
- [ ] **Step 3: Implement** the endpoint changes and the new DELETE; then update the contract snapshot, regenerate app-client and SDKs, add `withdraw` to `run.ts`, and one paragraph on the privacy type in `docs/api` (where the definition's question types are listed).
- [ ] **Step 4: Run** the same filter plus `PublicApiContractTests` and the app-client tests — PASS.
- [ ] **Step 5: Commit** `#AWK-101: feat(run): nothing stored before agreement, contact answers only with it, withdrawal`

### Task 4: Runner — the notice, the closing screen, withdrawal, hidden contact questions

**Files:**
- Modify: `src/frontend/apps/runner/src/QuestionField.tsx` (render privacy: heading, notice paragraphs with URLs as links, switch reusing the consent switch markup), `Runner.tsx` (start flow, closing screen, withdraw confirm, focus), `check.ts` (privacy-required), `messages.ts` (EN/DE), `runner.css` (only what the notice needs)
- Test: `src/frontend/apps/runner/src/Privacy.test.tsx` (new), `check.test.ts`

**Interfaces:**
- Consumes: Task 1's `privacyNoticeOf`, `contactQuestionIds`; Task 3's `start(surveyId, language, answers)` semantics and `withdraw(surveyId)`.
- Produces (texts, exact):
  - closing screen heading EN "Thank you for your time" / DE "Danke für Ihre Zeit"; text EN "Without your agreement we can't take your answers. Nothing was stored." / DE "Ohne Ihre Zustimmung können wir Ihre Antworten nicht aufnehmen. Es wurde nichts gespeichert."; button "‹ Back" / "‹ Zurück".
  - withdraw confirm EN "Withdraw your agreement? Your answers will be deleted." / DE "Zustimmung zurückziehen? Ihre Antworten werden gelöscht."; buttons "Withdraw" / "Zurückziehen", "Keep" / "Behalten".

- [ ] **Step 1: Write the failing tests** (`Privacy.test.tsx`, with the runner's fake client): inform — notice shown, Weiter calls start with no answers; required — Weiter without switch shows the closing screen and **start is never called**, Zurück returns to the notice; with switch → start called with `{ [noticeId]: { option: "agreed" } }`; required + agreed + later page saved, switch off → confirm, Zurückziehen calls `withdraw` and shows the closing screen; contact — email question hidden until the switch is on; "a required email question hidden without agreement doesn't block Weiter" (Review Focus 1); "switching language keeps the agreement" (Review Focus 2); "one-at-a-time: the notice is step 1; hidden contact questions are not counted" (Review Focus 4); focus moves to the closing screen's heading; URLs in the notice are links with `rel="noopener"`. `check.test.ts`: required notice unset → `privacy-required`.
- [ ] **Step 2: Run** `corepack pnpm exec vitest run` in `src/frontend/apps/runner` — FAIL.
- [ ] **Step 3: Implement**; the runner defers `start` for a must-agree survey until the notice page's Weiter with agreement (the welcome page's Start goes to the notice without a server call).
- [ ] **Step 4: Run** the runner tests and its size budget script (as in `package.json`) — PASS, ≤ 120 kB.
- [ ] **Step 5: Commit** `#AWK-101: feat(runner): the privacy notice, the closing screen and withdrawal`

### Task 5: Designer — add it, edit it, guard it

**Files:**
- Modify: `src/frontend/apps/designer/src/designer/TypeMenu.tsx` (entry "Privacy notice" / "Datenschutzhinweis" with a lock icon), `state.ts` (add → first on page 1 via `newPrivacyNotice`; refuse moving it below another question or another question above it, with reason; no type change to/from privacy), `Canvas.tsx` (card per mockup: tag "PRIVACY NOTICE · ALWAYS FIRST", heading, wrapping notice with placeholders as `<mark class="designer-ph">`, switch when mode ≠ inform, mode line), `Inspector.tsx` (Heading, Notice multi-line, "What the respondent does" three choices with the mockup's one-liners, Switch label, Contact questions list: email/phone ticked and disabled "always (Email)/(Phone)", others as checkboxes; problems shown at once), `logicModel.ts` (the notice is not offered in conditions), `messages.ts` (EN/DE), `designer.css`; Messages page: the answer-in-email switch disabled with reason for a must-agree survey (`src/frontend/apps/designer/src/messages/MessagesPage.tsx`).
- Test: `src/frontend/apps/designer/src/designer/Privacy.test.tsx` (new), `state.test.ts`

**Interfaces:**
- Consumes: Task 1's `newPrivacyNotice`, `contactQuestionIds`, checks.
- Produces: state actions `addPrivacyNotice`, `setPrivacyMode(questionId, mode)`, `setPrivacyContact(questionId, ids)`.

- [ ] **Step 1: Write the failing tests**: adding from the type menu with Q3 selected puts the notice first on page 1 with the DE and EN templates; a second add is not offered; Alt+ArrowDown on the notice is refused with the reason; the canvas marks 4 placeholders; the inspector shows "4 placeholders left in English…" and choosing "May agree to contact" lists email/phone as always-ticked; ticking Q4 stores it in `privacy.contact`; publish checks list `privacy-placeholder` with a jump to the notice; the notice is absent from the logic condition picker; Messages: answer-in-email switch disabled for a must-agree survey.
- [ ] **Step 2: Run** `corepack pnpm exec vitest run src/designer src/messages` in `src/frontend/apps/designer` — FAIL.
- [ ] **Step 3: Implement** per the mockup (`design/AWK-101-privacy-notice/privacy-notice.png`, section 1 and 3).
- [ ] **Step 4: Run** the designer tests and typecheck — PASS; compare the canvas and inspector side by side with the mockup on a built image and list every deviation (owner rule: the mockup is the spec).
- [ ] **Step 5: Commit** `#AWK-101: feat(designer): add, edit and guard the privacy notice`

### Task 6: Results, export, PDF

**Files:**
- Modify: `src/backend/Askwerk.Api/App/Results/ResultsController.cs` (overview card data: agreed / not agreed counts per mode), `PersonAnswers.cs` ("Privacy: agreed / not agreed"), `src/backend/Askwerk.Domain/Surveys/Codebook.cs` + the CSV/Excel/SPSS writers (one column, variable, 1 = agreed, empty otherwise; codebook names type and mode), `src/backend/Askwerk.Infrastructure/Pdf/SurveyPdf.cs` (heading, notice, printed tick box for required/contact), `src/frontend/apps/designer/src/results/ResultsPage.tsx` + `messages.ts` (card texts: "Agreed", "Not agreed", "Shown to everyone"; DE "Zugestimmt", "Nicht zugestimmt", "Allen gezeigt").
- Test: `ResultsApiTests.cs`, `ExportApiTests.cs`, `SurveyPdfApiTests.cs`, `ResultsPage.test.tsx`

**Interfaces:**
- Consumes: Task 2's model, Task 3's stored `agreed`.

- [ ] **Step 1: Write the failing tests**: results card counts for contact mode (2 agreed, 1 not) and inform ("shown to everyone", no counts); export column `PRIVACY` = 1 / empty; `Export_OldVersionWithNotice_KeepsPrivacyColumn` (Review Focus 5); PDF text contains the heading, the notice and a tick-box line "I agree" for required, none for inform; ResultsPage renders the card texts in EN and DE.
- [ ] **Step 2: Run** `dotnet test Askwerk.slnx --filter "FullyQualifiedName~ResultsApiTests|FullyQualifiedName~ExportApiTests|FullyQualifiedName~SurveyPdfApiTests"` and the designer results tests — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same — PASS.
- [ ] **Step 5: Commit** `#AWK-101: feat(results): agreement in Results, the export and the PDF`

### Task 7: End-to-end and the full run

**Files:**
- Create: `src/e2e/tests/privacy.spec.ts`

- [ ] **Step 1: Write the e2e test** (desktop-en and phone-de projects): an editor adds the notice, sees "4 placeholders left", publishing is blocked; replaces the placeholders, chooses "May agree to contact", publishes; a respondent answers without agreeing — the email question is not shown, the response completes; a second respondent agrees and gives an email; Results shows Agreed 1 · Not agreed 1 and the email only for the second. Then the same survey switched to "Must agree" (new version): declining shows the closing screen and Results gains no response.
- [ ] **Step 2: Run** the full suites: backend `dotnet test Askwerk.slnx` (from `src/`), frontend `corepack pnpm -r --no-bail --filter "./frontend/**" run test`, e2e `ASKWERK_IMAGE=… ASKWERK_SKIP_BUILD=1 ASKWERK_E2E_DOCKER=1 ASKWERK_E2E_PORT=18097 ../../bin/test-e2e.sh` from `src/e2e` on a fresh image without a version (`docker build -f src/Dockerfile -t askwerk:awk101 .`) — all PASS.
- [ ] **Step 3: Commit** `#AWK-101: test(e2e): the privacy notice from adding it to Results`

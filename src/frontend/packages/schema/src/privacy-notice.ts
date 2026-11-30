// SPDX-License-Identifier: Apache-2.0
// Finding a survey's privacy notice and its contact questions (AWK-101). Kept apart from the template (privacy.ts), so
// the logic and the runner use these without loading the template's texts.
import type { Question, SurveyDefinition } from "./definition";

/** The option code of the answer when the respondent switches "I agree" on. */
export const privacyAgreedCode = "agreed";

/** The privacy notice of a survey, if it has one (the first, when it has more than one). */
export function privacyNoticeOf(definition: Pick<SurveyDefinition, "pages">): Question | undefined {
  return definition.pages.flatMap((page) => page.questions).find((question) => question.type === "privacy");
}

/** Whether the respondent switched the notice's "I agree" on. */
export function privacyAgreed(notice: Question, answers: Readonly<Record<string, { readonly option?: string } | undefined>>): boolean {
  return answers[notice.id]?.option === privacyAgreedCode;
}

/** The questions only asked of those who agree to be contacted: every email and phone question after the notice, and the ticked ones after it; none when the notice is not in the survey. */
export function contactQuestionIds(definition: Pick<SurveyDefinition, "pages">, notice: Question): readonly string[] {
  const all = definition.pages.flatMap((page) => page.questions);
  const at = all.findIndex((question) => question.id === notice.id);

  if (at < 0) {
    return [];
  }

  const later = all.slice(at + 1);
  const ticked = new Set(notice.privacy?.contact ?? []);

  return later.filter((question) => (question.type === "short-text" && (question.format === "email" || question.format === "phone")) || ticked.has(question.id)).map((question) => question.id);
}

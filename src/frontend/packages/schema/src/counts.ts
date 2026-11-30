// SPDX-License-Identifier: Apache-2.0
import type { Question, SurveyDefinition } from "./definition";

/**
 * The questions of a survey, counted the same everywhere (AWK-100): the publish dialog, the welcome page, the
 * invitation and Results. Text blocks, pictures and the privacy notice are not questions; questions shown only by logic are.
 */
export function surveyQuestions(definition: Pick<SurveyDefinition, "pages">): Question[] {
  return definition.pages.flatMap((page) => page.questions).filter((question) => question.type !== "text-block" && question.type !== "image" && question.type !== "privacy");
}

/** About how long a survey takes: 0.3 minutes a question, half a minute rounded up, at least one (as the server counts). */
export function surveyMinutes(questions: number): number {
  return Math.max(1, Math.floor((questions * 3 + 5) / 10));
}

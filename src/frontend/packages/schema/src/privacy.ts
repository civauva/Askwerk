// SPDX-License-Identifier: Apache-2.0
// The privacy notice question (AWK-101): its template per language; finding the notice and its contact questions is in privacy-notice.ts.
import type { LanguageCode, Question, TranslatedText } from "./definition";
import template from "./privacy-template.json";

export * from "./privacy-notice";

interface PrivacyTemplateText {
  readonly heading: string;
  readonly notice: string;
  readonly agree: string;
  readonly placeholders: readonly string[];
}

const templates: Readonly<Record<string, PrivacyTemplateText | undefined>> = template;

/** Every placeholder the templates leave for the author to fill in, of all languages, e.g. "[Organisation]". Marked pure, so a bundle that does not use it (the runner) leaves the template out. */
export const privacyPlaceholders: readonly string[] = /* @__PURE__ */ placeholdersOf(template);

/** The heading, notice and switch label for a language; null when the language has no template. */
export function privacyTemplate(language: LanguageCode): { heading: string; notice: string; agree: string } | null {
  const text = templates[language];

  return text === undefined ? null : { heading: text.heading, notice: text.notice, agree: text.agree };
}

/** A new notice, "Information only", with the template in each language that has one; other languages stay empty so the translation check names them. */
export function newPrivacyNotice(id: string, variable: string, languages: readonly LanguageCode[]): Question {
  const each = (pick: (text: { heading: string; notice: string; agree: string }) => string): TranslatedText =>
    Object.fromEntries(languages.map((language) => [language, privacyTemplate(language) === null ? "" : pick(privacyTemplate(language)!)]));

  return {
    id,
    variable,
    type: "privacy",
    text: each((text) => text.heading),
    notice: each((text) => text.notice),
    required: false,
    privacy: { mode: "inform", agree: each((text) => text.agree) },
  };
}

function placeholdersOf(texts: Readonly<Record<string, PrivacyTemplateText>>): readonly string[] {
  return [...new Set(Object.values(texts).flatMap((text) => text.placeholders))];
}

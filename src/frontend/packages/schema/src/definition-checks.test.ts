// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import type { Question, SurveyDefinition } from "./definition";
import { newPrivacyNotice } from "./privacy";
import { checkDefinition, variableRenames, type DefinitionIssue, type VariableRename } from "./definition-checks";

interface CorpusCase {
  readonly name: string;
  readonly definition: SurveyDefinition;
  readonly previous?: SurveyDefinition;
  readonly expected: DefinitionIssue[];
  readonly expectedRenames?: VariableRename[];
}

const corpus = Object.values(
  import.meta.glob<CorpusCase>("../tests/corpus/definition-checks/*.json", { eager: true, import: "default" }),
);

describe("checkDefinition (shared golden corpus)", () => {
  it.each(corpus.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    expect(checkDefinition(c.definition, c.previous)).toEqual(c.expected);
  });
});

describe("variableRenames (shared golden corpus)", () => {
  const withPrevious = corpus.filter((c) => c.previous !== undefined);

  it.each(withPrevious.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    expect(variableRenames(c.previous!, c.definition)).toEqual(c.expectedRenames);
  });
});

describe("checkDefinition, the privacy notice (AWK-101)", () => {
  const question = (id: string): Question => ({ id, variable: id.toUpperCase(), type: "rating", text: { en: id }, required: false, scale: { min: 1, max: 5 } });
  const filled = (extra: Partial<Question> = {}): Question => ({
    ...newPrivacyNotice("n", "PRIVACY", ["en"]),
    notice: { en: "We store your answers." },
    ...extra,
  });
  const survey = (...pages: Question[][]): SurveyDefinition => ({
    schemaVersion: 1,
    languages: ["en"],
    defaultLanguage: "en",
    pages: pages.map((questions, index) => ({ id: `p${index + 1}`, questions })),
  });
  const codes = (definition: SurveyDefinition) => checkDefinition(definition).map((issue) => `${issue.code}@${issue.path}`);

  it("accepts a notice as the first question of page 1", () => {
    expect(codes(survey([filled(), question("q1")]))).toEqual([]);
  });

  it("wants the notice first on page 1", () => {
    expect(codes(survey([question("q1"), filled()]))).toEqual(["privacy-not-first@pages/0/questions/1"]);
    expect(codes(survey([question("q1")], [filled()]))).toEqual(["privacy-not-first@pages/1/questions/0"]);
  });

  it("allows one notice only", () => {
    expect(codes(survey([filled(), question("q1"), { ...filled(), id: "n2", variable: "PRIVACY2" }]))).toContain("privacy-twice@pages/0/questions/2");
  });

  it("refuses a placeholder left in the notice, in the heading, in any survey language", () => {
    const issues = checkDefinition({ ...survey([filled({ notice: { en: "See [Link to the privacy policy]." } }), question("q1")]) });

    expect(issues).toContainEqual({ code: "privacy-placeholder", severity: "error", path: "pages/0/questions/0/notice", language: "en" });
    expect(codes(survey([filled({ text: { en: "About [Organisation]" } }), question("q1")]))).toContain("privacy-placeholder@pages/0/questions/0/text");
  });

  it("leaves the author's own square brackets alone", () => {
    expect(codes(survey([filled({ notice: { en: "More information [see below]." } }), question("q1")]))).toEqual([]);
  });

  it("warns about a contact question that does not exist", () => {
    const issues = checkDefinition(survey([filled({ privacy: { mode: "contact", contact: ["gone"] } }), question("q1")]));

    expect(issues).toEqual([{ code: "privacy-contact-unknown", severity: "warning", path: "pages/0/questions/0/privacy/contact/0" }]);
  });
});

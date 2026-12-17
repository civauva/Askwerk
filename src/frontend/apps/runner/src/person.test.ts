// SPDX-License-Identifier: AGPL-3.0-only
import type { SurveyDefinition } from "@askwerk/schema";
import { describe, expect, it } from "vitest";
import { startingAnswers, textOf, withPerson } from "./QuestionField";

const definition: SurveyDefinition = {
  schemaVersion: 1,
  languages: ["en"],
  defaultLanguage: "en",
  pages: [
    {
      id: "p1",
      questions: [
        { id: "q1", variable: "PHONE", type: "short-text", text: { en: "{person:Branrede|Dear donor}, is this your phone?" }, required: false, startsWith: { field: "Telefonnummer" } },
        { id: "q2", variable: "REGION", type: "short-text", text: { en: "Region" }, required: false, startsWith: { field: "Region", hidden: true } },
        { id: "q3", variable: "GIFTS", type: "number", text: { en: "Gifts" }, required: false, startsWith: { field: "Gifts" } },
      ],
    },
  ],
};

describe("person fields in the runner (AWK-132)", () => {
  it("fills texts from the person, and shows the fallback without one", () => {
    const question = definition.pages[0]!.questions[0]!;
    withPerson(definition, { Branrede: "e Frau Kloibhofer" });
    expect(textOf(question.text, "en", definition)).toBe("e Frau Kloibhofer, is this your phone?");
    withPerson(definition, null);
    expect(textOf(question.text, "en", definition)).toBe("Dear donor, is this your phone?");
  });

  it("starts shown questions with the person's values; hidden ones stay with the server", () => {
    expect(startingAnswers(definition, { Telefonnummer: "0650/2101713", Region: "South", Gifts: "12" })).toEqual({ q1: { text: "0650/2101713" }, q3: { number: 12 } });
    expect(startingAnswers(definition, undefined)).toEqual({});
  });
});

// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import type { SurveyDefinition } from "./definition";
import { checkDefinition } from "./definition-checks";
import { fillPerson, personAnswers, personFieldsUsed, personPlaceholder, personTextParts } from "./person-fields";

describe("person fields (AWK-132)", () => {
  it("fills placeholders with the value, the text when empty, or nothing", () => {
    const text = "{person:Branrede|Dear donor}, thank you. {person:City}";
    expect(fillPerson(text, { Branrede: "e Frau Kloibhofer", City: "Graz" })).toBe("e Frau Kloibhofer, thank you. Graz");
    expect(fillPerson(text, { Branrede: " " })).toBe("Dear donor, thank you. ");
    expect(fillPerson(text, undefined)).toBe("Dear donor, thank you. ");
    expect(fillPerson("{name} stays", {})).toBe("{name} stays");
  });

  it("splits a text into plain runs and fields, and writes placeholders back", () => {
    expect(personTextParts("Hi {person:First name|you}!")).toEqual([{ text: "Hi " }, { key: "First name", fallback: "you" }, { text: "!" }]);
    expect(personPlaceholder("Mannr")).toBe("{person:Mannr}");
    expect(personPlaceholder("Branrede", "Dear donor")).toBe("{person:Branrede|Dear donor}");
  });

  it("turns values into logic answers, numbers where they are numbers", () => {
    expect(personAnswers({ Mannr: "611", Branrede: "e Frau K", Empty: "", Share: "2,5" })).toEqual({
      "person:Mannr": { option: "611", text: "611", number: 611 },
      "person:Branrede": { option: "e Frau K", text: "e Frau K" },
      "person:Share": { option: "2,5", text: "2,5", number: 2.5 },
    });
  });

  const definition: SurveyDefinition = {
    schemaVersion: 1,
    languages: ["en"],
    defaultLanguage: "en",
    welcome: { title: { en: "Hello {person:first_name}" } },
    pages: [
      {
        id: "p1",
        showWhen: { match: "all", conditions: [{ question: "person:Mannr", op: "is", value: "611" }] },
        questions: [
          { id: "q1", variable: "PHONE", type: "short-text", text: { en: "{person:Branrede|Hi}, phone?" }, required: false, startsWith: { field: "Telefonnummer" } },
          { id: "q2", variable: "FILE", type: "file", text: { en: "File" }, required: false, startsWith: { field: "" } },
          { id: "q3", variable: "MATRIX", type: "matrix", text: { en: "M" }, required: false, startsWith: { field: "Vbpk" } },
        ],
      },
    ],
  };

  it("lists the fields a survey uses", () => {
    expect(personFieldsUsed(definition)).toEqual(["Branrede", "Mannr", "Telefonnummer", "Vbpk", "first_name"]);
  });

  it("checks starting answers and accepts conditions on fields", () => {
    const codes = checkDefinition(definition).map((issue) => `${issue.code} ${issue.path}`);
    expect(codes).toContain("start-field-missing pages/0/questions/1/startsWith/field");
    expect(codes).toContain("start-type pages/0/questions/2/startsWith");
    expect(codes.some((code) => code.startsWith("logic-"))).toBe(false);
  });
});

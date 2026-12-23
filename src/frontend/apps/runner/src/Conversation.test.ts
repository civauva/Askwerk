// SPDX-License-Identifier: AGPL-3.0-only
import { createTranslator, type Question } from "@askwerk/schema";
import { describe, expect, it } from "vitest";
import { replyText } from "./Conversation";
import { runnerMessages } from "./messages";
import { specimenDefinition } from "./specimen";

const t = createTranslator(runnerMessages, "en");
const survey = specimenDefinition as never;
const question = (id: string) => specimenDefinition.pages[0]!.questions.find((each) => each.id === id) as unknown as Question;

describe("Conversation replies (AWK-143)", () => {
  it("says each answer in a few words, as the respondent's reply", () => {
    expect(replyText(t, survey, "en", question("reason"), { option: "2" })).toBe("Advice");
    expect(replyText(t, survey, "de", question("reason"), { option: "2" })).toBe("Beratung");
    expect(replyText(t, survey, "en", question("heard"), { options: ["1", "3"] })).toBe("Search engine, Social media");
    expect(replyText(t, survey, "en", question("again"), { option: "1" })).toBe("Yes");
    expect(replyText(t, survey, "en", question("recommend"), { number: 9 })).toBe("9");
    expect(replyText(t, survey, "en", question("note"), { text: " Fine. " })).toBe("Fine.");
  });

  it("says when a question was left out or not known", () => {
    expect(replyText(t, survey, "en", question("note"), undefined)).toBe("(skipped)");
    expect(replyText(t, survey, "en", question("reason"), { dontKnow: true })).toBe("Don't know");
  });
});

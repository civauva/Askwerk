// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { surveyMinutes, surveyQuestions } from "./counts";
import type { Question } from "./definition";

const question = (id: string, type: Question["type"], extra: Partial<Question> = {}): Question => ({ id, variable: id.toUpperCase(), type, text: { en: id }, required: false, ...extra });

describe("Counting questions and minutes (AWK-100)", () => {
  it("leaves out text blocks and pictures", () => {
    const pages = [
      { id: "p1", questions: [question("intro", "text-block"), question("q1", "rating"), question("photo", "image")] },
      { id: "p2", questions: [question("q2", "long-text")] },
    ];

    expect(surveyQuestions({ pages }).map((each) => each.id)).toEqual(["q1", "q2"]);
  });

  it("does not count the privacy notice (AWK-101)", () => {
    const pages = [{ id: "p1", questions: [question("notice", "privacy"), question("q1", "rating"), question("q2", "long-text")] }];

    expect(surveyQuestions({ pages }).map((each) => each.id)).toEqual(["q1", "q2"]);
  });

  it("rounds half a minute up, the same as the server, and says at least one minute", () => {
    expect([0, 1, 3, 5, 15, 18, 19].map(surveyMinutes)).toEqual([1, 1, 1, 2, 5, 5, 6]);
  });
});

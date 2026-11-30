// SPDX-License-Identifier: AGPL-3.0-only
import type { Question } from "@askwerk/schema";
import { describe, expect, it } from "vitest";
import { pageProblems } from "./check";

const text = { en: "x" };
const question = (id: string, type: Question["type"], extra: Partial<Question> = {}): Question => ({ id, variable: id.toUpperCase(), type, text, required: false, ...extra });

describe("What the browser knows is wrong on a page (AWK-100)", () => {
  it("names missing required answers and matrix rows, and skips text blocks and optional questions", () => {
    const questions = [
      question("intro", "text-block"),
      question("q1", "rating", { required: true }),
      question("q2", "long-text"),
      question("q3", "matrix", { required: true, options: [{ code: "1", label: text }], rows: [{ code: "R1", label: text }, { code: "R2", label: text }] }),
    ];

    expect(pageProblems(questions, { q3: { rows: { R1: "1" } } })).toEqual({ q1: "required", q3: "rows-missing" });
  });

  it("checks Other's text and the formats of email, phone and web address as the server does", () => {
    const questions = [
      question("q1", "single", { options: [{ code: "1", label: text }], other: { code: "OTHER", label: text, variable: "Q1_OTHER" } }),
      question("q2", "short-text", { format: "email" }),
      question("q3", "short-text", { format: "phone" }),
      question("q4", "short-text", { format: "url" }),
      question("q5", "short-text", { format: "phone" }),
      question("q6", "short-text", { format: "url" }),
    ];

    expect(
      pageProblems(questions, { q1: { option: "OTHER", other: " " }, q2: { text: "not-an-email" }, q3: { text: "12" }, q4: { text: "example" }, q5: { text: "+43 1 234 56 78" }, q6: { text: "example.com/x" } }),
    ).toEqual({ q1: "other-text-missing", q2: "format-email", q3: "format-phone", q4: "format-url" });
  });

  it("takes Don't know as an answer", () => {
    expect(pageProblems([question("q1", "rating", { required: true, dontKnow: true })], { q1: { dontKnow: true } })).toEqual({});
  });
});

describe("The privacy notice on a page (AWK-101)", () => {
  const notice = (mode: "inform" | "required" | "contact") => question("n", "privacy", { privacy: { mode } });

  it("names a must-agree notice without agreement; information only and contact need nothing", () => {
    expect(pageProblems([notice("required")], {})).toEqual({ n: "privacy-required" });
    expect(pageProblems([notice("required")], { n: { option: "agreed" } })).toEqual({});
    expect(pageProblems([notice("inform"), notice("contact")], {})).toEqual({});
  });
});

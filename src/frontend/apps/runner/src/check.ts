// SPDX-License-Identifier: AGPL-3.0-only
import type { AnswerValue } from "@askwerk/app-client";
import { privacyAgreedCode, type Question } from "@askwerk/schema";
import { isAnswered } from "./QuestionField";

/** Longest text answer, as the server allows. */
const maxTextLength = 2000;

// The server's patterns (AnswerRules); the server stays the judge, these only spare a round trip.
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phonePattern = /^\+?[0-9 ()./-]{6,24}$/;
const urlPattern = /^(https?:\/\/)?[^\s/.]+(\.[^\s/.]+)+(\/\S*)?$/i;

/** Problems that mean an answer is not there yet; every other problem means an answer is there but needs fixing. */
export const missingCodes: readonly string[] = ["required", "rows-missing"];

/**
 * What the browser already knows is wrong on a page (AWK-100): required answers missing, rows of a matrix left out,
 * "Other" without its text, a text in the wrong format. Such a page is not sent; the server checks everything else.
 */
export function pageProblems(questions: readonly Question[], values: Readonly<Record<string, AnswerValue>>): Record<string, string> {
  const problems: Record<string, string> = {};

  for (const question of questions) {
    // A must-agree notice without agreement (AWK-101): the runner ends on the closing screen instead of sending the page.
    if (question.type === "privacy" && question.privacy?.mode === "required" && values[question.id]?.option !== privacyAgreedCode) {
      problems[question.id] = "privacy-required";
    }

    if (question.type === "text-block" || question.type === "privacy" || question.type === "image") {
      continue;
    }

    const problem = check(question, values[question.id]);

    if (problem !== undefined) {
      problems[question.id] = problem;
    }
  }

  return problems;
}

function check(question: Question, value: AnswerValue | undefined): string | undefined {
  if (value === undefined || !isAnswered(value)) {
    return question.required ? "required" : undefined;
  }

  if (value.dontKnow === true) {
    return undefined;
  }

  const other = question.other?.code;

  if (other !== undefined && (value.option === other || value.options?.includes(other) === true) && (value.other ?? "").trim() === "") {
    return "other-text-missing";
  }

  if (question.type === "matrix") {
    const rows = question.rows ?? [];

    return question.required && rows.some((row) => value.rows?.[row.code] === undefined) ? "rows-missing" : undefined;
  }

  if (question.type === "short-text" || question.type === "long-text") {
    const text = (value.text ?? "").trim();

    if (text.length > maxTextLength) {
      return "text-too-long";
    }

    switch (question.format) {
      case "email":
        return emailPattern.test(text) ? undefined : "format-email";
      case "phone":
        return phonePattern.test(text) && (text.match(/[0-9]/g)?.length ?? 0) >= 6 ? undefined : "format-phone";
      case "url":
        return urlPattern.test(text) ? undefined : "format-url";
      default:
        return undefined;
    }
  }

  return undefined;
}

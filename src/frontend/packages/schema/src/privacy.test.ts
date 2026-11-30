// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import type { Question, SurveyDefinition } from "./definition";
import { contactQuestionIds, newPrivacyNotice, privacyNoticeOf, privacyPlaceholders, privacyTemplate } from "./privacy";

const question = (id: string, type: Question["type"], extra: Partial<Question> = {}): Question => ({ id, variable: id.toUpperCase(), type, text: { en: id }, required: false, ...extra });

const survey = (...questions: Question[]): SurveyDefinition => ({ schemaVersion: 1, languages: ["en", "de"], defaultLanguage: "en", pages: [{ id: "p1", questions }] });

describe("The privacy notice template (AWK-101)", () => {
  it("has a German text with its placeholders and the GDPR articles", () => {
    const template = privacyTemplate("de");

    expect(template?.notice).toContain("[Organisation]");
    expect(template?.notice).toContain("Artikel 15 DSGVO");
    expect(template?.agree).toBe("Ich stimme zu");
  });

  it("has no text for a language it does not know", () => {
    expect(privacyTemplate("fr")).toBeNull();
  });

  it("lists the placeholders of every language", () => {
    expect(privacyPlaceholders).toContain("[Organisation]");
    expect(privacyPlaceholders).toContain("[Link to the privacy policy]");
    expect(privacyPlaceholders).toContain("[Link zur Datenschutzerklärung]");
  });

  it("makes a new notice that only informs, with the template in each language that has one", () => {
    const notice = newPrivacyNotice("p", "PRIVACY", ["en", "de", "fr"]);

    expect(notice.type).toBe("privacy");
    expect(notice.privacy?.mode).toBe("inform");
    expect(notice.required).toBe(false);
    expect(notice.text.de).toBe("Informationen zum Datenschutz");
    expect(notice.notice?.en).toContain("[Organisation]");
    expect(notice.privacy?.agree?.en).toBe("I agree");
    expect(notice.text.fr).toBe("");
    expect(notice.notice?.fr).toBe("");
  });
});

describe("Finding the notice and its contact questions (AWK-101)", () => {
  it("finds the notice of a survey", () => {
    const notice = newPrivacyNotice("p", "PRIVACY", ["en"]);

    expect(privacyNoticeOf(survey(notice, question("q1", "rating")))).toBe(notice);
    expect(privacyNoticeOf(survey(question("q1", "rating")))).toBeUndefined();
  });

  it("takes the email and phone questions after the notice, the ticked ones, and drops unknown ids", () => {
    const notice = { ...newPrivacyNotice("p", "PRIVACY", ["en"]), privacy: { mode: "contact" as const, contact: ["q-city", "q-gone"] } };
    const definition = survey(
      question("q-before", "short-text", { format: "email" }),
      notice,
      question("q-mail", "short-text", { format: "email" }),
      question("q-phone", "short-text", { format: "phone" }),
      question("q-web", "short-text", { format: "url" }),
      question("q-city", "short-text"),
    );

    expect(contactQuestionIds(definition, notice)).toEqual(["q-mail", "q-phone", "q-city"]);
  });

  it("ignores a ticked id that is the notice itself", () => {
    const notice = { ...newPrivacyNotice("p", "PRIVACY", ["en"]), privacy: { mode: "contact" as const, contact: ["p", "q-city"] } };

    expect(contactQuestionIds(survey(notice, question("q-city", "short-text")), notice)).toEqual(["q-city"]);
  });

  it("has no contact questions for a notice that is not in the survey", () => {
    const notice = { ...newPrivacyNotice("p", "PRIVACY", ["en"]), privacy: { mode: "contact" as const, contact: ["q-city"] } };

    expect(contactQuestionIds(survey(question("q-mail", "short-text", { format: "email" }), question("q-city", "short-text")), notice)).toEqual([]);
  });
});

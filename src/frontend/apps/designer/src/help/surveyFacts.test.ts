// SPDX-License-Identifier: AGPL-3.0-only
import type { SurveySummary } from "@askwerk/app-client";
import { describe, expect, it } from "vitest";
import { surveyHelpFacts } from "./surveyFacts";

const summary: SurveySummary = { id: "s1", title: "Staff survey", status: "published", publishedVersion: 3, hasChanges: false, languages: ["de", "en"], responses: 214, participants: 0 };
const names = { surveys: "Surveys", templates: "Kits", place: "Questions", status: "Published · v3", canEdit: true };

describe("What Help says about an open survey (AWK-128, W72 B)", () => {
  it("says where you are and the survey's state in plain words", () => {
    expect(surveyHelpFacts("en", summary, names)).toEqual({ where: ["Surveys", "Staff survey", "Questions"], state: ["German, English", "214 responses"], next: null, track: { step: 2, version: 3 } });
  });

  it("draws the survey's way: draft, published, collecting, results (W72g)", () => {
    expect(surveyHelpFacts("en", { ...summary, publishedVersion: null, status: "draft", responses: 0 }, names).track).toEqual({ step: 0, version: null });
    expect(surveyHelpFacts("en", { ...summary, responses: 0 }, names)).toMatchObject({ track: { step: 1, version: 3 }, state: ["German, English", "no responses yet"], next: { text: "Next: invite people", go: "survey.share" } });
    expect(surveyHelpFacts("en", { ...summary, status: "closed" }, names).track).toEqual({ step: 3, version: 3 });
  });

  it("names the next step its status gives", () => {
    expect(surveyHelpFacts("en", { ...summary, publishedVersion: null, status: "draft" }, names).next).toMatchObject({ target: "publish", text: "Respondents can answer once you publish the survey." });
    expect(surveyHelpFacts("en", { ...summary, hasChanges: true }, names).next).toMatchObject({ target: "publish", text: "Your changes are not published yet. Respondents still see version 3." });
    expect(surveyHelpFacts("de", { ...summary, status: "closed" }, names).next).toMatchObject({ target: "survey-status", text: "Diese Umfrage ist geschlossen und nimmt keine Antworten mehr an." });
  });

  it("gives no next step to someone who cannot change the survey, nor for a kit", () => {
    expect(surveyHelpFacts("en", { ...summary, hasChanges: true }, { ...names, canEdit: false }).next).toBeUndefined();
    expect(surveyHelpFacts("en", { ...summary, templateId: "t1" }, names)).toEqual({ where: ["Kits", "Staff survey"], state: ["Published · v3", "German, English", "214 responses"], track: null });
  });
});

// SPDX-License-Identifier: AGPL-3.0-only
// The gallery's specimen (AWK-143): one page with the common question kinds, some answered, for the designer's gallery
// to show a look on when the mouse rests on it. /s/specimen?preview&specimen; nothing comes from or goes to the server.
// Loaded only for that address, so no survey carries it.
import { pictureUrl, type Answers, type RunClient, type RunSurvey } from "@askwerk/app-client";

const both = (de: string, en: string) => ({ de, en });
const options = (labels: readonly (readonly [string, string])[]) => labels.map(([de, en], index) => ({ code: String(index + 1), label: both(de, en) }));

export const specimenDefinition = {
  schemaVersion: 1,
  languages: ["de", "en"],
  defaultLanguage: "en",
  layout: "classic",
  welcome: { title: both("Ihre Meinung", "Your opinion"), text: both("Drei Minuten, und Sie helfen uns.", "Three minutes, and you help us.") },
  endPage: { title: both("Danke!", "Thank you!") },
  pages: [
    {
      id: "visit",
      title: both("Ihr Besuch", "Your visit"),
      questions: [
        { id: "satisfied", variable: "SATISFIED", type: "rating", text: both("Wie zufrieden waren Sie insgesamt?", "How satisfied were you overall?"), required: true, scale: { min: 1, max: 5, minLabel: both("Gar nicht", "Not at all"), maxLabel: both("Sehr", "Very") } },
        { id: "reason", variable: "REASON", type: "single", text: both("Was war der Hauptgrund Ihres Besuchs?", "What was the main reason for your visit?"), required: true, options: options([["Einkaufen", "Shopping"], ["Beratung", "Advice"], ["Reparatur oder Umtausch", "Repair or exchange"], ["Einfach stöbern", "Just browsing"]]) },
        { id: "heard", variable: "HEARD", type: "multiple", text: both("Wie haben Sie von uns erfahren?", "How did you hear about us?"), required: false, help: both("Alles Zutreffende wählen.", "Choose all that apply."), options: options([["Suchmaschine", "Search engine"], ["Empfehlung", "Recommendation"], ["Soziale Medien", "Social media"], ["Werbung", "Advertising"]]) },
        { id: "again", variable: "AGAIN", type: "yes-no", text: both("Kommen Sie wieder?", "Will you come back?"), required: false },
        { id: "recommend", variable: "RECOMMEND", type: "nps", text: both("Wie wahrscheinlich empfehlen Sie uns weiter?", "How likely are you to recommend us?"), required: false, scale: { min: 0, max: 10, minLabel: both("Unwahrscheinlich", "Very unlikely"), maxLabel: both("Sehr wahrscheinlich", "Very likely") } },
        { id: "note", variable: "NOTE", type: "long-text", text: both("Möchten Sie uns noch etwas sagen?", "Anything else you'd like to tell us?"), required: false },
      ],
    },
  ],
};

/** Answers already given, so the look shows how a chosen answer looks. */
export const specimenAnswers: Answers = {
  satisfied: { number: 4 },
  reason: { option: "2" },
  heard: { options: ["1", "3"] },
  again: { option: "1" },
  recommend: { number: 9 },
};

export function specimenClient(): RunClient {
  const opened: RunSurvey = {
    survey: { id: "specimen", organisation: "Falke & Co", state: "open", definition: specimenDefinition },
    // Begun with answers: the designer's message then opens the page with them (Runner, askwerk:goto).
    response: { status: "partial", pageId: "visit", language: "en", answers: specimenAnswers },
  };

  return {
    open: <TDefinition>() => Promise.resolve(opened as RunSurvey<TDefinition>),
    start: (_surveyId, language) => Promise.resolve({ status: "partial", pageId: "visit", language, answers: specimenAnswers }),
    savePage: () => Promise.resolve(),
    complete: () => Promise.resolve(),
    withdraw: () => Promise.resolve(),
    assetUrl: (_surveyId, assetId, width) => pictureUrl(assetId, width) ?? `/api/app/assets/${encodeURIComponent(assetId)}${width === undefined ? "" : `?width=${width}`}`,
    uploadFile: () => Promise.reject(new Error("The specimen takes no files.")),
    removeFile: () => Promise.resolve(),
  };
}

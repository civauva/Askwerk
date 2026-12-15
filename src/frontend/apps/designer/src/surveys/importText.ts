// SPDX-License-Identifier: AGPL-3.0-only
import type { SurveyImportLine } from "@askwerk/app-client";
import { createTranslator, type Catalogs, type Locale } from "@askwerk/schema";

/** The sentences of an import from LimeSurvey or Qualtrics (AWK-123, W67): one per line code and per refusal. */
const en = {
  fromFile: "From a file",
  dropHere: "Drop a survey file here",
  chooseFile: "or choose a file",
  fileHint: "A LimeSurvey export (.lss) or a Qualtrics export (.qsf), at most 10 MB. Only the questions come along, no answers.",
  reading: "Reading the file",
  otherFile: "Other file",
  fileMeta: "{source} · {pages} pages · {questions} questions · {languages}",
  fileMetaOnePage: "{source} · 1 page · {questions} questions · {languages}",
  taken: "taken over as they were",
  simplified: "simplified",
  leftOut: "left out",
  lines: "What changed",
  titleHint: "Only you and your colleagues see this name. The languages come from the file.",
  noteHead: "Imported from {source}: {count} things to check",
  noteHeadOne: "Imported from {source}: 1 thing to check",
  noteDone: "Done, close",
  goTo: "Go to {question}",
  survey: "Survey",
  "line.variable-renamed": "Its code {detail} is not allowed in Askwerk; it became {question}.",
  "line.dual-scale-first-scale": "Array (dual scale) became a matrix with its first scale only.",
  "line.comments-left-out": "Choice with comments: the comment fields are left out.",
  "line.array-by-column-turned": "Array by column became a matrix with rows and columns swapped.",
  "line.condition-not-taken": "Its condition could not be taken over; it shows always. Set \"Show when\" again.",
  "line.page-condition-not-taken": "The page \"{detail}\" had a condition that could not be taken over; it shows always.",
  "line.piping-kept-as-text": "Placeholders in its text stay as plain text.",
  "line.picture-left-out": "A picture in its text is left out.",
  "line.split-into-questions": "It became one question per field.",
  "line.equation": "Equation (hidden calculation): Askwerk has no equations.",
  "line.language-switch": "Language switch: Askwerk offers the languages itself.",
  "line.array-numbers-texts": "Array of numbers or texts: Askwerk has no such matrix.",
  "line.type-not-supported": "Its question type {detail} has no match in Askwerk.",
  "line.quotas": "Quotas are left out.",
  "line.embedded-data": "Embedded data fields are left out.",
  "line.randomizer": "A randomizer in the survey flow is left out; the blocks keep their order.",
  "line.branch": "A branch in the survey flow is left out; every block shows.",
  "line.other": "Changed while importing ({code}).",
  "error.not-a-survey-export": "This is not a survey export.",
  "error.not-a-survey-export.text": "Export the survey in LimeSurvey (Display/Export → .lss) or in Qualtrics (Tools → Import/Export → Export survey) and try again.",
  "error.file-damaged": "The file is damaged.",
  "error.file-damaged.text": "It could not be read to the end. Export it again.",
  "error.file-too-large": "The file is bigger than 10 MB.",
  "error.file-too-large.text": "Survey exports are usually much smaller; check that it is the survey, not its answers.",
  "error.too-old": "This LimeSurvey export is too old.",
  "error.too-old.text": "Files from LimeSurvey 3 or newer can be read. Open it in a newer LimeSurvey and export it again.",
  "error.no-questions": "No questions in this file.",
  "error.no-questions.text": "The survey in it is empty.",
  "error.unknown": "The file could not be read.",
  "error.unknown.text": "Something went wrong. Try again.",
} as const;

export type ImportMessageKey = keyof typeof en;

export const importMessages: Catalogs<ImportMessageKey> = {
  en,
  de: {
    fromFile: "Aus einer Datei",
    dropHere: "Umfrage-Datei hier ablegen",
    chooseFile: "oder eine Datei wählen",
    fileHint: "Ein Export aus LimeSurvey (.lss) oder Qualtrics (.qsf), höchstens 10 MB. Nur die Fragen kommen mit, keine Antworten.",
    reading: "Datei wird gelesen",
    otherFile: "Andere Datei",
    fileMeta: "{source} · {pages} Seiten · {questions} Fragen · {languages}",
    fileMetaOnePage: "{source} · 1 Seite · {questions} Fragen · {languages}",
    taken: "unverändert übernommen",
    simplified: "vereinfacht",
    leftOut: "weggelassen",
    lines: "Was sich ändert",
    titleHint: "Nur Sie und Ihre Kolleginnen und Kollegen sehen diesen Namen. Die Sprachen kommen aus der Datei.",
    noteHead: "Aus {source} importiert: {count} Dinge zu prüfen",
    noteHeadOne: "Aus {source} importiert: 1 Ding zu prüfen",
    noteDone: "Erledigt, schließen",
    goTo: "Zu {question}",
    survey: "Umfrage",
    "line.variable-renamed": "Der Code {detail} ist in Askwerk nicht erlaubt; er wurde zu {question}.",
    "line.dual-scale-first-scale": "Array (zwei Skalen) wurde eine Matrix nur mit der ersten Skala.",
    "line.comments-left-out": "Auswahl mit Kommentaren: die Kommentarfelder sind weggelassen.",
    "line.array-by-column-turned": "Array nach Spalten wurde eine Matrix mit vertauschten Zeilen und Spalten.",
    "line.condition-not-taken": "Ihre Bedingung konnte nicht übernommen werden; sie wird immer gezeigt. Setzen Sie „Zeigen, wenn“ neu.",
    "line.page-condition-not-taken": "Die Seite „{detail}“ hatte eine Bedingung, die nicht übernommen werden konnte; sie wird immer gezeigt.",
    "line.piping-kept-as-text": "Platzhalter im Text bleiben als einfacher Text stehen.",
    "line.picture-left-out": "Ein Bild im Text ist weggelassen.",
    "line.split-into-questions": "Sie wurde zu einer Frage je Feld.",
    "line.equation": "Gleichung (versteckte Berechnung): Askwerk hat keine Gleichungen.",
    "line.language-switch": "Sprachwechsel: Askwerk bietet die Sprachen selbst an.",
    "line.array-numbers-texts": "Array mit Zahlen oder Texten: so eine Matrix hat Askwerk nicht.",
    "line.type-not-supported": "Der Fragetyp {detail} hat in Askwerk keine Entsprechung.",
    "line.quotas": "Quoten sind weggelassen.",
    "line.embedded-data": "Eingebettete Datenfelder sind weggelassen.",
    "line.randomizer": "Ein Zufallsblock im Ablauf ist weggelassen; die Blöcke bleiben in ihrer Reihenfolge.",
    "line.branch": "Eine Verzweigung im Ablauf ist weggelassen; alle Blöcke werden gezeigt.",
    "line.other": "Beim Import geändert ({code}).",
    "error.not-a-survey-export": "Das ist kein Umfrage-Export.",
    "error.not-a-survey-export.text": "Exportieren Sie die Umfrage in LimeSurvey (Anzeigen/Exportieren → .lss) oder in Qualtrics (Werkzeuge → Import/Export → Umfrage exportieren) und versuchen Sie es erneut.",
    "error.file-damaged": "Die Datei ist beschädigt.",
    "error.file-damaged.text": "Sie konnte nicht bis zum Ende gelesen werden. Exportieren Sie sie erneut.",
    "error.file-too-large": "Die Datei ist größer als 10 MB.",
    "error.file-too-large.text": "Umfrage-Exporte sind meist viel kleiner; prüfen Sie, ob es die Umfrage ist und nicht ihre Antworten.",
    "error.too-old": "Dieser LimeSurvey-Export ist zu alt.",
    "error.too-old.text": "Dateien ab LimeSurvey 3 können gelesen werden. Öffnen Sie sie in einem neueren LimeSurvey und exportieren Sie sie erneut.",
    "error.no-questions": "Keine Fragen in dieser Datei.",
    "error.no-questions.text": "Die Umfrage darin ist leer.",
    "error.unknown": "Die Datei konnte nicht gelesen werden.",
    "error.unknown.text": "Etwas ist schiefgelaufen. Bitte erneut versuchen.",
  },
};

export const importErrors = ["not-a-survey-export", "file-damaged", "file-too-large", "too-old", "no-questions"] as const;
export type ImportError = (typeof importErrors)[number] | "unknown";

export function importText(locale: Locale) {
  const t = createTranslator(importMessages, locale);

  return {
    t,
    source: (source: string, version = "") => `${source === "qualtrics" ? "Qualtrics" : "LimeSurvey"}${version === "" ? "" : ` ${version}`}`,
    line: (line: SurveyImportLine) => {
      const key = `line.${line.code}` as ImportMessageKey;
      return key in en ? t(key, { detail: line.detail ?? "", question: line.question ?? "" }) : t("line.other", { code: line.code });
    },
    error: (code: ImportError) => ({ title: t(`error.${code}`), text: t(`error.${code}.text`) }),
    languages: (codes: readonly string[]) => {
      const names = new Intl.DisplayNames([locale], { type: "language" });
      return codes.map((code) => names.of(code) ?? code).join(", ");
    },
  };
}

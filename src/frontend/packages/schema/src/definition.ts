// SPDX-License-Identifier: Apache-2.0
// The survey definition: the full schema of one survey version (agents/data-model.md, Survey definition).

/** A language code of a survey, e.g. "de" or "en". Surveys may use more languages than the product UI. */
export type LanguageCode = string;

/** All human-readable text is a translation map, never a plain string (data-model.md, rule 1). */
export type TranslatedText = Readonly<Record<LanguageCode, string>>;

export type QuestionType =
  | "single"
  | "multiple"
  | "dropdown"
  | "yes-no"
  | "slider"
  | "rating"
  | "nps"
  | "short-text"
  | "long-text"
  | "number"
  | "date"
  | "matrix"
  | "ranking"
  | "text-block"
  | "image"
  | "privacy"
  | "file";

/** An uploaded image in a survey (AWK-17, W10 F1): the alt text says what it shows, per language. */
export interface QuestionImage {
  readonly asset: string;
  readonly alt?: TranslatedText;
  /** Image blocks: how wide; full when not given. */
  readonly size?: "full" | "wide" | "half" | "small";
  /** Image blocks: where a narrower image sits; centre when not given. */
  readonly align?: "left" | "centre" | "right";
}

/** The small line icons an option may show (W56, AWK-87); drawn by packages/ui (choiceIcons). */
export const optionIcons = [
  "screen",
  "bank",
  "repeat",
  "star",
  "box",
  "heart",
  "run",
  "walk",
  "cheer",
  "coin",
  "home",
  "people",
  "chat",
  "mail",
  "phone",
  "news",
  "meal",
  "bed",
  "book",
  "gift",
  "clock",
  "calendar",
  "car",
  "leaf",
] as const;

export type OptionIcon = (typeof optionIcons)[number];

export interface AnswerOption {
  readonly code: string;
  readonly label: TranslatedText;
  /** Single and multiple choice: the option as a picture; its label is the alt text (AWK-17, W10 F1). */
  readonly image?: { readonly asset: string };
  /** Choices and ranking (W56): a small line icon beside the label. */
  readonly icon?: OptionIcon;
  /** Choices and ranking (W56): a short note under the label, e.g. "On our website". */
  readonly note?: TranslatedText;
}

/** A key figure on the welcome page (W55): a number that counts up, with its label; a currency or a unit after it. */
export interface WelcomeFigure {
  readonly value: number;
  readonly label: TranslatedText;
  /** A currency code such as "EUR"; the number is then written as money. */
  readonly currency?: string;
  /** A short unit after the number, such as "km". */
  readonly unit?: string;
}

/** What has been raised so far towards a goal (W55): shown as a bar on the welcome page. */
export interface WelcomeGoal {
  readonly raised: number;
  readonly target: number;
  /** A currency code such as "EUR". */
  readonly currency: string;
}

/** The welcome page (W8 rev. 2, W55): title and text, and what the look's welcome style may show besides. */
export interface WelcomePage {
  readonly title?: TranslatedText;
  readonly text?: TranslatedText;
  /** false switches it off and keeps the texts (W9). */
  readonly enabled?: boolean;
  /** A short line above the title, e.g. "For our donors · 2026"; a ticket spreads its parts around " · ". */
  readonly eyebrow?: TranslatedText;
  /** A quote on the picture of a split or cover welcome, and beside the question pages of a split one. */
  readonly quote?: TranslatedText;
  /** A line under the text, e.g. "— Mara and the team". */
  readonly signature?: TranslatedText;
  /** The row of facts (time, number of questions, anonymous) is shown unless this is false. */
  readonly facts?: boolean;
  /** Up to three key figures. */
  readonly figures?: readonly WelcomeFigure[];
  readonly goal?: WelcomeGoal;
}

/** What the respondent does with a privacy notice (AWK-101): reads it, must agree to go on, or may agree to be contacted. */
export type PrivacyMode = "inform" | "required" | "contact";

export interface PrivacySettings {
  readonly mode: PrivacyMode;
  /** The label of the "I agree" switch (modes required and contact). */
  readonly agree?: TranslatedText;
  /** Contact mode: ids of questions asked only of those who agree, besides the email and phone questions. */
  readonly contact?: readonly string[];
}

/** The kinds of files a file upload may take (AWK-102): pictures (JPEG, PNG, WebP, HEIC), PDF, office documents (DOCX, XLSX, PPTX). */
export const fileKinds = ["pictures", "pdf", "office"] as const;

export type FileKind = (typeof fileKinds)[number];

/** How many files a file upload may take (AWK-102). */
export const fileCounts = [1, 2, 3, 5, 10] as const;

/** The largest file a respondent may upload, in bytes (AWK-102); the server enforces it. */
export const fileMaxBytes = 10 * 1024 * 1024;

/** A file upload's settings (AWK-102); pictures and PDF, one file, when not given. */
export interface UploadSettings {
  readonly kinds?: readonly FileKind[];
  readonly count?: number;
}

/** The kinds a file upload takes: its own, or pictures and PDF. */
export const uploadKinds = (question: Pick<Question, "upload">): readonly FileKind[] => question.upload?.kinds ?? ["pictures", "pdf"];

/** How many files a file upload takes: its own count, or one. */
export const uploadCount = (question: Pick<Question, "upload">): number => question.upload?.count ?? 1;

export interface Question {
  readonly id: string;
  readonly variable: string;
  readonly type: QuestionType;
  readonly text: TranslatedText;
  readonly help?: TranslatedText;
  /** Privacy notices: the notice text; the question's text is its heading (AWK-101). */
  readonly notice?: TranslatedText;
  /** Privacy notices: what the respondent does (AWK-101). */
  readonly privacy?: PrivacySettings;
  /** File uploads: which kinds of files and how many (AWK-102). */
  readonly upload?: UploadSettings;
  readonly required: boolean;
  /** A key question (W38): its result shows on the survey's card. Questions with a result only: choices, yes/no, rating, NPS, slider. */
  readonly key?: boolean;
  /** Image blocks: the image; other questions: an image shown with the question (AWK-17, W10 F1). */
  readonly image?: QuestionImage;
  /** Show the options in a random order per respondent. */
  readonly randomize?: boolean;
  /** Offer a "Don't know" answer. */
  readonly dontKnow?: boolean;
  readonly options?: readonly AnswerOption[];
  readonly rows?: readonly AnswerOption[];
  readonly scale?: {
    readonly min: number;
    readonly max: number;
    readonly minLabel?: TranslatedText;
    readonly maxLabel?: TranslatedText;
    /** Slider only: the distance between values; it divides max − min. */
    readonly step?: number;
    /** Slider only: show the value above the handle. */
    readonly showValue?: boolean;
    /** Slider only: how it looks (AWK-141); a filled track when not given. */
    readonly look?: "track" | "ruler" | "bars";
  };
  /** Rating only: how the steps look; the stored value is the same (W7, panel 7). */
  readonly display?: "numbers" | "stars" | "dots" | "faces";
  /** Dropdown only: the order the options are offered in. */
  readonly order?: "entered" | "alphabetical";
  /** Single, multiple and dropdown: an extra last option with a text field; the text goes into its own variable. */
  readonly other?: { readonly code: string; readonly label: TranslatedText; readonly variable: string };
  /** Yes/no: labels and codes; Yes/1 and No/0 when not given. */
  readonly yes?: { readonly code: string; readonly label?: TranslatedText };
  readonly no?: { readonly code: string; readonly label?: TranslatedText };
  /** Short text: the format it is checked against. */
  readonly format?: "email" | "phone" | "url";
  readonly placeholder?: TranslatedText;
  /** Date: what is asked for. earliest and latest are written for the mode ("2026-10-14", "2026-10-14T09:30", "09:30"); dates may also be "today". */
  readonly mode?: "date" | "date-time" | "time";
  readonly earliest?: string;
  readonly latest?: string;
  /** Date-time and time: minutes between the offered times; divides 60. */
  readonly minuteStep?: number;
  /** Shown only when these hold (AWK-31); always when not given. Conditions use earlier questions only. */
  readonly showWhen?: LogicGroup;
  /** Starts with a person's field (AWK-132, W73 C): shown filled in, or kept without asking when hidden and the person has it. */
  readonly startsWith?: StartingAnswer;
}

/** The question types that take a starting answer (AWK-132). */
export const startingAnswerTypes = ["single", "dropdown", "yes-no", "slider", "rating", "nps", "short-text", "long-text", "number", "date"] as const;

/** A question's starting answer from a person's field (AWK-132): the field's key; hidden keeps it without showing the question. */
export interface StartingAnswer {
  readonly field: string;
  readonly hidden?: boolean;
}

/** What a condition says about an earlier answer (AWK-31, W19 E). */
export type LogicOperator =
  | "is"
  | "is-not"
  | "is-one-of"
  | "includes"
  | "includes-any"
  | "includes-none"
  | "at-least"
  | "at-most"
  | "between"
  | "answered"
  | "not-answered";

/**
 * One condition on an earlier question: an option code (value), codes (values), or a number (number, and to for between).
 * A question of "person:Key" tests a person's field instead (AWK-132): its text as the value, its number when it is one.
 */
export interface LogicCondition {
  readonly question: string;
  readonly op: LogicOperator;
  readonly value?: string;
  readonly values?: readonly string[];
  readonly number?: number;
  readonly to?: number;
}

/** Conditions joined by all (and) or any (or); one level, no nesting (owner decision, W19). */
export interface LogicGroup {
  readonly match: "all" | "any";
  readonly conditions: readonly LogicCondition[];
}

/** After a page (W19 B): when the conditions hold (always without when), jump forward to a page or end the survey. */
export interface PageAfter {
  readonly when?: LogicGroup;
  readonly goTo?: string;
  readonly end?: boolean;
}

export interface Page {
  readonly id: string;
  readonly title?: TranslatedText;
  readonly questions: readonly Question[];
  /** Shown only when these hold (AWK-31); always when not given. */
  readonly showWhen?: LogicGroup;
  /** Jump forward or end after this page (AWK-31); the next page when not given. */
  readonly after?: PageAfter;
}

export interface SurveyDefinition {
  readonly schemaVersion: 1;
  readonly languages: readonly LanguageCode[];
  readonly defaultLanguage: LanguageCode;
  readonly pages: readonly Page[];
  readonly endPage?: { readonly text: TranslatedText };
  /** How the runner shows the questions (W8); classic when not given. */
  readonly layout?: "classic" | "one-at-a-time";
  /** The welcome page before the first question (W8 rev. 2); skipped when a respondent comes back. enabled false switches it off and keeps the texts (W9). */
  readonly welcome?: WelcomePage;
  /** The survey's own header image (AWK-17, W10 B); it replaces the theme's. The alt text is required, per language. */
  readonly headerImage?: { readonly asset: string; readonly alt?: TranslatedText };
}

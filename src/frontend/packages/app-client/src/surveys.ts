// SPDX-License-Identifier: AGPL-3.0-only
import { createRequest, type AppClientOptions } from "./client";
import type { components } from "./schema";

type Schemas = components["schemas"];

export type SurveyStatus = "draft" | "published" | "closed" | "archived";
/** The front page a card draws (W32): the welcome page's title and text, in the look's tokens. */
export type SurveyFront<TTokens = unknown> = {
  title: Record<string, string> | null;
  text: Record<string, string> | null;
  defaultLanguage: string;
  look: TTokens;
  headerImage?: string | null;
  /** What it asks (W32 card A). */
  contents?: { questions: number; pages: number; minutes: number; first: { text: Record<string, string>; type: string }[]; types: Record<string, number> } | null;
  /** Surveys: how answering goes; days are the last 14, today last. */
  answers?: { complete: number; partial: number; lastAt: string | null; days: number[] } | null;
  /** Surveys: the code in its link, /s/{code}. */
  code?: string | null;
  /** Surveys: when the version now published was published. */
  publishedAt?: string | null;
  /** Surveys: the key questions' results (W38), in survey order. */
  keys?: KeyResult[] | null;
  /** The name of its look when that is one of the organisation's looks (W32). */
  lookName?: string | null;
  /** The Askwerk look it is or started from ("konfetti"), named in the reader's language (W32). */
  lookPreset?: string | null;
};
/**
 * A key question's result on a card (W38). value: NPS score, average of a scale, or the top option's share in percent;
 * null before answers. spread: detractors / passives / promoters, each scale value, or each option (most first).
 */
export type KeyResult = {
  question: string;
  text: Record<string, string>;
  type: string;
  auto: boolean;
  answered: number;
  value: number | null;
  max: number | null;
  top: Record<string, string> | null;
  spread: { code: string; label: Record<string, string> | null; count: number }[];
};
export type SurveyListItem = Omit<Schemas["SurveyListItem"], "status" | "front" | "isDemo"> & { status: SurveyStatus; front?: SurveyFront | null; /** One of Askwerk's demos (W48, AWK-78). */ isDemo?: boolean };
/** One page of the survey list (W13 A); total counts every survey that matches the status and search. */
export type SurveyList = { items: SurveyListItem[]; counts: Record<"all" | "draft" | "published" | "closed", number> & { /** Archived surveys, not part of all (AWK-100). */ archived?: number }; total: number; /** How many demos the organisation has, shown or not (W48). */ demos?: number };
/** sort: title, status, responses or changed; a leading minus sorts descending (-changed by default). */
export type SurveyListQuery = { status?: SurveyStatus; search?: string; sort?: string; offset?: number; limit?: number; cards?: boolean; /** false leaves the demo surveys out (W48, AWK-78). */ demos?: boolean };
export type NewSurvey = { title: string; languages: string[]; defaultLanguage: string; templateId?: string };
/** A template to start a survey from (AWK-17): Askwerk's have names per language, the organisation's one name. */
export type SurveyTemplate = {
  id: string;
  /** partner: a partner's offered kit (W52), read-only here. */
  scope: "askwerk" | "organisation" | "partner";
  name: string | null;
  names: Record<string, string> | null;
  questions: number;
  languages: string[];
  /** The organisation's, once edited: the survey the designer edits it in (W32). */
  surveyId?: string | null;
  /** The front page a card draws (W32). */
  front?: SurveyFront | null;
  /** The organisation's kits: the theme the kit picked (W49c); null for the organisation's default. */
  theme?: KitTheme | null;
  /** The organisation's kits: how many surveys were made from it (W49c). */
  surveysMade?: number | null;
  /** The organisation's kits: when the kit last changed (W49c). */
  changedAt?: string | null;
  /** A partner's kit: the partner's name (W52). */
  from?: string | null;
  /** In a partner: whether it offers the kit to its customers (W52). */
  offered?: boolean | null;
};
/** The theme a kit picked (W49c): its name and accent colour for the chip. */
export type KitTheme = { id: string; name: string; accent: string | null };
/** A kit being edited (W49c): it picks a theme, and so many surveys were made from it. */
export type KitInfo = { id: string; name: string; surveysMade: number };
/** The kit a survey was made from (W49c); Askwerk's have names per language. */
export type KitLink = { id: string; name: string; names?: Record<string, string> | null };
/** A template opened for editing (W32): the survey the designer edits it in. */
export type TemplateEdit = { id: string; surveyId: string };
/** A survey's look (W26): the tokens it is shown with, whether they are its own, and the look they started from. */
export type SurveyLook<TTokens = unknown> = {
  tokens: TTokens;
  own: boolean;
  lookBase: string | null;
  themeId: string | null;
  /** Set when the survey is where a kit is edited (W49c): the kit picks a theme instead of a look. */
  kit?: KitInfo | null;
  /** The kit the survey was made from, while it exists (W49c). */
  madeFromKit?: KitLink | null;
};
/** One of Askwerk's sample surveys (W26), with its look's tokens and a question to draw its card. */
export type SampleSurvey<TTokens = unknown> = {
  id: string;
  names: Record<string, string>;
  kind: Record<string, string>;
  features: Record<string, string[]>;
  look: string;
  tokens: TTokens;
  languages: string[];
  questions: number;
  responses: number;
  preview: { question: Record<string, string>; choices: Record<string, string>[] };
  /** The front page and contents a Templates card draws (W32). */
  front?: SurveyFront<TTokens> | null;
};
/** The definition stays opaque here; packages/schema types it. */
export type SurveyDraftResponse<TDefinition = unknown> = {
  surveyId: string;
  title: string;
  versionNumber: number;
  definition: TDefinition;
  published: TDefinition | null;
  /** The survey's theme; null for the organisation's default (AWK-17). */
  themeId?: string | null;
  /** What the import from another tool said (AWK-123, W67 C), until someone closes it. */
  importNote?: SurveyImportNote | null;
};
/** One line of the import report (AWK-123); the app writes the sentence from the code. */
export type SurveyImportLine = { question: string | null; kind: "simplified" | "left-out"; code: string; detail: string | null };
/** What a LimeSurvey or Qualtrics export holds and what changes when it is imported (W67 B). */
export type SurveyImportPreview = {
  source: "limesurvey" | "qualtrics";
  version: string;
  title: string;
  languages: string[];
  pages: number;
  questions: number;
  taken: number;
  simplified: number;
  leftOut: number;
  lines: SurveyImportLine[];
};
/** The note an imported survey keeps until someone closes it (W67 C). */
export type SurveyImportNote = { source: "limesurvey" | "qualtrics"; version: string; fileName: string; lines: SurveyImportLine[] };
/** A link to a survey (AWK-7): on the system address or a verified domain of the organisation. */
export type SurveyLink = { kind: "system" | "domain"; hostname: string; isPrimary: boolean; url: string };
export type PublishedSurvey = { versionNumber: number; links: SurveyLink[] };

/** What a survey's bar and tabs show (AWK-29). */
export type SurveySummary = {
  id: string;
  title: string;
  status: SurveyStatus;
  publishedVersion: number | null;
  hasChanges: boolean;
  languages: string[];
  responses: number;
  participants: number;
  /** The closing date (W24), ISO 8601 in UTC; null for none. */
  closesAt?: string | null;
  /** The instance's time zone the closing date is entered and shown in, e.g. Europe/Vienna. */
  timeZone?: string;
  /** Whether a browser that finished may not answer again (W24); on when absent. */
  oneResponsePerPerson?: boolean;
  /** Whether responses are anonymous (W65, AWK-113); off when absent. */
  anonymous?: boolean;
  /** Set when the survey is where a template is edited (W32): no publishing, no results. */
  templateId?: string | null;
  /** When the version now published was published, ISO 8601 in UTC; null for a draft (W57). */
  publishedAt?: string | null;
  /** Who published it last, by name (AWK-93). */
  publishedBy?: string | null;
  /** The last time it was closed by hand, and by whom (AWK-93). */
  closed?: SurveyChange | null;
  /** The last time it was archived, and by whom (AWK-93). */
  archived?: SurveyChange | null;
};

/** A change of a survey's state (AWK-93): when, ISO 8601 in UTC, and who by name, null when not known. */
export type SurveyChange = { at: string; by?: string | null };

/** One approval of a survey's draft (AWK-28, W16). */
export type SurveyApproval = {
  id: string;
  by: string;
  at: string;
  note: string | null;
  fingerprint: string;
  /** Number of the draft it was given for. */
  version: number;
  /** It approves the current draft. */
  current: boolean;
  /** The signed-in user gave it and may withdraw it. */
  mine: boolean;
};

/** Every approval of a survey, newest first; approved: this draft, earlier: an earlier draft only. */
export type SurveyApprovals = { fingerprint: string; state: "approved" | "earlier" | "none"; items: SurveyApproval[] };

/** Surveys of the current organisation (AWK-15 step 3, W6): the list, new surveys, and what the designer needs. */
export interface SurveysClient {
  list(query: SurveyListQuery): Promise<SurveyList>;
  create(survey: NewSurvey): Promise<string>;
  /** What a LimeSurvey (.lss) or Qualtrics (.qsf) export holds (AWK-123); 400 at the file: file-too-large, not-a-survey-export, file-damaged, too-old, no-questions. */
  checkImport(file: File): Promise<SurveyImportPreview>;
  /** Makes a draft from the export, the file's title when title is empty; returns the survey's id. */
  importSurvey(file: File, title: string): Promise<string>;
  /** Closes the import note for everyone (W67 C). */
  closeImportNote(surveyId: string): Promise<void>;
  loadDraft<TDefinition = unknown>(surveyId: string): Promise<SurveyDraftResponse<TDefinition>>;
  /** Saves the draft; leaving: the page is closing, so the call may outlive it (keepalive). */
  saveDraft(surveyId: string, definition: unknown, leaving?: boolean): Promise<void>;
  publish(surveyId: string): Promise<PublishedSurvey>;
  /** Chooses the survey's theme, or the organisation's default with null (AWK-17). */
  setTheme(surveyId: string, themeId: string | null): Promise<void>;
  /** The survey's look (W26). */
  look<TTokens = unknown>(surveyId: string): Promise<SurveyLook<TTokens>>;
  /** Gives the survey its own look; 400 theme-checks-failed with the issues (W26). */
  setLook(surveyId: string, tokens: unknown, lookBase: string | null): Promise<void>;
  /** Drops the survey's own look: its theme or the organisation's default again (W26). */
  dropLook(surveyId: string): Promise<void>;
  /** Askwerk's sample surveys (W26). */
  listSamples<TTokens = unknown>(): Promise<SampleSurvey<TTokens>[]>;
  /** Creates a sample, closed with its sample answers; returns the survey's id (W26). */
  createSample(sampleId: string, title: string): Promise<string>;
  /** Askwerk's templates, then the organisation's (AWK-17). */
  listTemplates(): Promise<SurveyTemplate[]>;
  /** Saves the survey's draft as the organisation's template. */
  saveAsTemplate(surveyId: string, name: string): Promise<void>;
  deleteTemplate(templateId: string): Promise<void>;
  /** Opens one of the organisation's templates in the designer (W32). */
  editTemplate(templateId: string): Promise<TemplateEdit>;
  /** Copies one of Askwerk's templates to the organisation's, ready to edit (W32). */
  copyTemplate(templateId: string, language: string): Promise<TemplateEdit>;
  /** A new, empty template of the organisation's (W32), ready to edit; 400 name-required at the field. */
  newTemplate(name: string, language: string): Promise<TemplateEdit>;
  /** A partner offers a kit to its customers, or stops (W52); 409 not-a-partner. */
  offerTemplate(templateId: string, offered: boolean): Promise<void>;
  /** The bar's status and the tabs' counts (AWK-29); every member reads it. */
  summary(surveyId: string): Promise<SurveySummary>;
  /** The survey's menu (W17 D); editors only, 403 role-not-allowed otherwise. */
  rename(surveyId: string, title: string): Promise<void>;
  /** Copies the draft into a new survey; returns its id. */
  duplicate(surveyId: string, title: string): Promise<string>;
  /** Stops responses; 409 not-published before publishing. */
  close(surveyId: string): Promise<void>;
  reopen(surveyId: string): Promise<void>;
  archive(surveyId: string): Promise<void>;
  /** Brings an archived survey back: closed when it was ever published, else a draft (AWK-100); 409 not-archived. */
  restore(surveyId: string): Promise<void>;
  /** Sets the closing date as a local date and time in the instance's time zone (2026-10-31T18:00), or removes it with null; 400 closing-date-past (W24). */
  setClosingDate(surveyId: string, closesAt: string | null): Promise<void>;
  /** One response per person on or off (W24). */
  setOneResponse(surveyId: string, on: boolean): Promise<void>;
  /** Anonymous responses on or off (W65, AWK-113); 409 anonymous-locked once a response is in. */
  setAnonymous(surveyId: string, on: boolean): Promise<void>;
  /** The survey's links, primary first (the Share tab, AWK-29). */
  links(surveyId: string): Promise<SurveyLink[]>;
  /** Approvals of the draft (AWK-28); every member may approve. */
  approvals(surveyId: string): Promise<SurveyApprovals>;
  /** Approves the saved draft; returns the approval's id. */
  approve(surveyId: string, note: string | null): Promise<string>;
  /** Withdraws one's own approval; 403 for someone else's. */
  withdrawApproval(surveyId: string, approvalId: string): Promise<void>;
  /** The fields the survey's people have (AWK-132, W73), for Insert field, logic, starting answers and results. */
  personFields(surveyId: string): Promise<PersonFields>;
}

/** A survey's fields (AWK-132): the person's details first, then the fields from your system. */
export interface PersonFields {
  readonly fields: readonly PersonField[];
  /** How many people the survey has; 0 offers the organisation's field names without values. */
  readonly people: number;
  /** An anonymous survey keeps no link to its people: fields stay empty in it. */
  readonly anonymous: boolean;
  /** The first people (at most 20) with their values, for the preview of texts with fields. */
  readonly samples: readonly { readonly name: string; readonly values: Readonly<Record<string, string>> }[];
}

export interface PersonField {
  /** The key in texts and logic, e.g. first_name or Vbpk. */
  readonly key: string;
  /** person: the built-in details; system: the fields from your system. */
  readonly group: "person" | "system";
  /** The first person's value. */
  readonly example?: string | null;
  /** How many people have a value. */
  readonly filled: number;
  /** Every value is a number. */
  readonly numeric: boolean;
  /** How many different values there are. */
  readonly distinct: number;
  /** The most common values, most common first (at most 20). */
  readonly values: readonly { readonly value: string; readonly count: number }[];
  /** The survey's draft uses it in a text, a condition or a starting answer. */
  readonly used?: boolean;
}

export function createSurveysClient(options: AppClientOptions): SurveysClient {
  const request = createRequest(options);
  const at = (surveyId: string) => `/api/app/surveys/${encodeURIComponent(surveyId)}`;

  return {
    list: ({ status, search, sort, offset, limit, cards, demos }) => {
      const query = new URLSearchParams();
      status && query.set("status", status);
      search?.trim() && query.set("search", search.trim());
      sort && query.set("sort", sort);
      offset && query.set("offset", String(offset));
      limit && query.set("limit", String(limit));
      cards && query.set("cards", "true");
      demos === false && query.set("demos", "false");
      const text = query.toString();

      return request<SurveyList>("GET", `/api/app/surveys${text ? `?${text}` : ""}`);
    },
    create: (survey) => request<{ id: string }>("POST", "/api/app/surveys", survey).then((created) => created.id),
    checkImport: (file) => {
      const form = new FormData();
      form.append("file", file);
      return request<SurveyImportPreview>("POST", "/api/app/surveys/import/check", form);
    },
    importSurvey: (file, title) => {
      const form = new FormData();
      form.append("file", file);
      title.trim() && form.append("title", title.trim());
      return request<{ id: string }>("POST", "/api/app/surveys/import", form).then((created) => created.id);
    },
    closeImportNote: (surveyId) => request("DELETE", `${at(surveyId)}/import-note`),
    personFields: (surveyId) => request<PersonFields>("GET", `${at(surveyId)}/person-fields`),
    loadDraft: <TDefinition>(surveyId: string) => request<SurveyDraftResponse<TDefinition>>("GET", `${at(surveyId)}/draft`),
    saveDraft: (surveyId, definition, leaving) => request("PUT", `${at(surveyId)}/draft`, { definition }, leaving === true ? { keepalive: true } : undefined),
    publish: (surveyId) => request<PublishedSurvey>("POST", `${at(surveyId)}/publish`),
    setTheme: (surveyId, themeId) => request("PUT", `${at(surveyId)}/theme`, { themeId }),
    look: <TTokens>(surveyId: string) => request<SurveyLook<TTokens>>("GET", `${at(surveyId)}/look`),
    setLook: (surveyId, tokens, lookBase) => request("PUT", `${at(surveyId)}/look`, { tokens, lookBase }),
    dropLook: (surveyId) => request("DELETE", `${at(surveyId)}/look`),
    listSamples: <TTokens>() => request<{ items: SampleSurvey<TTokens>[] }>("GET", "/api/app/samples").then((answer) => answer.items),
    createSample: (sampleId, title) => request<{ id: string }>("POST", `/api/app/samples/${encodeURIComponent(sampleId)}`, { title }).then((created) => created.id),
    listTemplates: () => request<{ items: SurveyTemplate[] }>("GET", "/api/app/templates").then((answer) => answer.items),
    saveAsTemplate: (surveyId, name) => request<{ id: string }>("POST", "/api/app/templates", { surveyId, name }).then(() => undefined),
    deleteTemplate: (templateId) => request("DELETE", `/api/app/templates/${encodeURIComponent(templateId)}`),
    editTemplate: (templateId) => request<TemplateEdit>("POST", `/api/app/templates/${encodeURIComponent(templateId)}/edit`),
    copyTemplate: (templateId, language) => request<TemplateEdit>("POST", `/api/app/templates/${encodeURIComponent(templateId)}/copy`, { language }),
    newTemplate: (name, language) => request<TemplateEdit>("POST", "/api/app/templates/new", { name, language }),
    offerTemplate: (templateId, offered) => request("POST", `/api/app/templates/${encodeURIComponent(templateId)}/offer`, { offered }),
    summary: (surveyId) => request<SurveySummary>("GET", `${at(surveyId)}/summary`),
    rename: (surveyId, title) => request("PUT", `${at(surveyId)}/title`, { title }),
    duplicate: (surveyId, title) => request<{ id: string }>("POST", `${at(surveyId)}/duplicate`, { title }).then((created) => created.id),
    close: (surveyId) => request("POST", `${at(surveyId)}/close`),
    reopen: (surveyId) => request("POST", `${at(surveyId)}/reopen`),
    archive: (surveyId) => request("POST", `${at(surveyId)}/archive`),
    restore: (surveyId) => request("POST", `${at(surveyId)}/restore`),
    setClosingDate: (surveyId, closesAt) => request("PUT", `${at(surveyId)}/closing-date`, { closesAt }),
    setOneResponse: (surveyId, on) => request("PUT", `${at(surveyId)}/one-response`, { on }),
    setAnonymous: (surveyId, on) => request("PUT", `${at(surveyId)}/anonymous`, { on }),
    approvals: (surveyId) => request<SurveyApprovals>("GET", `${at(surveyId)}/approvals`),
    approve: (surveyId, note) => request<{ id: string }>("POST", `${at(surveyId)}/approvals`, { note }).then((created) => created.id),
    withdrawApproval: (surveyId, approvalId) => request("DELETE", `${at(surveyId)}/approvals/${encodeURIComponent(approvalId)}`),
    links: (surveyId) => request<{ code: string; links: SurveyLink[] }>("GET", `${at(surveyId)}/links`).then((answer) => answer.links),
  };
}

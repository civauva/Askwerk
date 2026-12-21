// SPDX-License-Identifier: AGPL-3.0-only
import { createRequest, type AppClientOptions } from "./client";
import type { ResponseSeen } from "./run";

/** Which responses count (W11, the filter chips); empty means all. */
export interface ResultsFilter {
  readonly status?: "complete" | "partial";
  /** Started at or after (ISO, UTC). */
  readonly from?: string;
  /** Started before (ISO, UTC). */
  readonly to?: string;
  readonly version?: number;
}

export interface ResultTotals {
  readonly responses: number;
  readonly complete: number;
  readonly partial: number;
  readonly medianSeconds: number | null;
  readonly lastAt: string | null;
}

export interface OptionCount {
  readonly code: string;
  readonly label: string;
  readonly count: number;
  /** Ranking: the average place, 1 = first. */
  readonly averagePosition: number | null;
}

/** The summary of one question; only the parts its type has are set. */
export interface QuestionResult {
  readonly id: string;
  readonly variable: string;
  readonly type: string;
  readonly text: string;
  readonly answered: number;
  readonly dontKnow: number;
  readonly options: readonly OptionCount[] | null;
  readonly numbers: {
    readonly average: number;
    readonly median: number;
    readonly min: number;
    readonly max: number;
  } | null;
  readonly distribution:
    readonly { readonly value: number; readonly count: number }[] | null;
  readonly nps: {
    readonly score: number;
    readonly detractors: number;
    readonly passives: number;
    readonly promoters: number;
  } | null;
  readonly rows:
    | readonly {
        readonly code: string;
        readonly label: string;
        readonly options: readonly OptionCount[];
      }[]
    | null;
  readonly latest:
    readonly { readonly text: string; readonly at: string }[] | null;
  readonly dates: { readonly earliest: string; readonly latest: string } | null;
  /** Privacy notices (AWK-101): the mode and how many agreed; notAgreed only for "contact". */
  readonly privacy: {
    readonly mode: "inform" | "required" | "contact";
    readonly agreed: number;
    readonly notAgreed: number | null;
  } | null;
  /** File uploads (AWK-102): how many files and bytes, and the latest few, newest first. */
  readonly files?: FileSummary | null;
}

/** A file upload's files in Results (AWK-102). */
export interface FileSummary {
  readonly count: number;
  readonly bytes: number;
  readonly latest: readonly ResultFile[];
}

/** A file in Results; person is null for an anonymous response. */
export interface ResultFile {
  readonly id: string;
  readonly responseId: string;
  readonly name: string;
  readonly size: number;
  readonly createdAt: string;
  readonly person: string | null;
}

export interface Results {
  readonly title: string;
  readonly languages: readonly string[];
  readonly defaultLanguage: string;
  /** False until the survey is published; there are no results before. */
  readonly published: boolean;
  readonly totals: ResultTotals;
  readonly versions: readonly number[];
  readonly questions: readonly QuestionResult[];
  /** When the numbers were computed, if they may be behind: a large survey's overview is kept ready (AWK-122). */
  readonly updatedAt?: string | null;
}

export interface ResponseRow {
  readonly id: string;
  readonly status: "complete" | "partial";
  readonly version: number;
  readonly language: string;
  readonly startedAt: string;
  readonly completedAt: string | null;
  readonly durationSeconds: number | null;
  /** Answers as text, by variable name. */
  readonly answers: Readonly<Record<string, string>>;
  /** Whether the response agreed to the privacy notice; null without a notice that records it (AWK-101). */
  readonly agreed: boolean | null;
  /** The person's fields asked for (AWK-132), by key; absent without a person. */
  readonly person?: Readonly<Record<string, string>> | null;
  /** Starting answers the person changed (AWK-132), by variable: what they started with. */
  readonly changed?: Readonly<Record<string, string>> | null;
}

/** A question's column in the responses: its id, variable, type and text in the chosen language. */
export interface ResponseColumn {
  readonly id: string;
  readonly variable: string;
  readonly type: string;
  readonly text: string;
}

export interface ResponsePage {
  readonly total: number;
  readonly columns: readonly ResponseColumn[];
  readonly items: readonly ResponseRow[];
  /** The cursor of the next page; null on the last. */
  readonly next: string | null;
}

export interface ResponseDetail extends Omit<
  ResponseRow,
  "answers" | "agreed" | "person" | "changed"
> {
  /** agreed: the privacy notice's agreement; null for every other question (AWK-101). */
  readonly answers: readonly {
    readonly id: string;
    readonly variable: string;
    readonly text: string;
    readonly value: string | null;
    readonly agreed?: boolean | null;
    /** File uploads (AWK-102): the attached files. */
    readonly files?:
      | readonly {
          readonly id: string;
          readonly name: string;
          readonly size: number;
        }[]
      | null;
  }[];
  /** Who answered by their personal link (AWK-136); null for the open link and anonymous surveys. */
  readonly person?: {
    readonly participantId: string;
    readonly name?: string | null;
    readonly email: string;
  } | null;
}

/** order: oldest for oldest first; newest first when left out. */
export type ResponseQuery = ResultsFilter & {
  readonly search?: string;
  readonly cursor?: string;
  readonly limit?: number;
  readonly order?: "newest" | "oldest";
  /** A person's field and its value to filter by (AWK-132). */
  readonly field?: string;
  readonly fieldValue?: string;
  /** The person's fields to show as columns. */
  readonly fields?: readonly string[];
  /** Only this participant's responses (AWK-136). */
  readonly participant?: string;
  /**
   * The column to sort by (AWK-137): status, duration, language, person, q:<question id> or field:<field>; Started
   * when left out. order: oldest means lowest first. Empty answers always come last.
   */
  readonly sort?: string;
  /** Only one group's responses (AWK-137): the group key and its value; null for the group without a value. */
  readonly group?: { readonly by: string; readonly value: string | null };
  /** The time zone days, weeks and months are counted in. */
  readonly timeZone?: string;
};

/** What responses can be grouped by (AWK-137): status, day, week, month, language, q:<question id> or field:<field>. */
export type ResponseGroupQuery = Omit<
  ResponseQuery,
  "cursor" | "limit" | "order" | "sort" | "group" | "fields"
> & { readonly by: string };

/** One group of responses (AWK-137): its value (null: no answer), the value as people read it, how many, and averages by variable. */
export interface ResponseGroup {
  readonly value: string | null;
  readonly label: string | null;
  readonly count: number;
  readonly averages: Readonly<Record<string, number>>;
}

export interface ResponseGroups {
  readonly group: string;
  readonly items: readonly ResponseGroup[];
  /** More than 200 values; only the first 200 are listed. */
  readonly more: boolean;
}

export type ExportFormat = "excel" | "csv" | "spss" | "stata" | "json";

/** An export (W11 C): the format, layout and values for CSV and Excel, the results' filter and the labels' language. */
export type ExportRequest = ResultsFilter & {
  readonly format: ExportFormat;
  readonly layout?: "wide" | "long";
  readonly values?: "labels" | "codes" | "both";
  readonly language?: string;
  /** Include the person's fields and whether starting answers were changed (AWK-132). */
  readonly personFields?: boolean;
  /** Only the responses of the people whose field has the value, as Responses filters them (AWK-132). */
  readonly field?: string;
  readonly fieldValue?: string;
};

/** An export prepared by a job (AWK-25, W14 A). */
export interface ExportItem {
  readonly id: string;
  readonly surveyId: string;
  readonly status: "queued" | "running" | "ready" | "failed" | "expired";
  readonly format: ExportFormat;
  /** Responses written of all to write. */
  readonly done: number;
  readonly total: number;
  readonly file: {
    readonly name: string;
    readonly contentType: string;
    readonly size: number;
  } | null;
  /** Why it failed: export-failed or too-many-rows-for-excel. */
  readonly error: string | null;
  /** The person or key who asked. */
  readonly requestedBy: string;
  readonly byApiKey: boolean;
  /** Failed tries so far, while it will be tried again. */
  readonly attempt: number | null;
  readonly retryAt: string | null;
  readonly createdAt: string;
  readonly finishedAt: string | null;
  /** When the file is deleted. */
  readonly expiresAt: string | null;
}

/** Results of a survey (AWK-24, W11): the overview, responses a page at a time, one response. */
export interface ResultsClient {
  overview(
    surveyId: string,
    filter: ResultsFilter,
    language: string,
  ): Promise<Results>;
  responses(
    surveyId: string,
    query: ResponseQuery,
    language: string,
  ): Promise<ResponsePage>;
  response(surveyId: string, responseId: string): Promise<ResponseDetail>;
  /** The response as the person saw it (W77, AWK-139): its version, look, answers and pages. */
  responseSeen(surveyId: string, responseId: string): Promise<ResponseSeen>;
  /** Responses in groups with counts and averages (AWK-137); 400 group-invalid. */
  responseGroups(
    surveyId: string,
    query: ResponseGroupQuery,
    language: string,
  ): Promise<ResponseGroups>;
  /** Asks for an export; a job prepares it. 403 role-not-allowed, 409 not-published, 429 too-many-exports. */
  startExport(surveyId: string, request: ExportRequest): Promise<ExportItem>;
  exportOf(exportId: string): Promise<ExportItem>;
  /** The survey's exports of the last seven days, newest first. */
  recentExports(surveyId: string): Promise<ExportItem[]>;
  /** Where the browser downloads an export's file (same session; audited). */
  exportFileUrl(exportId: string): string;
  /** Where the browser downloads a respondent's file (same session; audited, AWK-102). */
  fileUrl(surveyId: string, fileId: string): string;
  /** Where the browser downloads all files of a file upload question as a ZIP (same session; audited). */
  filesZipUrl(surveyId: string, questionId: string): string;
}

function queryOf(values: Record<string, string | number | undefined>) {
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(values)) {
    const text = value === undefined ? "" : String(value).trim();
    text && query.set(key, text);
  }

  return query.toString();
}

export function createResultsClient(options: AppClientOptions): ResultsClient {
  const request = createRequest(options);
  const at = (surveyId: string) =>
    `/api/app/surveys/${encodeURIComponent(surveyId)}`;
  const filter = ({ status, from, to, version }: ResultsFilter) => ({
    status,
    from,
    to,
    version,
  });

  return {
    overview: (surveyId, query, language) =>
      request<Results>(
        "GET",
        `${at(surveyId)}/results?${queryOf({ ...filter(query), language })}`,
      ),
    responses: (surveyId, query, language) =>
      request<ResponsePage>(
        "GET",
        `${at(surveyId)}/responses?${queryOf({ ...filter(query), search: query.search, cursor: query.cursor, limit: query.limit, order: query.order === "oldest" ? "oldest" : undefined, language, field: query.field, fieldValue: query.field === undefined ? undefined : (query.fieldValue ?? ""), fields: query.fields?.length ? query.fields.join(",") : undefined, participant: query.participant, sort: query.sort, group: query.group?.by, groupValue: query.group?.value ?? undefined, tz: query.timeZone })}`,
      ),
    responseGroups: (surveyId, query, language) =>
      request<ResponseGroups>(
        "GET",
        `${at(surveyId)}/responses/groups?${queryOf({ ...filter(query), group: query.by, search: query.search, language, field: query.field, fieldValue: query.field === undefined ? undefined : (query.fieldValue ?? ""), participant: query.participant, tz: query.timeZone })}`,
      ),
    response: (surveyId, responseId) =>
      request<ResponseDetail>(
        "GET",
        `${at(surveyId)}/responses/${encodeURIComponent(responseId)}`,
      ),
    responseSeen: (surveyId, responseId) =>
      request<ResponseSeen>(
        "GET",
        `${at(surveyId)}/responses/${encodeURIComponent(responseId)}/seen`,
      ),
    startExport: (surveyId, body) =>
      request<ExportItem>("POST", `${at(surveyId)}/exports`, body),
    exportOf: (exportId) =>
      request<ExportItem>(
        "GET",
        `/api/app/exports/${encodeURIComponent(exportId)}`,
      ),
    recentExports: (surveyId) =>
      request<{ items: ExportItem[] }>("GET", `${at(surveyId)}/exports`).then(
        (answer) => answer.items,
      ),
    exportFileUrl: (exportId) =>
      `/api/app/exports/${encodeURIComponent(exportId)}/file`,
    fileUrl: (surveyId, fileId) =>
      `${at(surveyId)}/files/${encodeURIComponent(fileId)}`,
    filesZipUrl: (surveyId, questionId) =>
      `${at(surveyId)}/questions/${encodeURIComponent(questionId)}/files`,
  };
}

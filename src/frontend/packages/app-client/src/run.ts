// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, createRequest, type AppClientOptions } from "./client";

/** One answer as the runner sends it; which fields count depends on the question type (AWK-6). */
export interface AnswerValue {
  readonly option?: string;
  readonly options?: readonly string[];
  readonly other?: string;
  readonly number?: number;
  readonly text?: string;
  readonly date?: string;
  readonly rows?: Readonly<Record<string, string>>;
  readonly order?: readonly string[];
  readonly dontKnow?: boolean;
  /** File uploads (AWK-102): the files attached, as the upload answered. */
  readonly files?: readonly AnswerFile[];
}

/** A file attached to a file upload question (AWK-102). */
export interface AnswerFile {
  readonly id: string;
  readonly name: string;
  readonly size: number;
}

/** A file the server stored for the response, with the media type it found from the content (AWK-102). */
export interface RunFile extends AnswerFile {
  readonly contentType: string;
}

export type Answers = Readonly<Record<string, AnswerValue>>;

export interface RunResponse {
  readonly status: "partial" | "complete";
  readonly pageId: string;
  readonly language: string;
  readonly answers: Answers;
}

/** What opening a link gives; the definition stays opaque here, packages/schema types it. */
export interface RunSurvey<TDefinition = unknown> {
  readonly survey: {
    readonly id: string;
    readonly organisation: string;
    readonly state: "open" | "closed";
    readonly definition: TDefinition;
    /** The look (AWK-17); packages/schema types it as ThemeTokens. */
    readonly theme?: unknown;
    /** When it closed by its closing date (W24), ISO 8601; absent otherwise. */
    readonly closedAt?: string | null;
    /** The organisation's time zone, for showing that date. */
    readonly timeZone?: string;
    /** Whether a browser that finished may not answer again (W24); on when absent. */
    readonly oneResponsePerPerson?: boolean;
    /** Whether responses are anonymous (W65, AWK-113): the welcome page says so, also behind a personal link. */
    readonly anonymous?: boolean;
    /** A personal link's own field values (AWK-132), only for the fields the survey uses; absent when anonymous. */
    readonly person?: Readonly<Record<string, string>> | null;
  };
  readonly response: RunResponse | null;
  /** A test opening of a personal link (AWK-130): the person's name, for the banner. */
  readonly testAs?: string | null;
  /** The organisation's host look (W37), for <askwerk-survey look="host">. */
  readonly hostLook?: { readonly accent?: string | null; readonly background?: string | null; readonly font?: string | null; readonly radius?: number | null } | null;
}

/** The runner's calls (AWK-6). A survey that is not published answers null; errors are ApiError with the problems per question. */
export interface RunClient {
  open<TDefinition = unknown>(surveyId: string): Promise<RunSurvey<TDefinition> | null>;
  /**
   * Starts, or for a personal link goes on with that person's response (AWK-100); answers given here are stored at once.
   * A survey whose privacy notice must be agreed to starts only with that agreement, and takes no other answer (AWK-101).
   */
  start(surveyId: string, language: string, answers?: Answers): Promise<RunResponse>;
  savePage(surveyId: string, pageId: string, answers: Answers): Promise<void>;
  complete(surveyId: string): Promise<void>;
  /** Deletes the caller's own unfinished response and its answers: the agreement to the privacy notice taken back (AWK-101). */
  withdraw(surveyId: string): Promise<void>;
  /** Where the browser loads a file of the survey's look; a width asks for a smaller copy of an image. */
  assetUrl(surveyId: string, assetId: string, width?: number): string;
  /**
   * Attaches a file to a file upload question of the started response (AWK-102); progress in percent while it goes
   * up. Refusals are ApiError with errors.file: file-type-not-allowed, file-too-large or files-too-many.
   */
  uploadFile(surveyId: string, questionId: string, file: File, onProgress?: (percent: number) => void, signal?: AbortSignal): Promise<RunFile>;
  /** Removes an attached file; it is deleted on the server. */
  removeFile(surveyId: string, fileId: string): Promise<void>;
}

/** File uploads (AWK-102) are loaded only when a file goes up, so the runner's first page stays small. */
const uploads = () => import("./upload");

const widthQuery = (width?: number) => (width === undefined ? "" : `?w=${width}`);

/** One of Askwerk's own pictures named by a look (AWK-143), "picture:landscapes-aegina": open to anyone; undefined for a file of the organisation. */
export const pictureUrl = (assetId: string, width?: number): string | undefined =>
  assetId.startsWith("picture:") ? `/api/app/pictures/${encodeURIComponent(assetId.slice("picture:".length))}${widthQuery(width)}` : undefined;

const surveyIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The survey id behind the link's segment (AWK-7): links carry a short code (/s/kz26b7mq), older ones the id. An
 * unknown code comes back unchanged, so the runner answers "not found" as for any unknown survey.
 */
/** A page of a response as the person saw it (W77, AWK-139). */
export interface SeenPage {
  readonly id: string;
  /** Its title in the response's language; empty when it has none. */
  readonly title: string;
  /** shown; skipped by the logic; not-reached: where a partial response stopped, and after it. */
  readonly state: "shown" | "skipped" | "not-reached";
  /** When the person saved it, ISO 8601; null for responses from before this was kept. */
  readonly savedAt: string | null;
  /** Why the logic skipped it, in words; null otherwise. */
  readonly why: string | null;
}

/** A response as the person saw it (W77, AWK-139): the version they answered, its look, their answers and pages. */
export interface ResponseSeen<TDefinition = unknown> extends RunSurvey<TDefinition> {
  readonly response: RunResponse;
  readonly version: number;
  readonly pages: readonly SeenPage[];
  /** Starting answers the person changed (AWK-132), by question id: what they started with. */
  readonly changed: Readonly<Record<string, string>>;
  /** The person's name; null for anonymous responses. */
  readonly name: string | null;
  /** When the person sent it, ISO 8601; null for a partial response. */
  readonly completedAt?: string | null;
}

/** One response as the person saw it (W77), for members of the organisation; null when not found. */
export async function responseSeen<TDefinition = unknown>(options: AppClientOptions, surveyId: string, responseId: string): Promise<ResponseSeen<TDefinition> | null> {
  try {
    return await createRequest(options)<ResponseSeen<TDefinition>>("GET", `/api/app/surveys/${encodeURIComponent(surveyId)}/responses/${encodeURIComponent(responseId)}/seen`);
  } catch (error) {
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
      return null;
    }

    throw error;
  }
}

export async function surveyIdOf(options: AppClientOptions, segment: string): Promise<string> {
  if (surveyIdPattern.test(segment)) {
    return segment;
  }

  try {
    const found = await createRequest(options)<{ surveyId: string }>("GET", `/api/app/run/code/${encodeURIComponent(segment)}`);
    return found.surveyId;
  } catch {
    return segment;
  }
}

/**
 * The runner's calls for a published survey. A personal link's token (AWK-7, /s/{code}?t=…) goes with every call, so
 * the response stays with the invited person and goes on from any device (AWK-100).
 */
export function createRunClient(options: AppClientOptions, participantToken?: string, identity?: string): RunClient {
  const request = createRequest(options);
  const at = (surveyId: string) => `/api/app/run/${encodeURIComponent(surveyId)}`;
  const token = participantToken === undefined || participantToken === "" ? undefined : participantToken;
  const withToken = token === undefined ? "" : `?t=${encodeURIComponent(token)}`;

  return {
    open: <TDefinition>(surveyId: string) =>
      request<RunSurvey<TDefinition>>("GET", `${at(surveyId)}${withToken}`).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) {
          return null;
        }

        throw error;
      }),
    start: (surveyId, language, answers) =>
      request<RunResponse>("POST", `${at(surveyId)}/response`, {
        language,
        ...(token === undefined ? {} : { token }),
        ...(identity === undefined || identity === "" ? {} : { identity }),
        ...(answers === undefined ? {} : { answers }),
      }),
    savePage: (surveyId, pageId, answers) => request("PUT", `${at(surveyId)}/response/pages/${encodeURIComponent(pageId)}${withToken}`, { answers }),
    complete: (surveyId) => request("POST", `${at(surveyId)}/response/complete${withToken}`),
    withdraw: (surveyId) => request("DELETE", `${at(surveyId)}/response${withToken}`),
    assetUrl: (surveyId, assetId, width) => pictureUrl(assetId, width) ?? `${at(surveyId)}/assets/${encodeURIComponent(assetId)}${widthQuery(width)}`,
    uploadFile: (surveyId, questionId, file, onProgress, signal) =>
      uploads().then((loaded) => loaded.uploadFile(options, request, `${at(surveyId)}/response/files${withToken}`, questionId, file, onProgress, signal)),
    removeFile: (surveyId, fileId) => request("DELETE", `${at(surveyId)}/response/files/${encodeURIComponent(fileId)}${withToken}`),
  };
}

/** Whose unsubscribe link it is (AWK-7): the organisation and the address, partly hidden. */
export interface UnsubscribeInfo {
  readonly organisation: string;
  readonly email: string;
  readonly language: string | null;
  readonly done: boolean;
}

/** Reads an unsubscribe link; 404 for an unknown one. */
export function unsubscribeInfo(options: AppClientOptions, token: string): Promise<UnsubscribeInfo> {
  return createRequest(options)<UnsubscribeInfo>("GET", `/api/app/run/unsubscribe/${encodeURIComponent(token)}`);
}

/** No more invitations from that organisation to that address. */
export function unsubscribe(options: AppClientOptions, token: string): Promise<void> {
  return createRequest(options)("POST", `/api/app/run/unsubscribe/${encodeURIComponent(token)}`);
}

/**
 * A personal link opened to test it (AWK-130, W73): what the person sees now, with their answers so far, for members
 * of the organisation only. Pages are checked, but nothing is stored and the link is not marked as opened.
 */
export function createTestClient(options: AppClientOptions, token: string): RunClient {
  const request = createRequest(options);
  const at = (surveyId: string) => `/api/app/surveys/${encodeURIComponent(surveyId)}/test`;
  let firstPage = "";
  let answered: RunResponse | null = null;

  return {
    open: async <TDefinition>(surveyId: string) => {
      try {
        const opened = await request<RunSurvey<TDefinition>>("GET", `${at(surveyId)}?t=${encodeURIComponent(token)}`);
        firstPage = (opened.survey.definition as { pages?: { id: string }[] }).pages?.[0]?.id ?? "";
        answered = opened.response;

        return opened;
      } catch (error) {
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          return null;
        }

        throw error;
      }
    },
    // Goes on with the person's answers so far, like their link does; nothing is started.
    start: (_surveyId, language, answers) =>
      Promise.resolve<RunResponse>(answered?.status === "partial" ? { ...answered, answers: { ...answered.answers, ...answers } } : { status: "partial", pageId: firstPage, language, answers: answers ?? {} }),
    savePage: (surveyId, pageId, answers) => request("PUT", `${at(surveyId)}/pages/${encodeURIComponent(pageId)}`, { answers }),
    complete: () => Promise.resolve(),
    withdraw: () => Promise.resolve(),
    assetUrl: (_surveyId, assetId, width) => pictureUrl(assetId, width) ?? `/api/app/assets/${encodeURIComponent(assetId)}${widthQuery(width)}`,
    uploadFile: (_surveyId, _questionId, file, onProgress) => uploads().then((loaded) => loaded.previewFile(file, onProgress)),
    removeFile: () => Promise.resolve(),
  };
}

/**
 * The runner's calls in preview (AWK-22, W9): the last saved draft, for editors of its organisation only. Pages are
 * checked like in the real survey, but nothing is started or stored; anyone else gets "not found", like a dead link.
 */
export function createPreviewClient(options: AppClientOptions): RunClient {
  const request = createRequest(options);
  const at = (surveyId: string) => `/api/app/surveys/${encodeURIComponent(surveyId)}/preview`;
  let firstPage = "";

  return {
    open: async <TDefinition>(surveyId: string) => {
      try {
        const opened = await request<RunSurvey<TDefinition>>("GET", at(surveyId));
        firstPage = (opened.survey.definition as { pages?: { id: string }[] }).pages?.[0]?.id ?? "";

        return opened;
      } catch (error) {
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          return null;
        }

        throw error;
      }
    },
    start: (_surveyId, language, answers) => Promise.resolve<RunResponse>({ status: "partial", pageId: firstPage, language, answers: answers ?? {} }),
    savePage: (surveyId, pageId, answers) => request("PUT", `${at(surveyId)}/pages/${encodeURIComponent(pageId)}`, { answers }),
    complete: () => Promise.resolve(),
    withdraw: () => Promise.resolve(),
    // The editor is signed in; the draft's files come from the organisation's own address.
    assetUrl: (_surveyId, assetId, width) => pictureUrl(assetId, width) ?? `/api/app/assets/${encodeURIComponent(assetId)}${widthQuery(width)}`,
    // Nothing is stored in preview (AWK-102): a file stays in the browser under a made-up id.
    uploadFile: (_surveyId, _questionId, file, onProgress) => uploads().then((loaded) => loaded.previewFile(file, onProgress)),
    removeFile: () => Promise.resolve(),
  };
}

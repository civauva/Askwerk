// SPDX-License-Identifier: AGPL-3.0-only
import { type AppClientOptions, createRequest } from "./client";

/** How a part of Askwerk is doing: well, worth a look, or not in use. */
export type PartState = "ok" | "warn" | "off";

/** The parts of Askwerk (W66, AWK-119). */
export interface DiagnosticsParts {
  readonly database: { readonly state: PartState; readonly milliseconds: number };
  readonly jobs: { readonly state: PartState; readonly lastRound: string | null };
  readonly email: { readonly state: PartState; readonly configured: boolean; readonly total: number; readonly failed: number };
  readonly storage: { readonly state: PartState; readonly freeBytes: number | null };
  readonly monitoring: { readonly state: PartState; readonly endpoint: string | null };
}

/** The last hour in steps, oldest first. */
export interface DiagnosticsHour {
  readonly stepMinutes: number;
  readonly requests: readonly number[];
  readonly medianMs: number | null;
  readonly slowestMs: number | null;
  readonly serverErrors: readonly number[];
  readonly responsesStarted: readonly number[];
  readonly responsesFinished: readonly number[];
  readonly signInFailures: readonly number[];
  readonly lockouts: readonly number[];
  readonly designerErrors: readonly number[];
  readonly runnerErrors: readonly number[];
}

/** The kinds of background work. */
export type WorkKey = "invitations" | "webhooks" | "file-deliveries" | "exports" | "closing-dates" | "nightly";

/** One row of Background work: waiting now, done and failed in the last 24 hours. */
export interface DiagnosticsWork {
  readonly key: WorkKey;
  readonly waiting: number | null;
  readonly oldestSeconds: number | null;
  readonly done: number;
  readonly failed: number;
  readonly lastFailureAt: string | null;
  readonly lastFailure: string | null;
}

/** One recent error, without personal data. */
export interface DiagnosticsError {
  readonly at: string;
  readonly where: string;
  readonly what: string;
  readonly detail: string | null;
  readonly traceId: string | null;
}

/** This Askwerk → Diagnostics (W66, AWK-119): this instance since it started. */
export interface Diagnostics {
  readonly version: string;
  readonly startedAt: string;
  readonly now: string;
  /** Things to look at; 0 means everything is working. */
  readonly issues: number;
  readonly parts: DiagnosticsParts;
  readonly lastHour: DiagnosticsHour;
  readonly work: readonly DiagnosticsWork[];
  readonly errors: readonly DiagnosticsError[];
}

/** A request Askwerk refused or failed in the last 30 days (W71, AWK-129). */
export interface RequestError {
  readonly at: string;
  readonly actorKind: "user" | "api-key" | "oauth-client" | "anonymous";
  /** The person's name, or the key's or client's; null when anonymous or since removed. */
  readonly actor: string | null;
  readonly organisation: string | null;
  readonly method: string;
  readonly route: string;
  /** The controller and action, e.g. Participants.Invite. */
  readonly action: string;
  /** The survey's title when the call was about one. */
  readonly subject: string | null;
  readonly status: number;
  /** The refusal's code, e.g. not-published; null for a server error. */
  readonly code: string | null;
  readonly traceId: string;
  /** For a server error: the exception line from the log, if still there. */
  readonly detail: string | null;
}

/** Diagnostics for installation administrators; 403 for anyone else. */
export interface DiagnosticsClient {
  get(): Promise<Diagnostics>;
  /** Recent errors (W71): newest first, at most 200; the search finds a reference, a code, a person, a key or what was done. */
  errors(search?: string): Promise<{ readonly items: readonly RequestError[] }>;
}

export function createDiagnosticsClient(options: AppClientOptions): DiagnosticsClient {
  const request = createRequest(options);

  return {
    get: () => request<Diagnostics>("GET", "/api/app/installation/diagnostics"),
    errors: (search) => request<{ readonly items: readonly RequestError[] }>("GET", `/api/app/installation/diagnostics/errors${search === undefined || search.trim() === "" ? "" : `?search=${encodeURIComponent(search.trim())}`}`),
  };
}

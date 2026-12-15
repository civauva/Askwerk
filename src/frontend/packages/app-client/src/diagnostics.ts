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

/** Diagnostics for installation administrators; 403 for anyone else. */
export interface DiagnosticsClient {
  get(): Promise<Diagnostics>;
}

export function createDiagnosticsClient(options: AppClientOptions): DiagnosticsClient {
  const request = createRequest(options);

  return { get: () => request<Diagnostics>("GET", "/api/app/installation/diagnostics") };
}

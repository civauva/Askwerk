// SPDX-License-Identifier: AGPL-3.0-only
import { type AppClientOptions, createRequest } from "./client";

/** Who acted: a person, an API key, an OAuth app, a background job of Askwerk, or Askwerk itself. */
export type AuditActorKind = "user" | "apiKey" | "oauthClient" | "job" | "system";

/** The kinds the list filters by. */
export type AuditKind = "people" | "surveys" | "results" | "settings" | "integrations";

/** One entry of an audit log (W64, AWK-112). */
export interface AuditItem {
  readonly sequence: number;
  readonly occurredAt: string;
  readonly actorKind: AuditActorKind;
  readonly actorId: string | null;
  /** The person's or key's name; null for Askwerk itself or someone since deleted. */
  readonly actorName: string | null;
  readonly actorEmail: string | null;
  /** The stable code, e.g. survey.published. */
  readonly action: string;
  /** The action in words, in the language asked for: "Published a survey". */
  readonly what: string;
  readonly kind: AuditKind;
  readonly entityType: string;
  readonly entityId: string;
  /** The item's name, when Askwerk still knows it. */
  readonly item: string | null;
  /** The stored details as JSON text, e.g. {"from":"editor","to":"admin"}. */
  readonly diff: string | null;
  readonly traceId: string | null;
}

/** The last integrity check: "Intact · checked today 03:30". */
export interface AuditCheck {
  readonly checkedAt: string;
  readonly intact: boolean;
  readonly entries: number;
  /** The first entry that no longer matches. */
  readonly brokenAt: number | null;
}

/** Someone or something that acted, for the "Anyone" filter; pass key as actor. */
export interface AuditActorOption {
  readonly key: string;
  readonly kind: AuditActorKind;
  readonly name: string | null;
}

/** One page of the log, newest first. */
export interface AuditPage {
  readonly items: readonly AuditItem[];
  /** How many entries the filters keep. */
  readonly total: number;
  /** Pass as before for the next page; null on the last. */
  readonly next: number | null;
  readonly check: AuditCheck | null;
  readonly actors: readonly AuditActorOption[];
}

/** What the list asks for. */
export interface AuditFilter {
  readonly q?: string;
  readonly actor?: string;
  readonly kind?: AuditKind;
  /** ISO time; not before. */
  readonly from?: string;
  /** ISO time; before. */
  readonly to?: string;
}

/**
 * An audit log (W64, AWK-112): the organisation's (owners and admins) or the installation's (installation
 * administrators). Failures are ApiError (403).
 */
export interface AuditClient {
  page(filter: AuditFilter, language: string, before?: number): Promise<AuditPage>;
  /** Where the browser downloads the filtered list from; the export is itself recorded in the log. */
  exportUrl(format: "csv" | "json", filter: AuditFilter, language: string): string;
  /** Checks the log now. */
  verify(): Promise<AuditCheck>;
}

const query = (values: Record<string, string | number | undefined>) => {
  const search = new URLSearchParams();

  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && value !== "") {
      search.set(name, String(value));
    }
  }

  const text = search.toString();

  return text === "" ? "" : `?${text}`;
};

function createAuditClientAt(options: AppClientOptions, base: string): AuditClient {
  const request = createRequest(options);

  return {
    page: (filter, language, before) => request<AuditPage>("GET", `${base}${query({ ...filter, lang: language, before })}`),
    exportUrl: (format, filter, language) => `${base}/export${query({ format, ...filter, lang: language })}`,
    verify: () => request<AuditCheck>("POST", `${base}/verify`),
  };
}

/** Administration → Audit log: the organisation in the session. */
export function createAuditClient(options: AppClientOptions): AuditClient {
  return createAuditClientAt(options, "/api/app/audit");
}

/** Administration → This Askwerk → Audit log: the installation's own log. */
export function createInstallationAuditClient(options: AppClientOptions): AuditClient {
  return createAuditClientAt(options, "/api/app/installation/audit");
}

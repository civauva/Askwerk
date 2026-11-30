// SPDX-License-Identifier: AGPL-3.0-only
import { createRequest, type AppClientOptions } from "./client";

export type DomainStatus = "pending" | "verified" | "failed";

/** An organisation's own domain (AWK-7): the two DNS records to set, and what the last check found. */
export interface DomainItem {
  readonly id: string;
  readonly hostname: string;
  readonly status: DomainStatus;
  readonly isPrimary: boolean;
  readonly cnameTarget: string;
  readonly txtName: string;
  readonly txtValue: string;
  readonly cnameFound: boolean;
  readonly txtFound: boolean;
  readonly createdAt: string;
  readonly checkedAt: string | null;
  readonly verifiedAt: string | null;
}

export interface DomainList {
  /** The instance's own address; primary while no domain is. */
  readonly system: { readonly hostname: string; readonly isPrimary: boolean };
  readonly items: readonly DomainItem[];
}

/** Settings → Domains (AWK-7, W12 A). */
export interface DomainsClient {
  list(): Promise<DomainList>;
  /** 400 with errors.hostname, or 409 domain-taken. */
  add(hostname: string): Promise<DomainItem>;
  verify(id: string): Promise<DomainItem>;
  /** A verified domain, or null for the system address. */
  setPrimary(id: string | null): Promise<void>;
  remove(id: string): Promise<void>;
  /** The websites that may show the surveys in a frame; none switches embedding off. */
  embedding(): Promise<string[]>;
  /** 400 with errors.origins: origin-invalid or too-many-origins. */
  setEmbedding(origins: readonly string[]): Promise<void>;
  /** The websites that may show the designer and Results (AWK-13); none switches it off. */
  designerEmbedding(): Promise<string[]>;
  setDesignerEmbedding(origins: readonly string[]): Promise<void>;
  /** The host look drop-in components follow (W37); null when not set. */
  hostLook(): Promise<HostLookSettings | null>;
  /** Keeps the host look; all null clears it. 400 look-invalid. */
  setHostLook(look: HostLookSettings): Promise<HostLookSettings>;
  /** A survey's own websites, some of the organisation's; none uses them all (W21 3). */
  surveyEmbedding(surveyId: string): Promise<SurveyEmbedding>;
  setSurveyEmbedding(surveyId: string, origins: readonly string[]): Promise<void>;
}

export function createDomainsClient(options: AppClientOptions): DomainsClient {
  const request = createRequest(options);
  const at = (id: string) => `/api/app/domains/${encodeURIComponent(id)}`;

  return {
    list: () => request<DomainList>("GET", "/api/app/domains"),
    add: (hostname) => request<DomainItem>("POST", "/api/app/domains", { hostname }),
    verify: (id) => request<DomainItem>("POST", `${at(id)}/verify`),
    setPrimary: (id) => request("PUT", "/api/app/domains/primary", { domainId: id }),
    remove: (id) => request("DELETE", at(id)),
    embedding: () => request<{ origins: string[] }>("GET", "/api/app/embedding").then((answer) => answer.origins),
    setEmbedding: (origins) => request("PUT", "/api/app/embedding", { origins }),
    hostLook: () => request<{ hostLook?: HostLookSettings | null }>("GET", "/api/app/embedding").then((answer) => answer.hostLook ?? null),
    setHostLook: (look) => request<HostLookSettings>("PUT", "/api/app/embedding/host-look", look),
    designerEmbedding: () => request<{ designerOrigins: string[] }>("GET", "/api/app/embedding").then((answer) => answer.designerOrigins),
    setDesignerEmbedding: (origins) => request("PUT", "/api/app/embedding", { designerOrigins: origins }),
    surveyEmbedding: (surveyId) => request<SurveyEmbedding>("GET", `/api/app/surveys/${encodeURIComponent(surveyId)}/embed-origins`),
    setSurveyEmbedding: (surveyId, origins) => request("PUT", `/api/app/surveys/${encodeURIComponent(surveyId)}/embed-origins`, { origins }),
  };
}

/** A survey's websites and the organisation's to choose from. */
export interface SurveyEmbedding {
  readonly origins: string[];
  readonly organisation: string[];
}

/** What an embedded session shows: the designer, Results, the survey list, one key result (W37) or one person's answers (W48). */
export type EmbedView = "designer" | "results" | "list" | "result" | "person";

/** An embedded session of the designer or Results (AWK-13): its bearer token stays in memory. */
export interface EmbedSession {
  readonly token: string;
  readonly expiresAt: string;
  readonly endsAt: string;
  readonly surveyId: string;
  readonly view: EmbedView;
  readonly language: string | null;
}

/** Starts an embedded session from the host's token; failures are ApiError with code token-invalid, embedding-off, no-access, survey-not-found or person-missing. */
export function startEmbedSession(options: AppClientOptions, token: string, view: EmbedView): Promise<EmbedSession> {
  return createRequest(options)<EmbedSession>("POST", "/api/app/embed/session", { token, view });
}

/** Renews an embedded session's token for another hour, never past its end. */
export function renewEmbedSession(options: AppClientOptions): Promise<{ expiresAt: string; endsAt: string }> {
  return createRequest(options)<{ expiresAt: string; endsAt: string }>("POST", "/api/app/embed/session/renew");
}

/** One survey's key result (W37, <askwerk-result>): the question by its variable, else the key question. */
export interface SurveyKeyResult {
  readonly title: string;
  readonly responses: number;
  readonly complete: number;
  readonly key: import("./surveys").KeyResult | null;
}

export function getKeyResult(options: AppClientOptions, surveyId: string, question?: string | null): Promise<SurveyKeyResult> {
  return createRequest(options)<SurveyKeyResult>("GET", `/api/app/surveys/${encodeURIComponent(surveyId)}/key-result${question ? `?question=${encodeURIComponent(question)}` : ""}`);
}

/** One person's questionnaires (W48, <askwerk-person>): the person comes from the session, never from the address. */
export interface PersonResponses {
  readonly person: string;
  readonly items: readonly PersonResponseItem[];
}

export interface PersonResponseItem {
  readonly id: string;
  readonly surveyId: string;
  readonly survey: string;
  readonly status: "complete" | "partial";
  readonly startedAt: string;
  readonly completedAt?: string | null;
  readonly answered: number;
  readonly questions: number;
}

/** One of the person's questionnaires, read-only: every question with the answer as given. */
export interface PersonResponse {
  readonly id: string;
  readonly surveyId: string;
  readonly survey: string;
  readonly status: "complete" | "partial";
  readonly language: string;
  readonly startedAt: string;
  readonly completedAt?: string | null;
  readonly answers: readonly PersonAnswer[];
}

/** A question and the person's answer: a scale with its range, the chosen options, text, or none. */
export interface PersonAnswer {
  readonly id: string;
  /** Its number among the questions; null for the privacy notice, which takes none (AWK-101). */
  readonly number: number | null;
  readonly text: string;
  readonly kind: "scale" | "choice" | "text" | "none";
  readonly value?: string | null;
  readonly chosen?: readonly string[] | null;
  readonly scale?: { readonly min: number; readonly max: number; readonly value: number } | null;
}

export function getPersonResponses(options: AppClientOptions): Promise<PersonResponses> {
  return createRequest(options)<PersonResponses>("GET", "/api/app/embed/person");
}

export function getPersonResponse(options: AppClientOptions, responseId: string): Promise<PersonResponse> {
  return createRequest(options)<PersonResponse>("GET", `/api/app/embed/person/responses/${encodeURIComponent(responseId)}`);
}

/** The host look (W37): accent, background, font and corners in px; null where not set. */
export interface HostLookSettings {
  accent: string | null;
  background: string | null;
  font: string | null;
  radius: number | null;
}

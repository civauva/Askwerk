// SPDX-License-Identifier: AGPL-3.0-only
import { createRequest, type AppClientOptions } from "./client";

/** What a file delivery moves (W49, AWK-105). */
export type FileDeliveryKind = "answers" | "links" | "people";

export type FileDeliveryTarget = "sftp" | "email" | "upload";

/** hourly; daily at a time; soon after something new (every few minutes). */
export type FileDeliverySchedule = "hourly" | "daily" | "soon";

export type FileDeliveryStatus = "ok" | "nothing" | "warning" | "failed";

/** The file personal links come in (AWK-111): a ZIP with QR codes, or one CSV with chosen columns. */
export type LinksFile = "zip" | "csv";

/** A column of the personal-links CSV: what it shows (externalId, firstName, lastName, name, email, language, link, token or field:<name>) and its heading. */
export interface LinkColumn {
  readonly source: string;
  readonly heading: string;
}

/** What a column of a fetched people list holds (AWK-127). */
export type PeopleColumnRole = "email" | "name" | "firstName" | "lastName" | "language" | "birthdate" | "street" | "zip" | "city" | "externalId" | "customerId" | "token" | "field" | "skip";

/** A column of a fetched people list set by hand (AWK-127): its header, what it holds, and for a field its name. */
export interface PeopleColumn {
  readonly header: string;
  readonly role: PeopleColumnRole;
  readonly field?: string | null;
}

/** A file delivery as Connections → File deliveries shows it; never its secret. */
export interface FileDeliveryItem {
  readonly id: string;
  readonly name: string;
  readonly kind: FileDeliveryKind;
  readonly surveyId: string;
  readonly surveyTitle: string;
  readonly format: "csv" | "excel";
  readonly layout: "wide" | "long" | null;
  readonly values: "labels" | "codes" | "both" | null;
  readonly language: string | null;
  readonly sendInvitations: boolean;
  readonly target: FileDeliveryTarget;
  readonly sftpHost: string | null;
  readonly sftpPort: number;
  readonly sftpUser: string | null;
  readonly sftpFolder: string | null;
  readonly hasSecret: boolean;
  /** The SFTP server's key, pinned on the first connection. */
  readonly hostKey: string | null;
  readonly emailTo: string | null;
  readonly schedule: FileDeliverySchedule;
  /** HH:mm, in the installation's time zone. */
  readonly dailyAt: string | null;
  readonly paused: boolean;
  readonly nextRunAt: string | null;
  readonly lastRunAt: string | null;
  readonly lastStatus: FileDeliveryStatus | null;
  readonly lastMessage: string | null;
  /** Personal links: zip or csv; null for other kinds. */
  readonly linksFile: LinksFile | null;
  /** Personal links as CSV: the columns in order. */
  readonly linkColumns: readonly LinkColumn[];
  /** Personal links as CSV: ";", "," or a tab. */
  readonly separator: string | null;
  readonly headingRow: boolean;
  /** Fetch people: the columns set by hand; every other column is guessed (AWK-127). */
  readonly peopleColumns?: readonly PeopleColumn[];
}

/** A run of a delivery, for its activity. */
export interface FileDeliveryRun {
  readonly at: string;
  readonly status: FileDeliveryStatus;
  readonly test: boolean;
  readonly rows: number;
  readonly fileName: string | null;
  readonly message: string;
}

/** What, where and when. */
export interface FileDeliveryRequest {
  name: string;
  kind: FileDeliveryKind;
  surveyId: string;
  format: "csv" | "excel";
  layout?: "wide" | "long";
  values?: "labels" | "codes" | "both";
  language?: string | null;
  sendInvitations?: boolean;
  target: FileDeliveryTarget;
  sftpHost?: string;
  sftpPort?: number;
  sftpUser?: string;
  sftpFolder?: string;
  /** Password or private key; stored encrypted, never shown again; empty keeps the old one. */
  secret?: string;
  emailTo?: string;
  schedule: FileDeliverySchedule;
  dailyAt?: string;
  linksFile?: LinksFile;
  linkColumns?: readonly LinkColumn[];
  separator?: string;
  headingRow?: boolean;
  peopleColumns?: readonly PeopleColumn[];
}

/** Connections → File deliveries (W49, AWK-105): owners and admins only; failures are ApiError (400 at the field, 403, 409 deliveries-too-many). */
export interface FileDeliveriesClient {
  list(): Promise<FileDeliveryItem[]>;
  get(id: string): Promise<{ delivery: FileDeliveryItem; runs: FileDeliveryRun[] }>;
  create(request: FileDeliveryRequest): Promise<FileDeliveryItem>;
  change(id: string, request: FileDeliveryRequest): Promise<FileDeliveryItem>;
  /** Sends a test file now (people in: looks into the folder); the result shows as the last run. */
  test(id: string): Promise<void>;
  /** Runs it now, as if it were planned. */
  run(id: string): Promise<void>;
  pause(id: string, paused: boolean): Promise<FileDeliveryItem>;
  /** Forgets the pinned SFTP key; the next connection pins the server's new one. */
  trustNewKey(id: string): Promise<FileDeliveryItem>;
  remove(id: string): Promise<void>;
  /** Uploads a list to a Fetch people delivery (AWK-127): read with its columns and invited; 400 not-a-list, file-type, file-too-large; 409 paused, not-published. */
  uploadList(id: string, file: File): Promise<PeopleUploadResult>;
}

/** What an uploaded list did, as its run says it. */
export interface PeopleUploadResult {
  readonly status: "ok" | "warning";
  readonly people: number;
  readonly message: string;
}

export function createFileDeliveriesClient(options: AppClientOptions): FileDeliveriesClient {
  const request = createRequest(options);
  const at = (id: string) => `/api/app/file-deliveries/${encodeURIComponent(id)}`;

  return {
    list: () => request<{ items: FileDeliveryItem[] }>("GET", "/api/app/file-deliveries").then((answer) => answer.items),
    get: (id) => request<{ delivery: FileDeliveryItem; runs: FileDeliveryRun[] }>("GET", at(id)),
    create: (body) => request<FileDeliveryItem>("POST", "/api/app/file-deliveries", body),
    change: (id, body) => request<FileDeliveryItem>("PUT", at(id), body),
    test: (id) => request("POST", `${at(id)}/test`),
    run: (id) => request("POST", `${at(id)}/run`),
    pause: (id, paused) => request<FileDeliveryItem>("PUT", `${at(id)}/paused`, { paused }),
    trustNewKey: (id) => request<FileDeliveryItem>("POST", `${at(id)}/trust-new-key`),
    remove: (id) => request("DELETE", at(id)),
    uploadList: (id, file) => {
      const form = new FormData();
      form.append("file", file);
      return request<PeopleUploadResult>("POST", `${at(id)}/lists`, form);
    },
  };
}

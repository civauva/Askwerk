// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, createRequest, type AppClientOptions } from "./client";

export type BackupFrequency = "off" | "daily" | "weekly";

export type BackupTarget = "server" | "sftp";

/** The backup settings as the Backups page shows them (W61, AWK-108); never a secret. */
export interface BackupSchedule {
  readonly frequency: BackupFrequency;
  /** HH:mm, in the installation's time zone. */
  readonly at: string;
  /** 0 (Sunday) to 6, for weekly backups. */
  readonly weekday: number;
  readonly keep: number;
  readonly target: BackupTarget;
  readonly sftpHost: string | null;
  readonly sftpPort: number;
  readonly sftpUser: string | null;
  readonly sftpFolder: string | null;
  readonly hasSftpSecret: boolean;
  readonly hasPassword: boolean;
}

export type BackupStatus = "running" | "done" | "failed";

/** One backup in the list. */
export interface BackupItem {
  readonly id: string;
  readonly createdAt: string;
  readonly finishedAt: string | null;
  readonly size: number | null;
  readonly target: BackupTarget;
  readonly by: "schedule" | "person";
  readonly byName: string | null;
  readonly status: BackupStatus;
  /** Why it failed: sign-in-failed, host-unreachable, host-key-changed, folder-missing, not-allowed, database-dump-failed, disk, interrupted, failed. */
  readonly error: string | null;
  readonly encrypted: boolean;
  readonly fileName: string;
}

export interface BackupsPage {
  readonly schedule: BackupSchedule;
  /** The next scheduled backup; null when the schedule is off. */
  readonly next: string | null;
  /** Newest first. */
  readonly items: readonly BackupItem[];
}

/** The settings to save. sftpSecret and password: null keeps the stored one; an empty password removes it. */
export interface BackupScheduleRequest {
  frequency: BackupFrequency;
  at: string;
  weekday: number;
  keep: number;
  target: BackupTarget;
  sftpHost: string | null;
  sftpPort: number;
  sftpUser: string | null;
  sftpFolder: string | null;
  sftpSecret: string | null;
  password: string | null;
}

/** Administration → This Askwerk → Backups (W61, AWK-108): installation administrators only; failures are ApiError (400 at the field or with a code, 403, 409 already-running). */
export interface BackupsClient {
  get(): Promise<BackupsPage>;
  saveSchedule(request: BackupScheduleRequest): Promise<void>;
  /** Starts a backup; it shows as running in the list until done. */
  now(): Promise<void>;
  /** Tries the SFTP server; the stored secret is used when none is given. */
  testSftp(request: Pick<BackupScheduleRequest, "sftpHost" | "sftpPort" | "sftpUser" | "sftpFolder" | "sftpSecret">): Promise<void>;
  /** Where the browser downloads a backup from; streamed, so a large backup never sits in memory. */
  downloadUrl(id: string): string;
  remove(id: string): Promise<void>;
}

export function createBackupsClient(options: AppClientOptions): BackupsClient {
  const request = createRequest(options);
  const base = "/api/app/installation/backups";

  return {
    get: () => request<BackupsPage>("GET", base),
    saveSchedule: (body) => request("PUT", `${base}/schedule`, body),
    now: () => request("POST", `${base}/now`),
    testSftp: (body) => request("POST", `${base}/test-sftp`, body),
    downloadUrl: (id) => `${base}/${encodeURIComponent(id)}/download`,
    remove: (id) => request("DELETE", `${base}/${encodeURIComponent(id)}`),
  };
}

/** What is in a backup, as the setup wizard shows it before a restore (W61 C). */
export interface RestoreFacts {
  readonly askwerkVersion: string;
  /** This Askwerk; when newer, the data is updated after the restore. */
  readonly thisVersion: string;
  readonly createdAt: string;
  readonly instanceName: string;
  readonly counts: { readonly organisations: number; readonly people: number; readonly surveys: number; readonly responses: number; readonly files: number };
  readonly encrypted: boolean;
  readonly size: number;
}

/** How a restore goes (W61 D). */
export interface RestoreProgress {
  readonly state: "idle" | "running" | "done" | "failed";
  readonly step: "files" | "database" | "restarting" | null;
  readonly filesDone: number;
  readonly filesTotal: number;
  readonly error: string | null;
}

/**
 * Restoring a backup in the setup wizard of a fresh Askwerk (W61 B–D, AWK-108). Failures are ApiError with
 * problem.code: not-a-backup, password-required, password-wrong, damaged, newer (with version and thisVersion),
 * data-key-differs, upload-missing; 404 once this Askwerk is set up.
 */
export interface RestoreClient {
  /** Sends the backup file; answers the token that names it. */
  upload(file: Blob): Promise<string>;
  check(token: string, password: string | null): Promise<RestoreFacts>;
  start(token: string, password: string | null): Promise<void>;
  progress(): Promise<RestoreProgress>;
  /** True once Askwerk has restarted on the restored data: setup is no longer needed. */
  isBack(): Promise<boolean>;
}

export function createRestoreClient(options: AppClientOptions): RestoreClient {
  const request = createRequest(options);
  const fetchFunction = options.fetch ?? globalThis.fetch.bind(globalThis);
  const base = "/api/app/setup/restore";

  return {
    // The backup goes as the request body: no form, no size limit but the server's disk.
    upload: async (file) => {
      const response = await fetchFunction(`${options.baseUrl ?? ""}${base}/upload`, { method: "PUT", body: file, headers: { "Content-Type": "application/octet-stream", Accept: "application/json" }, credentials: "same-origin" });

      if (!response.ok) {
        throw new ApiError(response.status, undefined, `PUT ${base}/upload failed with ${response.status}.`);
      }

      return ((await response.json()) as { token: string }).token;
    },
    check: (token, password) => request<RestoreFacts>("POST", `${base}/check`, { token, password }),
    start: (token, password) => request("POST", `${base}/start`, { token, password }),
    progress: () => request<RestoreProgress>("GET", `${base}/progress`),
    isBack: () =>
      request("GET", "/api/app/setup").then(
        () => false,
        (error: unknown) => error instanceof ApiError && error.status === 404,
      ),
  };
}

// SPDX-License-Identifier: AGPL-3.0-only
import { createRequest, type AppClientOptions, type StatusResponse } from "./client";
import type { components } from "./schema";

type Schemas = components["schemas"];

/** The running version and the notes of every version, newest first (W51, AWK-84). */
export type Releases = Schemas["ReleasesResponse"];
/** The notes of one version. */
export type Release = Schemas["ReleaseResponse"];
/** One point of a version's notes. */
export type ReleasePoint = Schemas["ReleasePointResponse"];

/** Versions and release notes (W51, AWK-84). */
export interface ReleasesClient {
  /** The notes in a language (English where it is missing). */
  list(language: string): Promise<Releases>;
  /** Remembers on the server that the person has seen this version's What's new. */
  saveSeenVersion(version: string): Promise<void>;
  /** The version the server runs right now, from the status every open app may read; it changes with an update. */
  runningVersion(): Promise<string>;
}

export function createReleasesClient(options: AppClientOptions): ReleasesClient {
  const request = createRequest(options);

  return {
    list: (language) => request<Releases>("GET", `/api/app/releases?language=${encodeURIComponent(language)}`),
    saveSeenVersion: (version) => request("PUT", "/api/app/account/seen-version", { version }),
    runningVersion: () => request<StatusResponse>("GET", "/api/app/status").then((status) => status.version),
  };
}

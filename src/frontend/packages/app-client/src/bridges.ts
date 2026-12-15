// SPDX-License-Identifier: AGPL-3.0-only
import { createRequest, type AppClientOptions } from "./client";

/** The starts a mapping comes from (W51, AWK-107); every step can be changed afterwards. */
export type BridgeRecipeKind = "one-table" | "head-rows" | "crm" | "wide" | "files" | "own" | "people";

/** The whole vocabulary of a mapping. */
export type BridgeStepKind = "find" | "create" | "update" | "each-answer" | "translate" | "copy" | "file" | "sql";

export type BridgeRunStatus = "ok" | "nothing" | "warning" | "failed";

/** A column as the bridge reported it: never data, only names and kinds. */
export interface BridgeColumn {
  readonly name: string;
  readonly type: "text" | "number" | "date" | "other";
  /** Not null and without a default: a mapping must fill it. */
  readonly required: boolean;
  /** Filled by the database (identity, auto increment, computed). */
  readonly generated: boolean;
}

export interface BridgeTable {
  readonly name: string;
  readonly columns: readonly BridgeColumn[];
}

/** A database the bridge reaches; its password stays on the bridge. */
export interface BridgeConnection {
  readonly name: string;
  readonly provider: "sqlserver" | "postgresql" | "mysql" | string;
  readonly version: string | null;
  readonly reachable: boolean;
  readonly error: string | null;
  readonly tables: readonly BridgeTable[];
}

/** A folder the bridge writes files into: a path it reaches, or an SFTP server; passwords stay on the bridge. */
export interface BridgeFolder {
  readonly name: string;
  readonly kind: "folder" | "sftp" | string;
  readonly reachable: boolean;
  readonly error: string | null;
}

export interface BridgeItem {
  readonly id: string;
  readonly name: string;
  readonly version: string | null;
  readonly lastSeenAt: string | null;
  /** Seen in the last three minutes. */
  readonly running: boolean;
  readonly reportedAt: string | null;
  readonly customSql: boolean;
  readonly connections: readonly BridgeConnection[];
  readonly folders: readonly BridgeFolder[];
}

/** Where a value comes from: response.id, participant.externalId, answer.value, fixed, step:person.id, question:SAT, … */
export interface BridgeColumnMap {
  column: string;
  from: string;
  /** The text, for from = fixed; {response.id} and the like are filled in. */
  text?: string | null;
}

/** One step. Each kind uses some of the fields. */
export interface BridgeStep {
  kind: BridgeStepKind;
  /** Its result's name, which later steps use: step:person.id. */
  name: string;
  title?: string | null;
  table?: string | null;
  columns?: BridgeColumnMap[] | null;
  /** Find: the columns it looks by. */
  where?: BridgeColumnMap[] | null;
  /** Find: skip, stop, continue or create. */
  missing?: "skip" | "stop" | "continue" | "create" | null;
  /** Find: the column read as its result; Create, Copy from, For each answer: the key the database fills. */
  key?: string | null;
  /** Update and Copy from: the earlier step; Translate: the value translated. */
  of?: string | null;
  values?: { from: string; to: string }[] | null;
  otherwise?: "keep" | "empty" | null;
  /** For each answer: variable or question; Write a file: response, round or day; Custom SQL: response or answer. */
  per?: string | null;
  questions?: { question: string; code: string }[] | null;
  others?: "write" | "text" | "skip" | null;
  folder?: string | null;
  format?: "csv" | "xlsx" | null;
  fileName?: string | null;
  rows?: "response" | "answer" | null;
  sql?: string | null;
}

/** When a Fetch people mapping runs (W62, AWK-111): only with Run now, every hour, or every day at a time. */
export type PeopleSchedule = "manual" | "hourly" | "daily";

/** Fetch people (W62, AWK-111): which rows of a table or view become people of the mapping's one survey. */
export interface PeopleSettings {
  table: string;
  /** Joined with AND; a column is one of its values. None reads every row. */
  where: { column: string; values: string[] }[];
  /** The column that finds a person again on the next run; required. */
  externalId: string;
  firstName?: string | null;
  lastName?: string | null;
  /** Without one the person is invited by letter: a link only. */
  email?: string | null;
  language?: string | null;
  /** A column with the link's token; Askwerk makes one when empty. */
  token?: string | null;
  /** Columns that travel with the person as fields, and come back with each response. */
  fields: { column: string; name: string }[];
  /** Send invitation emails to new people; otherwise links only. */
  send: boolean;
  schedule: PeopleSchedule;
  /** Daily: HH:mm, in the organisation's time zone. */
  at?: string | null;
}

export interface BridgeSettings {
  recipe: BridgeRecipeKind;
  steps: BridgeStep[];
  /** replace: a changed response replaces its rows; once: each response is written once. */
  onChange: "replace" | "once";
  /** Fetch people only (recipe "people"). */
  people?: PeopleSettings | null;
}

export interface BridgeMappingItem {
  readonly id: string;
  readonly bridgeId: string;
  readonly name: string;
  readonly connection: string;
  readonly settings: BridgeSettings;
  readonly surveys: readonly { readonly id: string; readonly title: string }[];
  readonly paused: boolean;
  readonly testWaiting: boolean;
  readonly lastRunAt: string | null;
  readonly lastStatus: BridgeRunStatus | null;
  readonly lastMessage: string | null;
  /** The saved version. */
  readonly version: number;
  /** Writing the skipped and failed again was asked for and not yet done. */
  readonly replayWaiting: boolean;
  /** Fetch people: Run now was pressed and the bridge has not run yet. */
  readonly runWaiting: boolean;
}

/** What a Fetch people run counted (W62, AWK-111). */
export interface BridgePeopleCounts {
  readonly matched: number;
  /** New people; a test: would be. */
  readonly invited: number;
  /** Already in the survey; they keep their link. */
  readonly updated: number;
  readonly refused: readonly { readonly row: number; readonly code: string }[] | null;
  /** A test: the first 5 rows, so the columns can be checked. */
  readonly sample: readonly { readonly externalId: string | null; readonly firstName: string | null; readonly lastName: string | null; readonly email: string | null; readonly fields: Readonly<Record<string, string>> | null }[] | null;
}

export interface BridgeRun {
  readonly at: string;
  readonly status: BridgeRunStatus;
  readonly test: boolean;
  readonly written: number;
  readonly failed: number;
  readonly message: string;
  readonly version: number;
  /** Fetch people runs only. */
  readonly people?: BridgePeopleCounts | null;
}

/** What happened to one response. */
export interface BridgeWrite {
  readonly responseId: string;
  readonly surveyId: string;
  readonly surveyTitle: string;
  readonly name: string | null;
  readonly externalId: string | null;
  readonly email: string | null;
  readonly completedAt: string | null;
  readonly status: "written" | "skipped" | "failed";
  readonly message: string | null;
  readonly rows: number;
  readonly version: number;
  readonly at: string;
}

export interface BridgeVersion {
  readonly number: number;
  readonly name: string;
  readonly connection: string;
  readonly settings: BridgeSettings;
  readonly surveyIds: readonly string[];
  /** "from the recipe CRM style", "back to v2", or empty. */
  readonly note: string;
  readonly savedBy: string | null;
  readonly savedAt: string;
}

export interface BridgeMappingDetail {
  readonly mapping: BridgeMappingItem;
  readonly runs: readonly BridgeRun[];
  readonly writes: readonly BridgeWrite[];
  readonly stats: { readonly writtenToday: number; readonly waiting: number; readonly skipped: number; readonly failed: number; readonly lastRunAt: string | null };
  readonly versions: readonly BridgeVersion[];
}

export interface BridgeMappingRequest {
  bridgeId: string;
  name: string;
  connection: string;
  settings: BridgeSettings;
  surveyIds: string[];
  /** What the version says about itself, e.g. "from the recipe CRM style". */
  note?: string | null;
}

export interface BridgeProblem {
  readonly field: string;
  readonly code: string;
}

export interface BridgePreviewTable {
  readonly step: string;
  readonly kind: "find" | "insert" | "update" | "file" | "sql";
  /** The table, or the file's name. */
  readonly table: string;
  readonly columns: readonly string[];
  /** "→ person.id" for a value from the lead system, "new" for a new key. */
  readonly rows: readonly (readonly (string | null)[])[];
}

/** What the steps would do for a real response; nothing is written. */
export interface BridgePreview {
  readonly response: { readonly id: string; readonly externalId: string | null; readonly email: string | null; readonly completedAt: string | null } | null;
  readonly completed: number;
  readonly tables: readonly BridgePreviewTable[];
  readonly problems: readonly BridgeProblem[];
  /** Per step, the survey's questions it does not map yet. */
  readonly unmapped: Readonly<Record<string, readonly string[]>>;
  /** The survey's questions, by their codes. */
  readonly questions: readonly string[];
  /** The names of the fields the survey's people came with, for `field:<name>` values (AWK-110). */
  readonly fields: readonly string[];
}

/** A recipe the organisation keeps, saved from a mapping or imported from a file. */
export interface BridgeRecipe {
  readonly id: string;
  readonly name: string;
  readonly settings: BridgeSettings;
  readonly createdAt: string;
}

/** Connections → Bridges (W50, W51): owners and admins only; failures are ApiError (400 at the field, 403, 404, 409 too many). */
export interface BridgesClient {
  list(): Promise<{ bridges: BridgeItem[]; mappings: BridgeMappingItem[] }>;
  /** Pairs the bridge that shows this code. */
  pair(code: string, name: string): Promise<BridgeItem>;
  rename(id: string, name: string): Promise<BridgeItem>;
  /** Its key stops at once; its mappings go. */
  remove(id: string): Promise<void>;
  mapping(id: string): Promise<BridgeMappingDetail>;
  createMapping(request: BridgeMappingRequest): Promise<BridgeMappingItem>;
  /** Saves a new version. */
  changeMapping(id: string, request: BridgeMappingRequest): Promise<BridgeMappingItem>;
  /** Saves an earlier version again as the newest. */
  restoreVersion(id: string, number: number): Promise<BridgeMappingItem>;
  pauseMapping(id: string, paused: boolean): Promise<BridgeMappingItem>;
  /** The bridge writes the newest responses and rolls back; the result shows as the newest run. */
  testMapping(id: string): Promise<void>;
  /** The bridge writes the skipped and failed responses again. */
  replayMapping(id: string): Promise<void>;
  /** Fetch people: the bridge reads and invites now. */
  runMapping(id: string): Promise<void>;
  removeMapping(id: string): Promise<void>;
  preview(request: { bridgeId: string; connection: string; settings: BridgeSettings; surveyId: string; skip?: number }): Promise<BridgePreview>;
  recipes(): Promise<BridgeRecipe[]>;
  createRecipe(name: string, settings: BridgeSettings): Promise<BridgeRecipe>;
  removeRecipe(id: string): Promise<void>;
}

export function createBridgesClient(options: AppClientOptions): BridgesClient {
  const request = createRequest(options);
  const bridge = (id: string) => `/api/app/bridges/${encodeURIComponent(id)}`;
  const mapping = (id: string) => `/api/app/bridges/mappings/${encodeURIComponent(id)}`;

  return {
    list: () => request<{ bridges: BridgeItem[]; mappings: BridgeMappingItem[] }>("GET", "/api/app/bridges"),
    pair: (code, name) => request<BridgeItem>("POST", "/api/app/bridges", { code, name }),
    rename: (id, name) => request<BridgeItem>("PUT", bridge(id), { name }),
    remove: (id) => request("DELETE", bridge(id)),
    mapping: (id) => request<BridgeMappingDetail>("GET", mapping(id)),
    createMapping: (body) => request<BridgeMappingItem>("POST", "/api/app/bridges/mappings", body),
    changeMapping: (id, body) => request<BridgeMappingItem>("PUT", mapping(id), body),
    restoreVersion: (id, number) => request<BridgeMappingItem>("POST", `${mapping(id)}/versions/${number}/restore`),
    pauseMapping: (id, paused) => request<BridgeMappingItem>("PUT", `${mapping(id)}/paused`, { paused }),
    testMapping: (id) => request("POST", `${mapping(id)}/test`),
    replayMapping: (id) => request("POST", `${mapping(id)}/replay`),
    runMapping: (id) => request("POST", `${mapping(id)}/run`),
    removeMapping: (id) => request("DELETE", mapping(id)),
    preview: (body) => request<BridgePreview>("POST", "/api/app/bridges/mappings/preview", body),
    recipes: () => request<BridgeRecipe[]>("GET", "/api/app/bridges/recipes"),
    createRecipe: (name, settings) => request<BridgeRecipe>("POST", "/api/app/bridges/recipes", { name, settings }),
    removeRecipe: (id) => request("DELETE", `/api/app/bridges/recipes/${encodeURIComponent(id)}`),
  };
}

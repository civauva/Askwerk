// SPDX-License-Identifier: AGPL-3.0-only
import { pictureUrl } from "./run";
import { createRequest, type AppClientOptions } from "./client";

/** A theme as stored; the tokens stay opaque here, packages/schema types them. */
export interface StoredTheme<TTokens = unknown> {
  readonly id: string;
  readonly name: string;
  readonly isDefault: boolean;
  readonly tokens: TTokens;
  /** How many kits and surveys use it (W49c); in the list only. */
  readonly usedBy?: { readonly kits: number; readonly surveys: number } | null;
  /** The partner that gives this theme (W52); read-only here. */
  readonly from?: string | null;
  /** In a partner: whether it offers the theme to its customers. */
  readonly offered?: boolean | null;
}

export interface StoredAsset {
  readonly id: string;
  readonly kind: "image" | "font";
  readonly contentType: string;
  readonly size: number;
  readonly name: string;
  /** Images: pixels. */
  readonly width?: number | null;
  readonly height?: number | null;
}

/** One of Askwerk's background pictures (AWK-74): a public-domain photo with its topic and source. */
export interface AskwerkPicture {
  readonly id: string;
  readonly topic: string;
  readonly title: string;
  readonly creator?: string | null;
  readonly license: string;
  readonly source: string;
  readonly page: string;
  readonly width: number;
  readonly height: number;
}

/** Themes and uploaded files of the current organisation (AWK-17, W10 A). Errors are ApiError with the check's findings. */
export interface ThemesClient {
  list<TTokens = unknown>(): Promise<StoredTheme<TTokens>[]>;
  create(name: string, tokens: unknown): Promise<string>;
  update(themeId: string, name: string, tokens: unknown): Promise<void>;
  makeDefault(themeId: string): Promise<void>;
  /** The theme is no longer the default; the organisation then has none (AWK-99). */
  removeDefault(themeId: string): Promise<void>;
  remove(themeId: string): Promise<void>;
  upload(file: File, kind: "image" | "font"): Promise<StoredAsset>;
  /** Where the browser loads an uploaded file from (signed in). */
  assetUrl(assetId: string, width?: number): string;
  /** Askwerk's background pictures by topic (AWK-74). */
  pictures(): Promise<{ topics: string[]; items: AskwerkPicture[] }>;
  /** Copies one into the organisation's files; the new file's id. */
  usePicture(pictureId: string): Promise<string>;
  /** Its thumbnail for the picture panel. */
  pictureThumbnailUrl(pictureId: string): string;
  /** A partner offers the theme to its customers, or stops (W52); 409 not-a-partner. */
  offer(themeId: string, offered: boolean): Promise<void>;
  /** Copies a partner's theme into the organisation's own; the copy's id (W52). */
  copy(themeId: string): Promise<string>;
}

export function createThemesClient(options: AppClientOptions): ThemesClient {
  const request = createRequest(options);
  const at = (themeId: string) => `/api/app/themes/${encodeURIComponent(themeId)}`;

  return {
    list: <TTokens>() => request<{ items: StoredTheme<TTokens>[] }>("GET", "/api/app/themes").then((answer) => answer.items),
    create: (name, tokens) => request<{ id: string }>("POST", "/api/app/themes", { name, tokens }).then((created) => created.id),
    update: (themeId, name, tokens) => request("PUT", at(themeId), { name, tokens }),
    makeDefault: (themeId) => request("POST", `${at(themeId)}/default`),
    removeDefault: (themeId) => request("DELETE", `${at(themeId)}/default`),
    remove: (themeId) => request("DELETE", at(themeId)),
    upload: (file, kind) => {
      const form = new FormData();
      form.append("file", file);
      form.append("kind", kind);

      return request<StoredAsset>("POST", "/api/app/assets", form);
    },
    assetUrl: (assetId, width) => pictureUrl(assetId, width) ?? `/api/app/assets/${encodeURIComponent(assetId)}`,
    pictures: () => request<{ topics: string[]; items: AskwerkPicture[] }>("GET", "/api/app/pictures"),
    usePicture: (pictureId) => request<{ assetId: string }>("POST", `/api/app/pictures/${encodeURIComponent(pictureId)}/use`).then((used) => used.assetId),
    pictureThumbnailUrl: (pictureId) => `/api/app/pictures/${encodeURIComponent(pictureId)}/thumbnail`,
    offer: (themeId, offered) => request("POST", `${at(themeId)}/offer`, { offered }),
    copy: (themeId) => request<{ id: string }>("POST", `${at(themeId)}/copy`).then((created) => created.id),
  };
}

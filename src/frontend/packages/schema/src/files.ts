// SPDX-License-Identifier: Apache-2.0
// File uploads (AWK-102): how the kinds of files are named, offered to the browser, and how sizes are written.
// The server tells a file by its content; what is here only words things and spares a round trip.
import type { FileKind } from "./definition";

const names: Record<FileKind, readonly string[]> = {
  pictures: ["JPEG", "PNG"],
  pdf: ["PDF"],
  office: ["Word", "Excel", "PowerPoint"],
};

const accepted: Record<FileKind, readonly string[]> = {
  pictures: ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", ".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"],
  pdf: ["application/pdf", ".pdf"],
  office: [".docx", ".xlsx", ".pptx"],
};

const endings: Record<string, FileKind> = {
  jpg: "pictures",
  jpeg: "pictures",
  png: "pictures",
  webp: "pictures",
  heic: "pictures",
  heif: "pictures",
  pdf: "pdf",
  docx: "office",
  xlsx: "office",
  pptx: "office",
};

/** The kinds as people know them: "JPEG", "PNG", "PDF", "Word" … */
export function fileKindNames(kinds: readonly FileKind[]): string[] {
  return kinds.flatMap((kind) => names[kind] ?? []);
}

/** "JPEG, PNG or PDF": a list with the language's word for or before the last item. */
export function joinWithOr(items: readonly string[], or: string): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} ${or} ${items[items.length - 1]}`;
}

/** The accept attribute of a file input for the kinds; with pictures a phone offers its camera too. */
export function fileAccept(kinds: readonly FileKind[]): string {
  return kinds.flatMap((kind) => accepted[kind] ?? []).join(",");
}

/** The kind a file's name suggests; undefined for any other ending. */
export function fileKindOfName(name: string): FileKind | undefined {
  const ending = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";

  return endings[ending];
}

/** A size as people read it: "240 KB", "3.1 MB" (one decimal at most, in the language's numbers). */
export function formatFileSize(bytes: number, language: string): string {
  const megabyte = 1024 * 1024;

  if (bytes < megabyte) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  return `${new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(bytes / megabyte)} MB`;
}

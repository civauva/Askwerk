// SPDX-License-Identifier: AGPL-3.0-only
// One way to check uploads and to say why one was not used (AWK-100): pictures and fonts, in the designer, a survey's
// look and the library's themes. The server checks the content again; this only saves a useless round trip.
import { ApiError } from "@askwerk/app-client";

/** Why an upload was not used: not a file of the kind, too large, or not stored (network, server). */
export type UploadProblem = "type" | "size" | "failed";

/** What the server takes as a picture; the file chooser offers only these (no SVG). */
export const imageAccept = "image/png,image/jpeg,image/webp";
/** What the server takes as a font. */
export const fontAccept = ".woff2,.woff,.ttf,.otf";

const imageTypes = imageAccept.split(",");
const fontEndings = fontAccept.split(",");
const maxImageBytes = 5 * 1024 * 1024;
const maxFontBytes = 2 * 1024 * 1024;

/** Why a file can't be a picture before it is sent; null when it may be one. */
export function checkImage(file: File): UploadProblem | null {
  return !imageTypes.includes(file.type) ? "type" : file.size > maxImageBytes ? "size" : null;
}

/** Why a file can't be a font before it is sent; null when it may be one. */
export function checkFont(file: File): UploadProblem | null {
  return !fontEndings.some((ending) => file.name.toLowerCase().endsWith(ending)) ? "type" : file.size > maxFontBytes ? "size" : null;
}

/** Why the server refused an upload. */
export function uploadProblem(error: unknown): UploadProblem {
  const code = error instanceof ApiError ? (error.problem.errors as Record<string, readonly string[]> | undefined)?.file?.[0] : undefined;

  return code === "file-too-large" ? "size" : code === "file-type-not-allowed" || code === "file-required" ? "type" : "failed";
}

/** Checks, uploads and gives the stored id; or the problem, never an uncaught error. */
export async function uploadChecked(file: File, check: (file: File) => UploadProblem | null, upload: (file: File) => Promise<string>): Promise<{ id: string } | { problem: UploadProblem }> {
  const early = check(file);

  if (early !== null) {
    return { problem: early };
  }

  try {
    return { id: await upload(file) };
  } catch (error) {
    return { problem: uploadProblem(error) };
  }
}

/** A picture's size in pixels, told by the browser before it is sent; null where it can't tell. */
export async function pictureSize(file: File): Promise<{ width: number; height: number } | null> {
  if (typeof createImageBitmap !== "function") {
    return null;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();

    return size;
  } catch {
    return null;
  }
}

/** Whether a background picture will look cut off or blurred: a strip, upright, or small (AWK-100). */
export function oddBackground(size: { width: number; height: number }): boolean {
  return size.width > size.height * 2.5 || size.height > size.width || size.width < 1000;
}

// SPDX-License-Identifier: AGPL-3.0-only
import { newTraceparent } from "@askwerk/telemetry";
import { ApiError, type AppClientOptions, type Problem, type Request } from "./client";
import type { RunFile } from "./run";

/**
 * Attaches a file to a question as a form (AWK-102). In a browser it goes by XMLHttpRequest, the only way to see its
 * progress; tests give their own fetch and get one report at the end.
 */
export async function uploadFile(options: AppClientOptions, request: Request, path: string, questionId: string, file: File, onProgress?: (percent: number) => void, signal?: AbortSignal): Promise<RunFile> {
  const form = new FormData();
  form.append("question", questionId);
  form.append("file", file, file.name);

  if (options.fetch === undefined && typeof XMLHttpRequest !== "undefined") {
    return uploadWithProgress<RunFile>(options, path, form, onProgress, signal);
  }

  const stored = await request<RunFile>("POST", path, form);
  onProgress?.(100);

  return stored;
}

/** A file in preview (AWK-22, AWK-102): it stays in the browser under a made-up id; nothing is stored. */
export function previewFile(file: File, onProgress?: (percent: number) => void): RunFile {
  onProgress?.(100);

  return { id: `preview-${crypto.randomUUID()}`, name: file.name, size: file.size, contentType: file.type };
}

/**
 * Sends a form by XMLHttpRequest (AWK-102): fetch cannot tell how far an upload has come, XMLHttpRequest can. Like
 * every other call it carries a traceparent and reports a failure to telemetry. An abort rejects with an AbortError.
 */
export function uploadWithProgress<T>(options: AppClientOptions, path: string, form: FormData, onProgress?: (percent: number) => void, signal?: AbortSignal): Promise<T> {
  const { traceparent, traceId } = newTraceparent();

  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", (options.baseUrl ?? "") + path);
    xhr.withCredentials = true;
    xhr.setRequestHeader("Accept", "application/json");
    xhr.setRequestHeader("traceparent", traceparent);

    for (const [name, value] of Object.entries(options.headers?.() ?? {})) {
      xhr.setRequestHeader(name, value);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress?.(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      const body = parse(xhr.responseText);

      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve(body as T);
        return;
      }

      const problem = (typeof body === "object" && body !== null ? body : {}) as Problem & { traceId?: unknown };
      const serverTraceId = typeof problem.traceId === "string" ? problem.traceId : traceId;
      options.telemetry[xhr.status >= 500 ? "error" : "warn"]("api.failed", `POST ${path} ${xhr.status}`, serverTraceId);
      reject(new ApiError(xhr.status, serverTraceId, `POST ${path} failed with ${xhr.status}.`, problem));
    };

    xhr.onerror = () => {
      options.telemetry.error("api.failed", `POST ${path} network error`, traceId);
      reject(new ApiError(0, traceId, "The server could not be reached."));
    };

    xhr.onabort = () => reject(new DOMException("The upload was cancelled.", "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}

function parse(text: string): unknown {
  try {
    return text === "" ? undefined : (JSON.parse(text) as unknown);
  } catch {
    return undefined;
  }
}

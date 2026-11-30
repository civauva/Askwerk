// SPDX-License-Identifier: AGPL-3.0-only
import type { AnswerFile } from "@askwerk/app-client";

/** How a file reaches the server (AWK-102): the runner gives it, starting the response first when needed. */
export interface FileTransferCalls {
  upload(questionId: string, file: File, onProgress: (percent: number) => void, signal?: AbortSignal): Promise<AnswerFile>;
  remove(fileId: string): Promise<void>;
}

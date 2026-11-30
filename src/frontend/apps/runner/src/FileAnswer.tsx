// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type AnswerFile, type AnswerValue } from "@askwerk/app-client";
import { createTranslator, fileAccept, fileKindNames, fileKindOfName, fileMaxBytes, formatFileSize, joinWithOr, uploadCount, uploadKinds, type Question } from "@askwerk/schema";
import { useRef, useState, type DragEvent } from "react";
import type { FileTransferCalls } from "./fileTransfer";
import { fileMessages } from "./fileMessages";
import "./runner-files.css";

type Props = {
  transfer: FileTransferCalls;
  language: string;
  question: Question;
  value: AnswerValue | undefined;
  onChange: (value: AnswerValue | undefined) => void;
};

type Upload = { readonly key: number; readonly name: string; readonly percent: number; readonly controller: AbortController };

/** The badge of a file: its ending, e.g. PDF or JPG. */
const badgeOf = (name: string) => (name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).slice(0, 4).toUpperCase() : "FILE");

/**
 * A file upload (AWK-102, mockup section 2): choose or drop files, see each go up with Cancel, the files with their size
 * and Remove, and why a file cannot be added. The browser refuses what it can already tell (kind by the name, size,
 * count); the server checks the content.
 */
export default function FileAnswer({ transfer, language, question, value, onChange }: Props) {
  const t = createTranslator(fileMessages, language === "de" ? "de" : "en");
  const kinds = uploadKinds(question);
  const count = uploadCount(question);
  const files = value?.files ?? [];
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [refusals, setRefusals] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const nextKey = useRef(0);
  // Uploads finish one after another; each adds to the files as they are then, not as they were when it started.
  const current = useRef(files);
  current.current = files;

  const kindText = joinWithOr(fileKindNames(kinds), t("or"));
  const room = count - files.length - uploads.length;
  const limits = t("fileLimits", { kinds: kindText });

  const refusalFor = (name: string, code: string) =>
    code === "file-too-large" ? t("fileTooLarge", { name }) : code === "files-too-many" ? t("fileTooMany", { name, count }) : code === "file-type-not-allowed" ? t("fileRefused", { name, kinds: kindText }) : t("fileFailed", { name });

  function take(chosen: readonly File[]) {
    const refused: string[] = [];
    let left = room;

    for (const file of chosen) {
      // A phone may give a photo without an ending; its type then says what it is.
      const kind = fileKindOfName(file.name) ?? (file.type.startsWith("image/") ? "pictures" : file.type === "application/pdf" ? "pdf" : undefined);

      if (file.size > fileMaxBytes) {
        refused.push(refusalFor(file.name, "file-too-large"));
      } else if (kind === undefined || !kinds.includes(kind)) {
        refused.push(refusalFor(file.name, "file-type-not-allowed"));
      } else if (left <= 0) {
        refused.push(refusalFor(file.name, "files-too-many"));
      } else {
        left -= 1;
        send(file);
      }
    }

    setRefusals(refused);
  }

  function send(file: File) {
    const key = nextKey.current++;
    const controller = new AbortController();
    const forget = () => setUploads((all) => all.filter((each) => each.key !== key));
    setUploads((all) => [...all, { key, name: file.name, percent: 0, controller }]);

    transfer.upload(question.id, file, (percent) => setUploads((all) => all.map((each) => (each.key === key ? { ...each, percent } : each))), controller.signal).then(
      (stored) => {
        forget();
        const next = [...current.current, { id: stored.id, name: stored.name, size: stored.size }];
        current.current = next;
        onChange({ files: next });
      },
      (error: unknown) => {
        forget();

        if (!(error instanceof DOMException && error.name === "AbortError")) {
          const code = error instanceof ApiError ? (error.problem.errors?.file?.[0] ?? "") : "";
          setRefusals((all) => [...all, refusalFor(file.name, code)]);
        }
      },
    );
  }

  function remove(file: AnswerFile) {
    const next = current.current.filter((each) => each.id !== file.id);
    current.current = next;
    onChange(next.length === 0 ? undefined : { files: next });
    setRefusals([]);
    void transfer.remove(file.id);
  }

  function dropped(event: DragEvent) {
    event.preventDefault();
    take([...(event.dataTransfer?.files ?? [])]);
  }

  const empty = files.length === 0 && uploads.length === 0;
  const pictures = kinds.includes("pictures");

  return (
    <div className="run-files">
      {files.map((file) => (
        <div key={file.id} className="run-file">
          <span className="run-file__badge" aria-hidden="true">
            {badgeOf(file.name)}
          </span>
          <span className="run-file__text">
            <span className="run-file__name">{file.name}</span>
            <span className="run-file__meta">{formatFileSize(file.size, language)}</span>
          </span>
          <button type="button" className="run-file__action" aria-label={t("removeFileNamed", { name: file.name })} onClick={() => remove(file)}>
            {t("removeFile")}
          </button>
        </div>
      ))}
      {uploads.map((upload) => (
        <div key={upload.key} className="run-file run-file--busy">
          <span className="run-file__badge" aria-hidden="true">
            {badgeOf(upload.name)}
          </span>
          <span className="run-file__text">
            <span className="run-file__name">{upload.name}</span>
            <span className="run-file__meta">{t("uploading", { percent: upload.percent })}</span>
            <span className="run-file__bar" role="progressbar" aria-label={upload.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={upload.percent}>
              <i style={{ width: `${upload.percent}%` }} />
            </span>
          </span>
          <button type="button" className="run-file__action" aria-label={t("cancelUploadNamed", { name: upload.name })} onClick={() => upload.controller.abort()}>
            {t("cancelUpload")}
          </button>
        </div>
      ))}
      {room > 0 && (
        <div className={empty ? "run-drop" : "run-drop run-drop--more"} onDragOver={(event) => event.preventDefault()} onDrop={dropped}>
          <button type="button" className="run-drop__choose" aria-describedby={`q-${question.id}-limits`} onClick={() => input.current?.click()}>
            {empty ? t("chooseFile") : t("addFile")}
          </button>
          <span className="run-drop__hint" id={`q-${question.id}-limits`}>
            {empty ? `${pictures ? t("orTakePhoto") : t("orDropHere")} · ${limits}` : room === 1 ? t("filesMoreOne") : t("filesMore", { count: room })}
          </span>
          <input
            ref={input}
            type="file"
            className="run-visually-hidden"
            tabIndex={-1}
            aria-hidden="true"
            accept={fileAccept(kinds)}
            multiple={count > 1}
            onChange={(event) => {
              take([...(event.target.files ?? [])]);
              event.target.value = "";
            }}
          />
        </div>
      )}
      {refusals.length > 0 && (
        <div className="run-files__refused" role="alert">
          {refusals.map((refusal, index) => (
            <p key={index}>{refusal}</p>
          ))}
        </div>
      )}
    </div>
  );
}

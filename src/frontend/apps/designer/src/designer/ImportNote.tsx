// SPDX-License-Identifier: AGPL-3.0-only
import type { SurveyImportNote } from "@askwerk/app-client";
import type { Locale } from "@askwerk/schema";
import { useId } from "react";
import { importText } from "../surveys/importText";

/**
 * What the import from LimeSurvey or Qualtrics left to check (AWK-123, W67 C), at the top of the canvas until someone
 * closes it. A line of a question still in the survey jumps to it.
 */
export function ImportNote({
  note,
  locale,
  questionIds,
  onGo,
  onClose,
}: {
  note: SurveyImportNote;
  locale: Locale;
  /** The survey's questions by variable. */
  questionIds: ReadonlyMap<string, string>;
  onGo: (questionId: string) => void;
  /** Closes the note for everyone; missing where the survey cannot be changed. */
  onClose: (() => void) | undefined;
}) {
  const it = importText(locale);
  const id = useId();
  const source = it.source(note.source);
  const count = note.lines.length;

  return (
    <section className="designer-import-note" aria-labelledby={`${id}-head`}>
      <div className="designer-import-note__head">
        <b id={`${id}-head`}>{count === 1 ? it.t("noteHeadOne", { source }) : it.t("noteHead", { source, count })}</b>
        {onClose !== undefined && (
          <button type="button" className="designer-button designer-button--quiet" onClick={onClose}>
            {it.t("noteDone")}
          </button>
        )}
      </div>
      <ul>
        {note.lines.map((line, index) => {
          const questionId = line.question === null ? undefined : (questionIds.get(line.question) ?? splitInto(questionIds, line.question));

          return (
            <li key={index}>
              {questionId !== undefined ? (
                <button type="button" className="designer-import-note__go" aria-label={it.t("goTo", { question: line.question ?? "" })} onClick={() => onGo(questionId)}>
                  {line.question}
                </button>
              ) : (
                <code>{line.question ?? it.t("survey")}</code>
              )}
              <span>{it.line(line)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A question split into one per field (Q13 → Q13_ADULTS, Q13_KIDS): its first part. */
function splitInto(questionIds: ReadonlyMap<string, string>, variable: string): string | undefined {
  for (const [each, id] of questionIds) {
    if (each.startsWith(`${variable}_`)) {
      return id;
    }
  }

  return undefined;
}

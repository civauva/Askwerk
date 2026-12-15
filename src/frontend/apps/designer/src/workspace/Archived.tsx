// SPDX-License-Identifier: AGPL-3.0-only
import type { SurveySummary } from "@askwerk/app-client";
import { useState } from "react";
import { useFailure } from "../shell/failure";
import { TitleDialog, type WorkspaceText } from "./SurveyBar";

/** An archived survey is read-only (AWK-95): it is read, its results stay, a duplicate is where changes go. */
export function isArchived(summary: SurveySummary | null | undefined): boolean {
  return summary?.status === "archived";
}

/**
 * The calm note at the top of an archived survey (AWK-95), with Restore (AWK-100) and Duplicate: it asks for the copy's
 * title and opens the copy, a draft to change.
 */
export function ArchivedNote({
  t,
  title,
  onDuplicate,
  onRestore,
}: {
  t: WorkspaceText;
  title: string;
  onDuplicate?: ((title: string) => Promise<unknown>) | undefined;
  /** Brings it back into the list (AWK-100); editors only. */
  onRestore?: (() => Promise<unknown>) | undefined;
}) {
  const [asking, setAsking] = useState(false);
  const { fail } = useFailure();

  return (
    <div className="survey-archived" role="note">
      <span>{t("archivedReadOnly")}</span>
      {onRestore !== undefined && (
        <button type="button" className="designer-button designer-button--quiet" onClick={() => void onRestore().catch((error: unknown) => fail(t("notRestored"), error))}>
          {t("restore")}
        </button>
      )}
      {onDuplicate !== undefined && (
        <button type="button" className="designer-button designer-button--quiet" onClick={() => setAsking(true)}>
          {t("duplicate")}
        </button>
      )}
      {asking && onDuplicate !== undefined && (
        <TitleDialog t={t} heading={t("duplicate")} confirm={t("duplicate")} initial={t("copyOf", { title })} onCancel={() => setAsking(false)} onConfirm={(copy) =>
            onDuplicate(copy).then(
              () => setAsking(false),
              (error: unknown) => {
                fail(t("notDuplicated"), error);
                throw error;
              },
            )
          } />
      )}
    </div>
  );
}

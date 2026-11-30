// SPDX-License-Identifier: AGPL-3.0-only
import type { Locale } from "@askwerk/schema";
import { useEffect, useMemo } from "react";
import { PreviewPanel } from "../designer/Preview";
import { ApprovalSlot, useApprovals } from "./Approvals";
import { isArchived } from "./Archived";
import { useSurveySummary, type WorkspaceSurveys } from "./SurveyFrame";
import { workspaceText } from "./SurveyBar";

/**
 * Play in a tab of its own: the survey as people will see it, with the same bar as the side panel (the preview
 * note, Approve…, phone, tablet or desktop, and Restart), filling the window.
 */
export function PlayPage({ surveys, surveyId, locale }: { surveys: WorkspaceSurveys; surveyId: string; locale: Locale }) {
  const t = useMemo(() => workspaceText(locale), [locale]);
  const [summary] = useSurveySummary(surveys, surveyId);
  const [approvals, reloadApprovals] = useApprovals(surveys, surveyId);
  const title = summary?.title ?? "";

  useEffect(() => {
    document.title = title === "" ? t("play") : `${title} · ${t("play")}`;
  }, [title, t]);

  return (
    <main className="play-page" lang={locale}>
      <PreviewPanel
        t={t}
        surveyId={surveyId}
        page
        title={title}
        approval={
          summary !== null &&
          !isArchived(summary) && (
            <ApprovalSlot
              t={t}
              approvals={approvals}
              title={title}
              languages={summary.languages}
              onApprove={(note) => surveys.approve(surveyId, note).then(reloadApprovals)}
              onWithdraw={(approvalId) => surveys.withdrawApproval(surveyId, approvalId).then(reloadApprovals)}
            />
          )
        }
      />
    </main>
  );
}

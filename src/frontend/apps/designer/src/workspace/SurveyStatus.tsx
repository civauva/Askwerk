// SPDX-License-Identifier: AGPL-3.0-only
import type { SurveySummary } from "@askwerk/app-client";
import { dateText, statusTone, type StatusTone, type WorkspaceText } from "./SurveyBar";

/** What the Status section's buttons do; each one shows only where it fits (W57). */
export type StatusActions = {
  onPublish: () => void;
  onClose: () => void;
  onReopen: () => void;
  onArchive: () => void;
  onDuplicate: () => void;
  /** Brings an archived survey back into the list (AWK-100). */
  onRestore: () => void;
};

type StatusSectionProps = StatusActions & {
  t: WorkspaceText;
  summary: SurveySummary;
  /** Readers see the status without the buttons. */
  canEdit: boolean;
};

const steps = ["stepDraft", "stepPublished", "stepClosed", "stepArchived"] as const;

/** Where each status stands on the way draft → published → closed → archived. */
const stepOf: Record<StatusTone, number> = { draft: 0, changes: 1, open: 1, closed: 2, archived: 3 };

const badges = { draft: "badgeDraft", changes: "badgeChanges", open: "badgeOpen", closed: "badgeClosed", archived: "badgeArchived" } as const;

/**
 * Status at the top of the survey's settings (W57): a coloured badge, one line that says what is true, a small line of
 * facts, the four steps with the current one marked, and only the actions that fit now.
 */
export function StatusSection({ t, summary, canEdit, ...actions }: StatusSectionProps) {
  const tone = statusTone(summary);
  const current = stepOf[tone];

  return (
    <section id="status" className="survey-settings__section survey-status" aria-labelledby="survey-settings-status" tabIndex={-1} data-help="settings-status">
      <h3 id="survey-settings-status">{t("statusSection")}</h3>
      <div className="survey-status__card">
        <span className={`survey-status__badge survey-status__badge--${tone}`}>
          <span className={`survey-status-dot survey-status-dot--${tone}`} aria-hidden="true" />
          {t(badges[tone])}
        </span>
        <p className="survey-status__line">{statusLine(t, summary, tone)}</p>
        <p className="survey-status__facts">{statusFacts(t, summary, tone).join(" · ")}</p>
        <ol className="survey-status__steps" aria-label={t("statusSteps")}>
          {steps.map((step, index) => (
            <li
              key={step}
              className={index < current ? "survey-status__step survey-status__step--done" : index === current ? "survey-status__step survey-status__step--now" : "survey-status__step"}
              aria-current={index === current ? "step" : undefined}
            >
              <span className="survey-status__step-dot" aria-hidden="true" />
              {t(step)}
            </li>
          ))}
        </ol>
        {canEdit && <StatusButtons t={t} summary={summary} tone={tone} {...actions} />}
      </div>
    </section>
  );
}

function StatusButtons({ t, summary, tone, onPublish, onClose, onReopen, onArchive, onDuplicate, onRestore }: StatusActions & { t: WorkspaceText; summary: SurveySummary; tone: StatusTone }) {
  const quiet = "designer-button designer-button--quiet";
  const archive = (
    <button type="button" className={`${quiet} survey-settings__danger`} onClick={onArchive}>
      {t("archive")}
    </button>
  );
  const close = (
    <button type="button" className={quiet} onClick={onClose}>
      {t("closeForResponses")}
    </button>
  );

  switch (tone) {
    case "draft":
      return (
        <div className="survey-status__actions">
          <button type="button" className="designer-button designer-button--primary" onClick={onPublish}>
            {t("publishOpen")}
          </button>
          <small>{t("publishHint")}</small>
        </div>
      );
    case "changes":
      return (
        <div className="survey-status__actions">
          <button type="button" className="designer-button designer-button--primary" onClick={onPublish}>
            {t("publishChangesOpen")}
          </button>
          {close}
        </div>
      );
    case "open":
      return (
        <div className="survey-status__actions">
          {close}
          {archive}
        </div>
      );
    case "closed":
      return (
        <div className="survey-status__actions">
          <button type="button" className={quiet} onClick={onReopen}>
            {t("reopen")}
          </button>
          {archive}
          {closedByDate(summary) && <small>{t("reopenRemovesDate")}</small>}
        </div>
      );
    case "archived":
      return (
        <div className="survey-status__actions">
          <button type="button" className={quiet} onClick={onRestore}>
            {t("restore")}
          </button>
          <button type="button" className={quiet} onClick={onDuplicate}>
            {t("duplicate")}
          </button>
          <small>{summary.publishedVersion == null ? t("restoreDraftHint") : t("restoreHint")}</small>
        </div>
      );
  }
}

/** Whether a passed closing date closed the survey, rather than a hand. */
function closedByDate(summary: SurveySummary): boolean {
  const closesAt = summary.closesAt ?? null;

  return summary.status === "closed" && closesAt !== null && Date.parse(closesAt) <= Date.now();
}

const day = { day: "numeric", month: "short", year: "numeric" } as const;

/** The one line in plain words: what is true now. */
function statusLine(t: WorkspaceText, summary: SurveySummary, tone: StatusTone): string {
  const version = summary.publishedVersion ?? 0;
  const closesAt = summary.closesAt ?? null;

  switch (tone) {
    case "draft":
      return t("lineDraft");
    case "changes":
      return t("lineChanges", { version });
    case "open":
      return closesAt === null ? t("lineOpen", { version }) : t("lineOpenUntil", { version, date: dateText(t, closesAt, summary.timeZone, day, true) });
    case "closed":
      return closesAt !== null && closedByDate(summary) ? t("lineClosedOn", { date: dateText(t, closesAt, summary.timeZone, day, false) }) : t("lineClosed");
    case "archived":
      return t("lineArchived");
  }
}

/** The small line of facts, from what the summary already knows. */
function statusFacts(t: WorkspaceText, summary: SurveySummary, tone: StatusTone): string[] {
  const date = (at: string) => dateText(t, at, summary.timeZone, day, false);
  const publishedAt = summary.publishedAt ?? null;
  const publishedBy = summary.publishedBy ?? null;
  const published = publishedAt === null ? [] : [publishedBy === null ? t("factPublished", { date: date(publishedAt) }) : t("factPublishedBy", { date: date(publishedAt), name: publishedBy })];
  // Who closed or archived it, and when (AWK-93): from the survey's audit log.
  const closed = summary.closed == null || closedByDate(summary) ? [] : [summary.closed.by == null ? t("factClosedAt", { date: date(summary.closed.at) }) : t("factClosedBy", { date: date(summary.closed.at), name: summary.closed.by })];
  const archived = summary.archived == null ? [] : [summary.archived.by == null ? t("factArchivedAt", { date: date(summary.archived.at) }) : t("factArchivedBy", { date: date(summary.archived.at), name: summary.archived.by })];

  switch (tone) {
    case "draft":
      return [t("factSaved")];
    case "changes":
      return [...published, t("factStillSees", { version: summary.publishedVersion ?? 0 })];
    case "open":
      return [...published, summary.responses === 1 ? t("factResponse") : t("factResponses", { count: summary.responses }), t("factNoChanges")];
    case "closed":
      return [...closed, t("factLinkClosed"), summary.responses === 1 ? t("factResponseKept") : t("factResponsesKept", { count: summary.responses })];
    case "archived":
      return [...archived, t("factArchived"), t("factResultsStay")];
  }
}

// SPDX-License-Identifier: AGPL-3.0-only
import { copyText } from "@askwerk/ui";
import type { ContactsClient, ParticipantsClient, ResponseDetail, SurveysClient, SurveySummary } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useShellSlot } from "../shell/AppShell";
import { designerMessages } from "../designer/messages";
import { pdfUrl, playUrl, PreviewPanel } from "../designer/Preview";
import { Published } from "../designer/Published";
import { ParticipantsPanel } from "../participants/ParticipantsPanel";
import { ApprovalPill, ApprovalSlot, useApprovals, type ApprovalClient } from "./Approvals";
import { ArchivedNote, isArchived } from "./Archived";
import { SurveyBar, SurveyPlaces, SurveyTabs, workspaceText, type SurveyActions, type SurveyTab, type WorkspaceText } from "./SurveyBar";

/** The survey endpoints the workspace's screens use. */
export type WorkspaceSurveys = SurveyActions &
  ApprovalClient &
  Pick<SurveysClient, "summary" | "links" | "setClosingDate" | "setOneResponse"> &
  // The draft's languages, added and the default chosen in Settings (AWK-99).
  Partial<Pick<SurveysClient, "loadDraft" | "saveDraft" | "setAnonymous">>;


/** How a screen of a survey leads to the others. */
export type WorkspaceNavigation = {
  surveys: WorkspaceSurveys;
  surveyId: string;
  locale: Locale;
  canEdit: boolean;
  onTab: (tab: SurveyTab) => void;
  onBack: () => void;
  onOpenSurvey?: (surveyId: string) => void;
  /** Back to Templates when the survey is where a template is edited (W32). */
  onTemplates?: () => void;
  openWindow?: (url: string) => void;
  /** The profile menu at the bar's far right (W23). */
  profile?: ReactNode;
  /** Opens Questions with the publish checks (W57): from Settings → Status and the bar's Publish button. */
  onPublish?: () => void;
};

/** Brings Settings → Status into view when the bar's chip is clicked on Settings itself (W57). */
export function showStatus() {
  const status = document.getElementById("status");

  status?.scrollIntoView?.({ block: "start" });
  status?.focus({ preventScroll: true });
}

type SurveyFrameProps = WorkspaceNavigation & {
  active: SurveyTab;
  languages?: readonly string[];
  language?: string;
  onLanguage?: (language: string) => void;
  /** A screen's own action, before the primary one, e.g. Export. */
  actions?: ReactNode;
  className?: string;
  children: (frame: { t: WorkspaceText; summary: SurveySummary | null; reload: () => void }) => ReactNode;
};

/** The survey's summary, loaded again after the menu changed the survey. */
export function useSurveySummary(surveys: WorkspaceSurveys, surveyId: string) {
  const [summary, setSummary] = useState<SurveySummary | null>(null);
  const reload = useCallback(() => {
    surveys.summary(surveyId).then(setSummary, () => undefined);
  }, [surveys, surveyId]);

  useEffect(reload, [reload]);

  return [summary, reload] as const;
}

/** A screen of a survey other than the editor (W17): the bar, the tabs and the screen. */
export function SurveyFrame({
  surveys,
  surveyId,
  locale,
  canEdit,
  onTab,
  onBack,
  onOpenSurvey,
  onTemplates,
  onPublish,
  openWindow = (url) => void window.open(url, "_blank", "noopener"),
  profile,
  active,
  languages,
  language,
  onLanguage,
  actions,
  className,
  children,
}: SurveyFrameProps) {
  const t = useMemo(() => workspaceText(locale), [locale]);
  const [summary, reload] = useSurveySummary(surveys, surveyId);
  const [previewing, setPreviewing] = useState(false);
  const [approvals, reloadApprovals] = useApprovals(surveys, surveyId);
  const pdf = pdfUrl(surveyId, language ?? summary?.languages[0] ?? locale);
  // Inside the app's sidebar (AWK-38, W29) the survey's places go there and the bar names the place.
  const slot = useShellSlot();
  const select = (tab: SurveyTab) => tab !== active && onTab(tab);

  return (
    <div className={`survey-frame${className === undefined ? "" : ` ${className}`}`} lang={locale}>
      <SurveyBar
        t={t}
        surveys={surveys}
        surveyId={surveyId}
        summary={summary}
        canEdit={canEdit}
        {...(languages === undefined ? {} : { languages })}
        {...(language === undefined ? {} : { language })}
        {...(onLanguage === undefined ? {} : { onLanguage })}
        onPreview={(where) => (where === "panel" ? setPreviewing(true) : openWindow(where === "pdf" ? pdf : playUrl(surveyId)))}
        onPrimary={(action) => (action === "share" ? onTab("share") : onPublish !== undefined ? onPublish() : onTab("build"))}
        showShare={active !== "share"}
        actions={actions}
        approval={canEdit && !isArchived(summary) && approvals !== null && <ApprovalPill t={t} approvals={approvals} />}
        onBack={onBack}
        {...(onTemplates === undefined ? {} : { onTemplates })}
        {...(onOpenSurvey === undefined ? {} : { onOpenSurvey })}
        onChanged={reload}
        onStatus={active === "survey-settings" ? showStatus : () => onTab("survey-settings")}
        {...(slot === null ? { profile } : { place: t(active), onHome: () => select("build") })}
      />
      {slot === null ? <SurveyTabs t={t} active={active} canEdit={canEdit} summary={summary} onSelect={select} /> : createPortal(<SurveyPlaces t={t} active={active} canEdit={canEdit} summary={summary} onSelect={select} />, slot)}
      {canEdit && isArchived(summary) && <ArchivedNote t={t} title={summary!.title} onRestore={() => surveys.restore(surveyId).then(reload)} onDuplicate={(title) => surveys.duplicate(surveyId, title).then((copy) => onOpenSurvey?.(copy))} />}
      {children({ t, summary, reload })}
      {previewing && (
        <PreviewPanel
          t={t}
          surveyId={surveyId}
          onClose={() => setPreviewing(false)}
          approval={
            !isArchived(summary) && <ApprovalSlot
              t={t}
              approvals={approvals}
              title={summary?.title ?? ""}
              languages={summary?.languages ?? []}
              onApprove={(note) => surveys.approve(surveyId, note).then(reloadApprovals)}
              onWithdraw={(approvalId) => surveys.withdrawApproval(surveyId, approvalId).then(reloadApprovals)}
            />
          }
        />
      )}
    </div>
  );
}

type ShareProps = WorkspaceNavigation & {
  participants?: ParticipantsClient;
  preview?: (language: string) => Promise<{ subject: string; text: string }>;
  writeClipboard?: (text: string) => Promise<void>;
  saveFile: (name: string, file: Blob) => void;
  /** The survey's own websites for its frames (AWK-13). */
  embedSites?: (surveyId: string) => NonNullable<Parameters<typeof Published>[0]["embedSites"]>;
};

/** The Share tab (W17 C): the published survey's link, QR code, embed code, PDF and invitations. */
export function SharePage({ participants, preview, writeClipboard = copyText, saveFile, embedSites, ...navigation }: ShareProps) {
  const { surveys, surveyId, locale } = navigation;
  const designerText = useMemo(() => createTranslator(designerMessages, locale), [locale]);
  const [links, setLinks] = useState<Awaited<ReturnType<WorkspaceSurveys["links"]>> | null>(null);
  const [language, setLanguage] = useState<string | null>(null);
  const sites = useMemo(() => embedSites?.(surveyId), [embedSites, surveyId]);

  useEffect(() => {
    surveys.links(surveyId).then(setLinks, () => setLinks([]));
  }, [surveys, surveyId]);

  return (
    <SurveyFrame {...navigation} active="share">
      {({ t, summary }) => {
        if (summary === null) {
          return null;
        }

        const shown = language !== null && summary.languages.includes(language) ? language : summary.languages.includes(locale) ? locale : (summary.languages[0] ?? locale);

        return (
          <main className="survey-page survey-page--wide">
            {summary.publishedVersion === null ? (
              <p className="survey-page__empty">{t("shareFirst")}</p>
            ) : (
              <>
                {links !== null && (
                  <Published
                    t={designerText}
                    surveyId={surveyId}
                    title={summary.title}
                    language={shown}
                    languages={summary.languages}
                    links={links}
                    writeClipboard={writeClipboard}
                    saveFile={saveFile}
                    participants={isArchived(summary) ? undefined : participants}
                    preview={preview}
                    locale={locale}
                    embedSites={isArchived(summary) ? undefined : sites}
                  />
                )}
              </>
            )}
          </main>
        );
      }}
    </SurveyFrame>
  );
}

type ParticipantsPageProps = WorkspaceNavigation & {
  participants: ParticipantsClient;
  /** The address book (W35): From contacts, and saving people there. */
  contacts?: ContactsClient;
  saveFile?: (name: string, file: Blob) => void;
  preview?: (language: string) => Promise<{ subject: string; text: string }>;
  timeZone?: string;
  /** A person whose panel opens at once (AWK-136). */
  initialPerson?: string | undefined;
  /** A person's response, for the answers in short, and See all answers in Results (AWK-136, W75). */
  loadResponse?: ((responseId: string) => Promise<ResponseDetail>) | undefined;
  onSeeAnswers?: ((participantId: string, responseId: string) => void) | undefined;
};

/** The Participants tab (W17 E): who was invited and what happened. */
export function ParticipantsPage({ participants, contacts, saveFile, preview, timeZone, initialPerson, loadResponse, onSeeAnswers, ...navigation }: ParticipantsPageProps) {
  return (
    <SurveyFrame {...navigation} active="participants" className="participants-frame">
      {({ summary, reload }) => (
        <main className="survey-page survey-page--wide">
          <ParticipantsPanel
            client={participants}
            surveyId={navigation.surveyId}
            locale={navigation.locale}
            onLoaded={reload}
            readOnly={isArchived(summary)}
            draft={summary?.status === "draft"}
            onOpenStatus={() => navigation.onTab("survey-settings")}
            {...(contacts === undefined ? {} : { contacts })}
            {...(saveFile === undefined ? {} : { saveFile })}
            {...(preview === undefined ? {} : { preview })}
            {...(timeZone === undefined ? {} : { timeZone })}
            initialPerson={initialPerson}
            loadResponse={loadResponse}
            onSeeAnswers={onSeeAnswers}
          />
        </main>
      )}
    </SurveyFrame>
  );
}

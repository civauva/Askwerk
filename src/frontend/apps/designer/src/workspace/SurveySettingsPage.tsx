// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type SurveySummary } from "@askwerk/app-client";
import { ConfirmDialog, DatePicker, Field, RadioGroup, Switch, TimeField } from "@askwerk/ui";
import { useEffect, useId, useState } from "react";
import { showStatus, SurveyFrame, type WorkspaceNavigation } from "./SurveyFrame";
import { dateText, TitleDialog, type WorkspaceText } from "./SurveyBar";
import { StatusSection } from "./SurveyStatus";
import { useFocusBack } from "../designer/focusBack";
import { useFailure } from "../shell/failure";

type Dialog = "duplicate" | "template" | "close" | "archive" | null;

/**
 * ⚙ Survey settings (W23, W57): the survey's real settings in one place, labelled as such. Its status first, with the
 * actions that fit it (publish, close, reopen, archive), then its name and languages, how it collects responses (a
 * closing date and one response per person, W24), and the rare actions at the foot: duplicate, save as kit. Readers
 * see it read-only.
 */
export function SurveySettingsPage(navigation: WorkspaceNavigation) {
  return (
    <SurveyFrame {...navigation} active="survey-settings">
      {({ t, summary, reload }) => (summary === null ? null : <Settings t={t} summary={summary} navigation={navigation} onChanged={reload} />)}
    </SurveyFrame>
  );
}

function Settings({ t, summary, navigation, onChanged }: { t: WorkspaceText; summary: SurveySummary; navigation: WorkspaceNavigation; onChanged: () => void }) {
  const { surveys, surveyId, canEdit, onBack, onOpenSurvey, onTab, onPublish } = navigation;
  // A kit being edited (W32) is never published, so it has no status; Archive stays in More.
  const isKit = summary.templateId != null;
  // An archived survey is read-only (AWK-95): its settings show, Duplicate and Save as kit stay.
  const editable = canEdit && summary.status !== "archived";
  const [name, setName] = useState(summary.title);
  const [saved, setSaved] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const { fail } = useFailure();
  useFocusBack(dialog !== null);

  const run = (work: Promise<unknown>, then: () => void, title: string) =>
    work.then(
      () => {
        setDialog(null);
        then();
      },
      (error: unknown) => fail(title, error),
    );
  // A title dialog stays open when it did not work; the toast says why (W71).
  const failing = (title: string) => (error: unknown) => {
    fail(title, error);
    throw error;
  };

  // The bar's chip opens Settings at Status (W57), also from a link opened in a new tab.
  useEffect(() => {
    if (window.location.hash === "#status") {
      showStatus();
    }
  }, []);

  const saveName = () => {
    setSaved(false);
    void surveys.rename(surveyId, name.trim()).then(
      () => {
        setSaved(true);
        onChanged();
      },
      (error: unknown) => fail(t("notRenamed"), error),
    );
  };

  return (
    <main className="survey-page survey-settings">
      <h2 className="survey-page__title">{t("surveySettings")}</h2>

      {!isKit && (
        <StatusSection
          t={t}
          summary={summary}
          canEdit={canEdit}
          onPublish={onPublish ?? (() => onTab("build"))}
          onClose={() => setDialog("close")}
          onReopen={() => void surveys.reopen(surveyId).then(onChanged, (error: unknown) => fail(t("notReopened"), error))}
          onArchive={() => setDialog("archive")}
          onDuplicate={() => setDialog("duplicate")}
          onRestore={() => void surveys.restore(surveyId).then(onChanged, (error: unknown) => fail(t("notRestored"), error))}
        />
      )}

      <section className="survey-settings__section" aria-labelledby="survey-settings-general" data-help="settings-general">
        <h3 id="survey-settings-general">{t("settingsGeneral")}</h3>
        {editable ? (
          <div className="survey-settings__name" data-help="settings-title">
            <Field label={t("titleLabel")}>
              <input className="designer-input" maxLength={200} value={name} onChange={(event) => (setName(event.target.value), setSaved(false))} />
            </Field>
            <button type="button" className="designer-button designer-button--quiet" disabled={name.trim() === "" || name.trim() === summary.title} onClick={saveName}>
              {t("save")}
            </button>
            {saved && <span role="status">{t("saved")}</span>}
          </div>
        ) : (
          <p data-help="settings-title">
            <span className="aw-label">{t("titleLabel")}</span> {summary.title}
          </p>
        )}
        <Languages t={t} summary={summary} navigation={{ ...navigation, canEdit: editable }} onChanged={onChanged} />
      </section>

      <Collecting t={t} summary={summary} navigation={{ ...navigation, canEdit: editable }} onChanged={onChanged} />

      {!isKit && <Privacy t={t} summary={summary} navigation={{ ...navigation, canEdit: editable }} onChanged={onChanged} />}

      {canEdit && (
        <section className="survey-settings__section" aria-labelledby="survey-settings-more" data-help="settings-more">
          <h3 id="survey-settings-more">{t("settingsMore")}</h3>
          <div className="survey-settings__actions">
            <button type="button" className="designer-button designer-button--quiet" onClick={() => setDialog("duplicate")}>
              {t("duplicate")}
            </button>
            {surveys.saveAsTemplate !== undefined && (
              <button type="button" className="designer-button designer-button--quiet" onClick={() => setDialog("template")}>
                {t("saveAsTemplate")}
              </button>
            )}
            {isKit && (
              <button type="button" className="designer-button designer-button--quiet survey-settings__danger" onClick={() => setDialog("archive")}>
                {t("archive")}
              </button>
            )}
          </div>
        </section>
      )}

      {dialog === "duplicate" && (
        <TitleDialog
          t={t}
          heading={t("duplicate")}
          confirm={t("duplicate")}
          initial={t("copyOf", { title: summary.title })}
          onCancel={() => setDialog(null)}
          onConfirm={(title) => surveys.duplicate(surveyId, title).then((copy) => (setDialog(null), onOpenSurvey?.(copy)), failing(t("notDuplicated")))}
        />
      )}
      {dialog === "template" && surveys.saveAsTemplate !== undefined && (
        <TitleDialog
          t={t}
          heading={t("saveAsTemplate")}
          confirm={t("save")}
          initial={summary.title}
          onCancel={() => setDialog(null)}
          onConfirm={(title) => surveys.saveAsTemplate!(surveyId, title).then(() => setDialog(null), failing(t("kitNotSaved")))}
        />
      )}
      {dialog === "close" && (
        <ConfirmDialog
          title={t("closeForResponsesTitle")}
          text={t("closeAsk", { title: summary.title })}
          confirm={t("closeForResponsesTitle")}
          cancel={t("cancel")}
          onCancel={() => setDialog(null)}
          onConfirm={() => run(surveys.close(surveyId), onChanged, t("notClosed"))}
        />
      )}
      {dialog === "archive" && (
        <ConfirmDialog
          title={t("archiveTitle")}
          text={t("archiveAsk", { title: summary.title })}
          confirm={t("archiveTitle")}
          cancel={t("cancel")}
          onCancel={() => setDialog(null)}
          onConfirm={() => run(surveys.archive(surveyId), onBack, t("notArchived"))}
        />
      )}
    </main>
  );
}

/** The languages Askwerk's surveys can have. */
const knownLanguages = ["de", "en"] as const;

type LanguagesProps = { t: WorkspaceText; summary: SurveySummary; navigation: WorkspaceNavigation; onChanged: () => void };

/**
 * The survey's languages (AWK-99): an editor adds one and chooses the default here. They live in the draft; the new
 * language's texts then show as missing in the editor and the publish checks, and the next version has it.
 */
function Languages({ t, summary, navigation, onChanged }: LanguagesProps) {
  const { surveys, surveyId, canEdit } = navigation;
  const { fail } = useFailure();
  const { loadDraft, saveDraft } = surveys;
  const editable = canEdit && loadDraft !== undefined && saveDraft !== undefined;
  const [draft, setDraft] = useState<{ languages: string[]; defaultLanguage: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (editable) {
      loadDraft<{ languages: string[]; defaultLanguage: string }>(surveyId).then((loaded) => setDraft(loaded.definition), () => undefined);
    }
  }, [editable, loadDraft, surveyId]);

  const languages = draft?.languages ?? summary.languages;
  const name = (language: string) => (language === "de" ? t("languageDe") : language === "en" ? t("languageEn") : language.toUpperCase());
  const change = (next: (definition: { languages: string[]; defaultLanguage: string }) => { languages: string[]; defaultLanguage: string }) => {
    if (!editable || draft === null) {
      return;
    }

    // Shown at once; the draft as saved now gets the change, and a failure puts it back.
    const before = draft;
    setDraft(next(draft));
    setBusy(true);
    loadDraft<Record<string, unknown> & { languages: string[]; defaultLanguage: string }>(surveyId)
      .then(async (loaded) => {
        const definition = { ...loaded.definition, ...next(loaded.definition) };
        await saveDraft(surveyId, definition);
        setDraft(definition);
        onChanged();
      })
      .catch((error: unknown) => {
        setDraft(before);
        fail(t("languagesNotChanged"), error);
      })
      .finally(() => setBusy(false));
  };

  return (
    <>
      <p className="survey-settings__line" data-help="settings-languages">
        <span className="aw-label">{t("languages")}</span> {languages.map((language) => language.toUpperCase()).join(" · ")}
      </p>
      {editable && draft !== null && (
        <div className="survey-settings__languages">
          {knownLanguages
            .filter((language) => !draft.languages.includes(language))
            .map((language) => (
              <button
                key={language}
                type="button"
                className="designer-button designer-button--quiet"
                disabled={busy}
                onClick={() => change((definition) => ({ languages: [...definition.languages, language], defaultLanguage: definition.defaultLanguage }))}
              >
                {t("addLanguage", { language: name(language) })}
              </button>
            ))}
          {draft.languages.length > 1 && (
            <RadioGroup
              legend={t("defaultLanguage")}
              value={draft.defaultLanguage}
              options={draft.languages.map((language) => ({ value: language, label: name(language), disabled: busy }))}
              onChange={(language) => change((definition) => ({ languages: definition.languages, defaultLanguage: language }))}
            />
          )}
        </div>
      )}
      <p className="designer-note">{editable ? t("languagesEditNote") : t("languagesNote")}</p>
    </>
  );
}

/** The date-time field's value for a moment,
 as the clock showed it in the time zone: 2026-10-31T18:00. */
function localValue(at: string, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone })
      .formatToParts(new Date(at))
      .map((part) => [part.type, part.value]),
  );

  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

type ContactQuestion = { text: string; format: "email" | "phone" };
type DraftQuestions = { defaultLanguage: string; pages: { questions: { type: string; format?: string; text?: Record<string, string> }[] }[] };

/**
 * Privacy (W65, AWK-113): anonymous responses, off by default. Locked once the first response is in; a question that
 * asks for an email address or a phone number is named, since people may be recognised by it.
 */
function Privacy({ t, summary, navigation, onChanged }: CollectingProps) {
  const { surveys, surveyId, canEdit } = navigation;
  const { fail } = useFailure();
  const [on, setOn] = useState(summary.anonymous === true);
  const [saved, setSaved] = useState(false);
  const [contact, setContact] = useState<ContactQuestion | null>(null);
  const locked = summary.responses > 0;
  const loadDraft = surveys.loadDraft;

  useEffect(() => {
    loadDraft?.<DraftQuestions>(surveyId).then(
      ({ definition }) => {
        const question = definition.pages.flatMap((page) => page.questions).find((each) => each.format === "email" || each.format === "phone");
        setContact(question === undefined ? null : { text: question.text?.[definition.defaultLanguage] ?? Object.values(question.text ?? {})[0] ?? "", format: question.format as "email" | "phone" });
      },
      () => undefined,
    );
  }, [loadDraft, surveyId]);

  const toggle = (next: boolean) => {
    setOn(next);
    setSaved(false);
    surveys.setAnonymous?.(surveyId, next).then(
      () => (setSaved(true), onChanged()),
      (error: unknown) => (setOn(!next), fail(t("anonymousNotChanged"), error)),
    );
  };

  return (
    <section className="survey-settings__section" aria-labelledby="survey-settings-privacy" data-help="settings-privacy">
      <h3 id="survey-settings-privacy">{t("settingsPrivacy")}</h3>
      <div className="survey-settings__line">
        {canEdit && surveys.setAnonymous !== undefined ? (
          <span className="survey-settings__value">
            <Switch label={t("anonymous")} checked={on} disabled={locked} onChange={toggle} />
            {saved && <span role="status">{t("saved")}</span>}
          </span>
        ) : (
          <p>
            <span className="aw-label">{t("anonymous")}</span> <span>{on ? t("on") : t("off")}</span>
          </p>
        )}
        <p className="designer-note">{t("anonymousNote")}</p>
        <ul className="survey-settings__points">
          <li>{t("anonymousPoint1")}</li>
          <li>{t("anonymousPoint2")}</li>
          <li>{t("anonymousPoint3")}</li>
        </ul>
        {on && contact !== null && <p className="designer-note survey-settings__warn">{t(contact.format === "email" ? "anonymousEmail" : "anonymousPhone", { question: contact.text })}</p>}
        {locked && <p className="designer-note">{summary.responses === 1 ? t("anonymousLockedOne") : t("anonymousLocked", { count: summary.responses })}</p>}
      </div>
    </section>
  );
}

type CollectingProps = { t: WorkspaceText; summary: SurveySummary; navigation: WorkspaceNavigation; onChanged: () => void };

/**
 * Collecting responses (W23, W24): the closing date in the instance's time zone (none by default) and one response per
 * person (on by default). Whether the link takes responses, and closing or reopening by hand, are in Status (W57).
 */
function Collecting({ t, summary, navigation, onChanged }: CollectingProps) {
  const { surveys, surveyId, canEdit, locale } = navigation;
  const { fail } = useFailure();
  const id = useId();
  const zone = summary.timeZone ?? "UTC";
  const closesAt = summary.closesAt ?? null;
  const [editing, setEditing] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [one, setOne] = useState(summary.oneResponsePerPerson !== false);
  const [oneSaved, setOneSaved] = useState(false);
  const collectingDates = summary.status === "draft" || summary.status === "published";

  // The app's own date and time fields (AWK-99), not the browser's: DD/MM/YYYY or TT.MM.JJJJ, the 24-hour clock.
  const [datePart, timePart] = editing === null || editing === "" ? [null, null] : (editing.split("T") as [string, string | undefined]);
  const join = (date: string | null, time: string | null | undefined) => `${date ?? ""}T${time ?? ""}`;

  const saveDate = (value: string | null) => {
    setDateError(null);

    if (value !== null && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
      setDateError(t("closingDateIncomplete"));
      return;
    }

    surveys.setClosingDate(surveyId, value).then(
      () => {
        setEditing(null);
        onChanged();
      },
      (error: unknown) => {
        const code = error instanceof ApiError ? error.problem.errors?.["closesAt"]?.[0] : undefined;

        // A date in the past belongs to the field; anything else says why in a toast (W71).
        if (code === "closing-date-past") {
          setDateError(t("closingDatePast"));
        } else {
          fail(t("closingDateNotSaved"), error);
        }
      },
    );
  };

  const toggleOne = (on: boolean) => {
    setOne(on);
    setOneSaved(false);
    surveys.setOneResponse(surveyId, on).then(
      () => {
        setOneSaved(true);
        onChanged();
      },
      (error: unknown) => {
        setOne(!on);
        fail(t("oneResponseNotChanged"), error);
      },
    );
  };

  // A closed survey sets nothing here: Status says how it closed and reopens it (W57).
  if (summary.status === "closed") {
    return null;
  }

  return (
    <section className="survey-settings__section" aria-labelledby="survey-settings-collecting" data-help="settings-collecting">
      <h3 id="survey-settings-collecting">{t("settingsCollecting")}</h3>

      {collectingDates && editing !== null && (
        <div className="survey-settings__date" data-help="settings-closing-date">
          <div className="survey-settings__name">
            <div className="aw-formfield">
              <label className="aw-label" htmlFor={`${id}-date`}>
                {t("closingDate")}
              </label>
              <DatePicker
                id={`${id}-date`}
                locale={locale}
                value={datePart || null}
                describedBy={`${id}-zone`}
                texts={{ openCalendar: t("chooseDate"), previousMonth: t("previousMonth"), nextMonth: t("nextMonth"), invalid: t("dateInvalid"), close: t("closeCalendar") }}
                onChange={(date) => setEditing(join(date, timePart))}
              />
            </div>
            <div className="aw-formfield">
              <label className="aw-label" htmlFor={`${id}-time`}>
                {t("closingTime")}
              </label>
              <TimeField id={`${id}-time`} value={timePart || null} minuteStep={30} texts={{ chooseTime: t("chooseTime"), invalid: t("timeInvalid") }} onChange={(time) => setEditing(join(datePart, time))} />
            </div>
            <button type="button" className="designer-button" aria-label={t("closingDateSave")} onClick={() => saveDate(editing)}>
              {t("save")}
            </button>
            <button type="button" className="designer-button designer-button--quiet" onClick={() => (setEditing(null), setDateError(null))}>
              {t("cancel")}
            </button>
          </div>
          {dateError !== null && (
            <p className="aw-field-error survey-settings__error" role="alert">
              {dateError}
            </p>
          )}
          <p id={`${id}-zone`} className="designer-note">
            {t("closingDateNote", { zone })}
          </p>

        </div>
      )}
      {collectingDates && editing === null && (
        <p className="survey-settings__line" data-help="settings-closing-date">
          <span className="aw-label">{t("closingDate")}</span>{" "}
          <span className="survey-settings__value">
            <span>{closesAt === null ? t("closingDateNone") : dateText(t, closesAt, zone, { day: "numeric", month: "short", year: "numeric" }, true)}</span>
            {canEdit && closesAt === null && (
              <button type="button" className="designer-button designer-button--quiet" onClick={() => setEditing("")}>
                {t("closingDateSet")}
              </button>
            )}
            {canEdit && closesAt !== null && (
              <>
                <button type="button" className="designer-button designer-button--quiet" onClick={() => setEditing(localValue(closesAt, zone))}>
                  {t("closingDateChange")}
                </button>
                <button type="button" className="designer-button designer-button--quiet" onClick={() => saveDate(null)}>
                  {t("closingDateRemove")}
                </button>
              </>
            )}
          </span>
        </p>
      )}

      <div className="survey-settings__line" data-help="settings-one-response">
        {canEdit ? (
          <span className="survey-settings__value">
            <Switch label={t("oneResponse")} checked={one} onChange={toggleOne} />
            {oneSaved && <span role="status">{t("saved")}</span>}
          </span>
        ) : (
          <p>
            <span className="aw-label">{t("oneResponse")}</span> <span>{one ? t("on") : t("off")}</span>
          </p>
        )}
        <p className="designer-note">{t("oneResponseNote")}</p>
      </div>
    </section>
  );
}

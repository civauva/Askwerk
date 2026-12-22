// SPDX-License-Identifier: AGPL-3.0-only
import "../designer/designer.css";
import "./results.css";
import type {
  ExportItem,
  FileSummary,
  PersonFields,
  QuestionResult,
  ResponseColumn,
  ResponseDetail,
  ResponsePage,
  ResponseQuery,
  ResponseRow,
  Results,
  ResultsClient,
  ResultsFilter,
} from "@askwerk/app-client";
import { createTranslator, formatFileSize, type Locale } from "@askwerk/schema";
import {
  ComboBox,
  Skeleton,
  DataGrid,
  dataGridTexts,
  type DataGridColumn,
  type DataGridGroup,
  Tabs as SharedTabs,
  copyText,
} from "@askwerk/ui";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  SurveyFrame,
  type SurveyTab,
  type WorkspaceSurveys,
} from "../workspace";
import {
  usePersonFieldsLoader,
  type FieldsState,
} from "../designer/personFields";
import { ExportDialog, fileSize } from "./ExportDialog";
import {
  ResponseViewSwitch,
  SeenFrame,
  SeenFull,
  useResponseView,
} from "./SeenResponse";
import {
  ChangedAnswer,
  FieldFilter,
  personName,
  useFieldWords,
  type PersonFilter,
} from "./PersonColumns";
import {
  columnCatalog,
  ColumnsMenu,
  groupId,
  groupName,
  groupOptions,
  GroupMenu,
  isShown,
  numberTypes,
  ordered,
  sortParam,
  useGridView,
  useGroups,
  type GridColumnInfo,
} from "./ResponseGrid";
import { resultsMessages, type ResultsMessageKey } from "./messages";
import { dateLocale } from "../participants/peopleFormat";
import { LoadFailed, useFailure } from "../shell/failure";

type T = (
  key: ResultsMessageKey,
  values?: Record<string, string | number>,
) => string;

type ResultsPageProps = {
  client: ResultsClient;
  /** The survey's bar and tabs (AWK-29, W17). */
  surveys: WorkspaceSurveys;
  surveyId: string;
  /** The survey's address, to share while there are no responses. */
  surveyLink: string;
  locale: Locale;
  /** Goes to another part of the survey. */
  onTab: (tab: SurveyTab) => void;
  onBack: () => void;
  onOpenSurvey?: (surveyId: string) => void;
  /** The profile menu at the bar's far right (W23). */
  profile?: ReactNode;
  /** Pause after typing before searching; tests use 0. */
  searchDelayMs?: number;
  /** How often a running export is asked about; tests use 0. */
  pollMs?: number;
  /** Editors get every tab; analysts and viewers Results and Participants (AWK-27, W17). */
  canEdit?: boolean;
  /** Opens a new tab, for Preview in a new tab and its PDF. */
  openWindow?: (url: string) => void;
  timeZone?: string;
  now?: () => Date;
  /** The person's fields the survey's people have (AWK-132): columns, a filter and exports. */
  personFields?: ((surveyId: string) => Promise<PersonFields>) | undefined;
  /** One person's response (AWK-136, W75 C): Responses narrowed to them, the response open; from the address. */
  person?: OnePerson | undefined;
  /** The person's panel in Participants. */
  onOpenPerson?: ((participantId: string) => void) | undefined;
  /** The person filter changed, e.g. to keep the address shareable; null when lifted. */
  onPerson?: ((person: OnePerson | null) => void) | undefined;
};

/** A person whose responses Results show (AWK-136). */
export type OnePerson = {
  participantId: string;
  responseId?: string | undefined;
};

type Status = "" | "complete" | "partial";
type Time = "all" | "today" | "7" | "30";
type Tab = "overview" | "responses";
type Loaded =
  | { kind: "loading" }
  | { kind: "failed"; error: unknown }
  | { kind: "ready"; results: Results };

const choiceTypes = new Set(["single", "multiple", "dropdown", "yes-no"]);

/** Question numbers as everywhere (AWK-101): the privacy notice takes none. */
function numbersOf(questions: readonly QuestionResult[]): Map<string, number> {
  return new Map(
    questions
      .filter((question) => question.type !== "privacy")
      .map((question, index) => [question.id, index + 1]),
  );
}

/** Start of the chosen time range (UTC, ISO); none for all time. */
function fromOf(time: Time, now: Date): string | undefined {
  if (time === "all") {
    return undefined;
  }

  const start = new Date(now);
  start.setHours(0, 0, 0, 0);

  if (time !== "today") {
    start.setDate(start.getDate() - Number(time) + 1);
  }

  return start.toISOString();
}

/**
 * Results of a survey (AWK-24, W11), stupid simple: totals, filters as preset chips, and two tabs. Overview shows a
 * card per question; Responses lists them newest first, loading more at the end, one response in a side panel.
 */
export function ResultsPage({
  client,
  surveys,
  surveyId,
  surveyLink,
  locale,
  onTab,
  onBack,
  onOpenSurvey,
  profile,
  searchDelayMs = 250,
  pollMs = 1500,
  canEdit = true,
  openWindow = (url) => void window.open(url, "_blank", "noopener"),
  timeZone,
  now = () => new Date(),
  personFields,
  person: initialPerson,
  onOpenPerson,
  onPerson,
}: ResultsPageProps) {
  const t: T = useMemo(
    () => createTranslator(resultsMessages, locale),
    [locale],
  );
  const loadFields = useMemo(
    () =>
      personFields === undefined ? undefined : () => personFields(surveyId),
    [personFields, surveyId],
  );
  const fields = usePersonFieldsLoader(loadFields);
  // A filter on a person's field (AWK-132) narrows Responses and the export alike; its count comes from the list.
  const [personFilter, setPersonFilter] = useState<PersonFilter | null>(null);
  const [filteredTotal, setFilteredTotal] = useState<number | null>(null);
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  // Labels start in the user's language; the server falls back to the survey's default when it does not offer it.
  const [language, setLanguage] = useState<string>(locale);
  // One person (AWK-136): Results open on their response; their name comes with it.
  const [person, setPerson] = useState<OnePerson | null>(initialPerson ?? null);
  const [personName, setPersonName] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(
    initialPerson === undefined ? "overview" : "responses",
  );
  const [overviewStatus, setOverviewStatus] = useState<Status>("complete");
  const [responsesStatus, setResponsesStatus] = useState<Status>("");
  const [time, setTime] = useState<Time>("all");
  const [version, setVersion] = useState(0);
  const [exporting, setExporting] = useState(false);
  // An export still being prepared after its dialog closed, and the notice once it is ready (W14 B).
  const [waiting, setWaiting] = useState<ExportItem | null>(null);
  const [readyExport, setReadyExport] = useState<ExportItem | null>(null);

  useEffect(() => {
    if (waiting === null) {
      return;
    }

    let current = true;
    const timer = setTimeout(() => {
      client.exportOf(waiting.id).then(
        (item) => {
          if (!current) {
            return;
          }

          setWaiting(
            item.status === "queued" || item.status === "running" ? item : null,
          );

          if (item.status === "ready") {
            setReadyExport(item);
          }
        },
        () => undefined,
      );
    }, pollMs);

    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [client, waiting, pollMs]);
  // The range starts when it is chosen, not on every render.
  const from = useMemo(() => fromOf(time, now()), [time]);
  const base: ResultsFilter = useMemo(
    () => ({
      ...(from === undefined ? {} : { from }),
      ...(version > 0 ? { version } : {}),
    }),
    [from, version],
  );
  const status = tab === "overview" ? overviewStatus : responsesStatus;
  const setStatus = tab === "overview" ? setOverviewStatus : setResponsesStatus;

  useEffect(() => {
    let current = true;
    setLoaded((previous) =>
      previous.kind === "ready" ? previous : { kind: "loading" },
    );
    client
      .overview(
        surveyId,
        {
          ...base,
          ...(overviewStatus === "" ? {} : { status: overviewStatus }),
        },
        language,
      )
      .then(
        (results) => current && setLoaded({ kind: "ready", results }),
        (error: unknown) => current && setLoaded({ kind: "failed", error }),
      );

    return () => {
      current = false;
    };
  }, [client, surveyId, base, overviewStatus, language, attempt]);

  const results = loaded.kind === "ready" ? loaded.results : null;
  const numbers = useMemo(() => numbersOf(results?.questions ?? []), [results]);
  const shownLanguage =
    results === null || results.languages.includes(language)
      ? language
      : results.defaultLanguage;

  return (
    <SurveyFrame
      surveys={surveys}
      surveyId={surveyId}
      locale={locale}
      canEdit={canEdit}
      onTab={onTab}
      onBack={onBack}
      {...(onOpenSurvey === undefined ? {} : { onOpenSurvey })}
      openWindow={openWindow}
      profile={profile}
      active="results"
      className="results"
      {...(results !== null && results.languages.length > 1
        ? {
            languages: results.languages,
            language: shownLanguage,
            onLanguage: setLanguage,
          }
        : { language: shownLanguage })}
      actions={
        results !== null &&
        results.published &&
        results.totals.responses > 0 && (
          <button
            type="button"
            className="designer-button designer-button--quiet"
            data-help="results-export"
            onClick={() => setExporting(true)}
          >
            {t("export")}
          </button>
        )
      }
    >
      {() => (
        <>
          {exporting && results !== null && (
            <ExportDialog
              t={t}
              client={client}
              surveyId={surveyId}
              filter={{ ...base, ...(status === "" ? {} : { status }) }}
              language={shownLanguage}
              count={
                personFilter !== null && filteredTotal !== null
                  ? filteredTotal
                  : status === "complete"
                    ? results.totals.complete
                    : status === "partial"
                      ? results.totals.partial
                      : results.totals.responses
              }
              fieldFilter={personFilter ?? undefined}
              locale={locale === "de" ? "de" : "en"}
              timeZone={timeZone}
              pollMs={pollMs}
              personFields={
                fields.anonymous || fields.fields.length === 0
                  ? undefined
                  : fields.fields.some((field) => field.used === true)
              }
              onClose={(stillPreparing) => {
                setExporting(false);
                setWaiting(stillPreparing);
              }}
            />
          )}
          {readyExport !== null && readyExport.file !== null && (
            <div
              role="status"
              aria-label={t("exportReadyNotice")}
              className="results-notice"
            >
              <span>
                <b>{t("exportReadyNotice")}</b>
                <span className="results-card__muted">
                  {readyExport.file.name} · {fileSize(readyExport.file.size)}
                </span>
              </span>
              <a
                href={client.exportFileUrl(readyExport.id)}
                download={readyExport.file.name}
                onClick={() => setReadyExport(null)}
              >
                {t("download")}
              </a>
              <button
                type="button"
                className="results-notice__close"
                aria-label={t("dismiss")}
                onClick={() => setReadyExport(null)}
              >
                ✕
              </button>
            </div>
          )}
          <main className="results-main">
            {loaded.kind === "loading" && (
              <div role="status" aria-busy="true" className="results-loading">
                <span className="results-hidden">{t("loading")}</span>
                <Skeleton width="220px" height="28px" />
                <Skeleton width="420px" height="16px" />
                <Skeleton width="100%" height="160px" />
                <Skeleton width="100%" height="160px" />
              </div>
            )}
            {loaded.kind === "failed" && (
              <div className="results-state">
                <LoadFailed
                  title={t("resultsNotLoaded")}
                  caught={loaded.error}
                  locale={locale}
                />
                <button
                  type="button"
                  className="designer-button"
                  onClick={() => setAttempt((count) => count + 1)}
                >
                  {t("tryAgain")}
                </button>
              </div>
            )}
            {results !== null && !results.published && (
              <State title={t("notPublished")} hint={t("notPublishedHint")}>
                {canEdit ? (
                  <button
                    type="button"
                    className="designer-button"
                    onClick={() => onTab("build")}
                  >
                    {t("backToEdit")}
                  </button>
                ) : (
                  <p className="results-card__muted">{t("previewUntilThen")}</p>
                )}
              </State>
            )}
            {results !== null && results.published && (
              <>
                <div className="results-head" data-help="results-head">
                  <h2 className="results-total" data-help="results-total">
                    {results.totals.responses === 1
                      ? t("responsesOne")
                      : t("responsesMany", { count: results.totals.responses })}
                  </h2>
                  <p className="results-meta">
                    {[
                      t("totals", {
                        complete: results.totals.complete,
                        partial: results.totals.partial,
                      }),
                      ...(results.totals.medianSeconds === null
                        ? []
                        : [
                            t("median", {
                              minutes: Math.max(
                                1,
                                Math.round(results.totals.medianSeconds / 60),
                              ),
                            }),
                          ]),
                      // A large survey's overview is kept ready and refreshed in the background (AWK-122, W68): say how fresh it is.
                      ...(results.updatedAt
                        ? [
                            t("updated", {
                              time: new Intl.DateTimeFormat(
                                dateLocale(locale),
                                {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  hourCycle: "h23",
                                  ...(timeZone === undefined
                                    ? {}
                                    : { timeZone }),
                                },
                              ).format(new Date(results.updatedAt)),
                            }),
                          ]
                        : []),
                    ].join(" · ")}
                  </p>
                  <div
                    className="results-filters"
                    role="group"
                    aria-label={t("filters")}
                    data-help="results-filters"
                  >
                    <Chip
                      label={t("status")}
                      value={status}
                      onChange={(value) => setStatus(value as Status)}
                      options={[
                        { value: "", label: t("statusAll") },
                        { value: "complete", label: t("statusComplete") },
                        { value: "partial", label: t("statusPartial") },
                      ]}
                    />
                    <Chip
                      label={t("time")}
                      value={time}
                      onChange={(value) => setTime(value as Time)}
                      options={[
                        { value: "all", label: t("timeAll") },
                        { value: "today", label: t("timeToday") },
                        { value: "7", label: t("time7") },
                        { value: "30", label: t("time30") },
                      ]}
                    />
                    {results.versions.length > 1 && (
                      <Chip
                        label={t("version")}
                        value={String(version)}
                        onChange={(value) => setVersion(Number(value))}
                        options={[
                          { value: "0", label: t("versionAll") },
                          ...[...results.versions].reverse().map((number) => ({
                            value: String(number),
                            label: t("versionN", { number }),
                          })),
                        ]}
                      />
                    )}
                  </div>
                  <Tabs
                    t={t}
                    tab={tab}
                    onTab={setTab}
                    surveyId={surveyId}
                    tabs={["overview", "responses"]}
                  />
                </div>
                {results.totals.responses === 0 ? (
                  <State title={t("noResponses")} hint={t("noResponsesHint")}>
                    <p className="results-link">{surveyLink}</p>
                    <CopyButton t={t} text={surveyLink} />
                  </State>
                ) : tab === "overview" ? (
                  <div
                    id={`${surveyId}-panel-overview`}
                    role="tabpanel"
                    aria-labelledby={`${surveyId}-tab-overview`}
                    className="results-overview"
                  >
                    <nav
                      className="results-outline"
                      aria-label={t("questions")}
                      data-help="results-outline"
                    >
                      <ol>
                        {results.questions.map((question) => (
                          <li key={question.id}>
                            <a href={`#result-${question.id}`}>
                              {[numbers.get(question.id), question.variable]
                                .filter((part) => part !== undefined)
                                .join(" ")}
                            </a>
                          </li>
                        ))}
                      </ol>
                    </nav>
                    <div className="results-cards" data-help="results-cards">
                      {results.questions.map((question) =>
                        question.privacy !== null ? (
                          <PrivacyCard
                            key={question.id}
                            t={t}
                            question={question}
                            privacy={question.privacy}
                          />
                        ) : question.files !== undefined &&
                          question.files !== null ? (
                          <FilesCard
                            key={question.id}
                            t={t}
                            locale={locale}
                            question={question}
                            files={question.files}
                            number={numbers.get(question.id) ?? 0}
                            total={results.totals.responses}
                            timeZone={timeZone}
                            fileUrl={(fileId) =>
                              client.fileUrl(surveyId, fileId)
                            }
                            zipUrl={client.filesZipUrl(surveyId, question.id)}
                          />
                        ) : (
                          <QuestionCard
                            key={question.id}
                            t={t}
                            locale={locale}
                            question={question}
                            number={numbers.get(question.id) ?? 0}
                            timeZone={timeZone}
                            onShowAll={() => setTab("responses")}
                          />
                        ),
                      )}
                    </div>
                  </div>
                ) : (
                  <div
                    id={`${surveyId}-panel-responses`}
                    role="tabpanel"
                    aria-labelledby={`${surveyId}-tab-responses`}
                  >
                    <ResponseList
                      t={t}
                      locale={locale}
                      client={client}
                      surveyId={surveyId}
                      filter={{
                        ...base,
                        ...(responsesStatus === ""
                          ? {}
                          : { status: responsesStatus }),
                      }}
                      language={shownLanguage}
                      searchDelayMs={searchDelayMs}
                      timeZone={timeZone}
                      fields={fields}
                      personFilter={personFilter}
                      onPersonFilter={setPersonFilter}
                      onTotal={setFilteredTotal}
                      person={person}
                      personName={personName}
                      onPersonName={setPersonName}
                      allCount={results.totals.responses}
                      onAllPeople={() => {
                        setPerson(null);
                        setPersonName(null);
                        onPerson?.(null);
                      }}
                      onOpenPerson={onOpenPerson}
                    />
                  </div>
                )}
              </>
            )}
          </main>
        </>
      )}
    </SurveyFrame>
  );
}

function State({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <div className="results-state">
      <p className="results-state__title">{title}</p>
      <p>{hint}</p>
      {children}
    </div>
  );
}

function CopyButton({ t, text }: { t: T; text: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      className="designer-button results-primary"
      onClick={() => {
        void copyText(text).then(
          () => setCopied(true),
          () => undefined,
        );
      }}
    >
      {copied ? t("copied") : t("copyLink")}
    </button>
  );
}

function Chip({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const id = useId();

  return (
    <span className="results-chip">
      <span id={id} className="results-hidden">
        {label}
      </span>
      <ComboBox
        labelledBy={id}
        options={options}
        value={value}
        onChange={onChange}
        texts={{ choose: label }}
      />
    </span>
  );
}

function Tabs({
  t,
  tab,
  onTab,
  surveyId,
  tabs,
}: {
  t: T;
  tab: Tab;
  onTab: (tab: Tab) => void;
  surveyId: string;
  tabs: readonly Tab[];
}) {
  return (
    <SharedTabs
      label={t("tabs")}
      tabs={tabs.map((each) => [each, t(each)] as const)}
      value={tab}
      onChange={onTab}
      idPrefix={surveyId}
    />
  );
}

const percent = (count: number, of: number) =>
  of === 0 ? 0 : Math.round((count * 100) / of);

/**
 * The privacy notice's card (AWK-101), without a number: its mode, and the share that agreed. "Must agree" keeps no
 * one who declined, so it shows the agreed only; "Information only" asks nothing and says it was shown to everyone.
 */
function PrivacyCard({
  t,
  question,
  privacy,
}: {
  t: T;
  question: QuestionResult;
  privacy: NonNullable<QuestionResult["privacy"]>;
}) {
  const all = privacy.agreed + (privacy.notAgreed ?? 0);
  const bars: [string, number, string][] = [
    ["agreed", privacy.agreed, t("agreed")],
    ...(privacy.notAgreed === null
      ? []
      : [
          ["not-agreed", privacy.notAgreed, t("notAgreed")] as [
            string,
            number,
            string,
          ],
        ]),
  ];

  return (
    <section
      id={`result-${question.id}`}
      className="results-card results-card--privacy"
      aria-label={question.text}
    >
      <p className="results-card__tag">
        {t(
          privacy.mode === "inform"
            ? "privacyInform"
            : privacy.mode === "required"
              ? "privacyRequired"
              : "privacyContact",
        )}
      </p>
      <h3>{question.text}</h3>
      {privacy.mode === "inform" ? (
        <p className="results-card__muted">{t("shownToEveryone")}</p>
      ) : (
        <>
          <ul className="results-bars">
            {bars.map(([key, count, label]) => (
              <li key={key}>
                <span className="results-bars__label">{label}</span>
                <span className="results-bars__track" aria-hidden="true">
                  <span
                    className={`results-bars__fill results-bars__fill--${key}`}
                    style={{ width: `${percent(count, all)}%` }}
                  />
                </span>
                <span className="results-bars__value">
                  {percent(count, all)} %
                </span>
              </li>
            ))}
          </ul>
          <p className="results-card__muted results-card__foot">
            {privacy.mode === "contact"
              ? t("contactShownTo", { count: all, agreed: privacy.agreed })
              : all === 1
                ? t("responsesOne")
                : t("responsesMany", { count: all })}
          </p>
        </>
      )}
    </section>
  );
}

function QuestionCard({
  t,
  locale,
  question,
  number,
  timeZone,
  onShowAll,
}: {
  t: T;
  locale: Locale;
  question: QuestionResult;
  number: number;
  timeZone: string | undefined;
  onShowAll: () => void;
}) {
  const name = `${number} ${question.text}`;
  const decimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const max = Math.max(
    1,
    ...(question.distribution ?? []).map((value) => value.count),
  );
  const total = (question.distribution ?? []).reduce(
    (sum, value) => sum + value.count,
    0,
  );

  return (
    <section
      id={`result-${question.id}`}
      className="results-card"
      aria-label={name}
    >
      <h3>
        <span className="results-card__number">{number}</span> {question.text}
      </h3>
      <p className="results-card__meta">
        {[
          question.variable,
          question.answered === 0
            ? t("noAnswers")
            : t("answered", { count: question.answered }),
          ...(question.dontKnow > 0
            ? [t("dontKnow", { count: question.dontKnow })]
            : []),
        ].join(" · ")}
      </p>
      {question.options !== null && choiceTypes.has(question.type) && (
        <ul className="results-bars">
          {question.options.map((option) => (
            <li key={option.code}>
              <span className="results-bars__label">{option.label}</span>
              <span className="results-bars__track" aria-hidden="true">
                <span
                  className="results-bars__fill"
                  style={{
                    width: `${percent(option.count, question.answered)}%`,
                  }}
                />
              </span>
              <span className="results-bars__value">
                {option.count} · {percent(option.count, question.answered)} %
              </span>
            </li>
          ))}
        </ul>
      )}
      {question.options !== null && question.type === "ranking" && (
        <ol className="results-ranking">
          {[...question.options]
            .sort(
              (a, b) =>
                (a.averagePosition ?? Infinity) -
                (b.averagePosition ?? Infinity),
            )
            .map((option) => (
              <li key={option.code}>
                {option.label}
                {option.averagePosition !== null && (
                  <span className="results-card__muted">
                    {" "}
                    ·{" "}
                    {t("averagePlace", {
                      place: decimal.format(option.averagePosition),
                    })}
                  </span>
                )}
              </li>
            ))}
        </ol>
      )}
      {question.nps !== null ? (
        <div className="results-figure">
          <p className="results-big">
            {t("nps", { score: question.nps.score })}
          </p>
          <p className="results-card__muted">{t("npsGroups", question.nps)}</p>
        </div>
      ) : (
        question.numbers !== null && (
          <div className="results-figure">
            <p className="results-big">
              {decimal.format(question.numbers.average)}
            </p>
            <p className="results-card__muted">
              {question.type === "number"
                ? `${t("averageMedian", { median: decimal.format(question.numbers.median) })} · ${t("numberRange", { min: decimal.format(question.numbers.min), max: decimal.format(question.numbers.max) })}`
                : t("averageMedian", {
                    median: decimal.format(question.numbers.median),
                  })}
            </p>
          </div>
        )
      )}
      {question.distribution !== null && question.distribution.length > 0 && (
        <div
          className="results-columns"
          role="img"
          aria-label={`${t("spread")}: ${question.distribution.map((value) => `${decimal.format(value.value)}: ${value.count}`).join(", ")}`}
        >
          {question.distribution.map((value) => (
            <span key={value.value} className="results-columns__item">
              <span className="results-columns__share">
                {percent(value.count, total)} %
              </span>
              <span
                className="results-columns__bar"
                style={{ height: `${Math.round((value.count * 100) / max)}%` }}
              />
              <span className="results-columns__value">
                {decimal.format(value.value)}
              </span>
            </span>
          ))}
        </div>
      )}
      {question.rows !== null && (
        <div className="results-matrix">
          {question.rows.map((row) => {
            const answered = row.options.reduce(
              (sum, option) => sum + option.count,
              0,
            );

            return (
              <div key={row.code} className="results-matrix__row">
                <span className="results-bars__label">{row.label}</span>
                <span className="results-matrix__stack" aria-hidden="true">
                  {row.options.map((option, index) => (
                    <span
                      key={option.code}
                      className={`results-matrix__part results-matrix__part--${index % 6}`}
                      style={{ width: `${percent(option.count, answered)}%` }}
                    />
                  ))}
                </span>
                <span className="results-bars__value">
                  {row.options
                    .map((option) => `${option.label} ${option.count}`)
                    .join(" · ")}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {question.latest !== null && (
        <>
          <ul className="results-texts">
            {question.latest.map((text) => (
              <li key={`${text.at}-${text.text}`}>
                <span>{text.text}</span>
                <time dateTime={text.at}>
                  {new Intl.DateTimeFormat(dateLocale(locale), {
                    dateStyle: "medium",
                    ...(timeZone === undefined ? {} : { timeZone }),
                  }).format(new Date(text.at))}
                </time>
              </li>
            ))}
          </ul>
          {question.answered > question.latest.length && (
            <button
              type="button"
              className="results-link-button"
              onClick={onShowAll}
            >
              {t("showAll", { count: question.answered })}
            </button>
          )}
        </>
      )}
      {question.dates !== null && (
        <p className="results-card__muted">
          {t("dates", {
            earliest: dateAnswer(question.dates.earliest, locale),
            latest: dateAnswer(question.dates.latest, locale),
          })}
        </p>
      )}
    </section>
  );
}

/**
 * A file upload's card (AWK-102, mockup section 3): how many answered, files and their size; the latest files with who
 * sent them, as downloads behind the sign-in; the rest as one ZIP.
 */
function FilesCard({
  t,
  locale,
  question,
  files,
  number,
  total,
  timeZone,
  fileUrl,
  zipUrl,
}: {
  t: T;
  locale: Locale;
  question: QuestionResult;
  files: FileSummary;
  number: number;
  total: number;
  timeZone: string | undefined;
  fileUrl: (fileId: string) => string;
  zipUrl: string;
}) {
  const day = new Intl.DateTimeFormat(dateLocale(locale), {
    day: "numeric",
    month: "short",
    ...(timeZone === undefined ? {} : { timeZone }),
  });
  const more = files.count - files.latest.length;

  return (
    <section
      id={`result-${question.id}`}
      className="results-card"
      aria-label={`${number} ${question.text}`}
    >
      <h3>
        <span className="results-card__number">{number}</span> {question.text}
      </h3>
      <p className="results-card__meta">
        {[
          t("answeredOf", { count: question.answered, total }),
          files.count === 1
            ? t("filesOne")
            : t("filesMany", { count: files.count }),
          formatFileSize(files.bytes, locale),
        ].join(" · ")}
      </p>
      {files.latest.length > 0 && (
        <table className="results-files">
          <tbody>
            {files.latest.map((file) => (
              <tr key={file.id}>
                <td>{file.person ?? t("anonymous")}</td>
                <td>
                  <a href={fileUrl(file.id)} download={file.name}>
                    {file.name}
                  </a>
                </td>
                <td className="results-files__number">
                  {formatFileSize(file.size, locale)}
                </td>
                <td className="results-files__number">
                  {day.format(new Date(file.createdAt))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {files.count > 0 && (
        <p className="results-files__more">
          {more > 0 && `${t("filesMore", { count: more })} · `}
          <a href={zipUrl} download>
            {t("downloadZip")}
          </a>
        </p>
      )}
    </section>
  );
}

/** The privacy notice's answer as in the mockup (AWK-101): "Agreed" in the good-state green, "Not agreed" muted. */
function Agreement({
  agreed,
  text,
}: {
  agreed: boolean | null | undefined;
  text: string;
}) {
  return agreed === true || agreed === false ? (
    <span className={agreed ? "results-agreed" : "results-not-agreed"}>
      {text}
    </span>
  ) : (
    <>{text}</>
  );
}

type ListState = {
  rows: ResponseRow[];
  page: ResponsePage | null;
  loading: boolean;
  failed: boolean;
};

/**
 * A date answer as people read it (AWK-100): "24 Dec 2026", "1 Feb 2026, 14:30"; German "24. Dez. 2026". It is the
 * respondent's own day and time, so no time zone moves it. A time alone, or anything else, stays as it is.
 */
export function dateAnswer(value: string, locale: Locale): string {
  const found = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value);

  if (found === null) {
    return value;
  }

  const [, year, month, day, hour, minute] = found;
  const at = new Date(
    Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour ?? 0),
      Number(minute ?? 0),
    ),
  );

  return new Intl.DateTimeFormat(dateLocale(locale), {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(hour === undefined
      ? {}
      : { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
    timeZone: "UTC",
  }).format(at);
}

function ResponseList({
  t,
  locale,
  client,
  surveyId,
  filter,
  language,
  searchDelayMs,
  timeZone,
  fields,
  personFilter,
  onPersonFilter: setPersonFilter,
  onTotal,
  person,
  personName: chosenName,
  onPersonName,
  allCount,
  onAllPeople,
  onOpenPerson,
}: {
  t: T;
  locale: Locale;
  client: ResultsClient;
  surveyId: string;
  filter: ResultsFilter;
  language: string;
  searchDelayMs: number;
  timeZone: string | undefined;
  fields: FieldsState;
  personFilter: PersonFilter | null;
  onPersonFilter: (filter: PersonFilter | null) => void;
  onTotal: (total: number | null) => void;
  person: OnePerson | null;
  personName: string | null;
  onPersonName: (name: string) => void;
  allCount: number;
  onAllPeople: () => void;
  onOpenPerson: ((participantId: string) => void) | undefined;
}) {
  const words = useFieldWords(locale);
  // The grid as this person left it in this survey (AWK-137, W76): columns, their order and widths, sort and group.
  const [view, changeView, resetView] = useGridView(surveyId);
  const withPeople =
    fields.loaded &&
    !fields.anonymous &&
    fields.fields.some((field) => field.filled > 0);
  const { fail } = useFailure();
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [list, setList] = useState<ListState>({
    rows: [],
    page: null,
    loading: true,
    failed: false,
  });
  const [open, setOpen] = useState<string | null>(person?.responseId ?? null);
  const [attempt, setAttempt] = useState(0);
  const questions = list.page?.columns ?? [];
  const catalog = ordered(
    columnCatalog(t, words, questions, fields, withPeople),
    view,
  );
  const visible = catalog.filter((column) => isShown(view, column));
  const asked = [
    ...new Set(
      visible.flatMap((column) =>
        column.key === "person:name"
          ? ["first_name", "last_name"]
          : column.key.startsWith("person:")
            ? [column.key.slice(7)]
            : [],
      ),
    ),
  ];
  const sortColumn = catalog.find((column) => column.key === view.sort.key);
  const sort = sortParam(sortColumn, view.sort.key);
  // A sort on a column that went away goes back to Started.
  const sortKey =
    sort === null ||
    (sort !== undefined && sortColumn === undefined && list.page !== null)
      ? "started"
      : view.sort.key;
  const group =
    view.group !== null &&
    (list.page === null ||
      groupOptions(t, words, questions, fields, withPeople).some(
        (option) => option.key === view.group,
      ))
      ? view.group
      : null;
  const query: ResponseQuery = {
    ...filter,
    ...(search === "" ? {} : { search }),
    ...(view.sort.descending ? {} : { order: "oldest" as const }),
    ...(sortKey === "started" || sort === null || sort === undefined
      ? {}
      : { sort }),
    ...(personFilter === null
      ? {}
      : { field: personFilter.field, fieldValue: personFilter.value }),
    ...(asked.length === 0 ? {} : { fields: asked }),
    ...(person === null ? {} : { participant: person.participantId }),
    ...(timeZone === undefined ? {} : { timeZone }),
  };
  // One key for what the list shows; a new one starts it again from the top. Grouped, the list only names the columns.
  const key = JSON.stringify([
    filter,
    language,
    search,
    query.order,
    query.sort,
    attempt,
    personFilter,
    asked,
    person?.participantId,
    group !== null,
  ]);
  const groupsKey = JSON.stringify([
    filter,
    language,
    search,
    personFilter,
    person?.participantId,
    attempt,
  ]);
  const grouped = useGroups({
    client,
    surveyId,
    by: group,
    query,
    language,
    groupsKey,
    rowsKey: key,
  });
  const searchId = useId();

  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), searchDelayMs);

    return () => clearTimeout(timer);
  }, [typed, searchDelayMs]);

  useEffect(() => {
    let current = true;
    setList((now) => ({
      rows: [],
      page: now.page === null ? null : { ...now.page, items: [], next: null },
      loading: true,
      failed: false,
    }));
    client
      .responses(
        surveyId,
        group === null ? query : { ...query, limit: 1 },
        language,
      )
      .then(
        (page) =>
          current &&
          setList({
            rows: group === null ? [...page.items] : [],
            page,
            loading: false,
            failed: false,
          }),
        () =>
          current &&
          setList({ rows: [], page: null, loading: false, failed: true }),
      );

    return () => {
      current = false;
    };
  }, [key]);

  // The export counts what the field filter selects; a search is not part of an export.
  const listTotal = list.loading ? null : (list.page?.total ?? null);
  useEffect(
    () => onTotal(search === "" ? listTotal : null),
    [listTotal, search],
  );

  const more = () => {
    const cursor = list.page?.next;

    if (
      cursor === null ||
      cursor === undefined ||
      list.loading ||
      group !== null
    ) {
      return;
    }

    setList((current) => ({ ...current, loading: true }));
    client.responses(surveyId, { ...query, cursor }, language).then(
      (page) =>
        setList((current) => ({
          rows: [...current.rows, ...page.items],
          page,
          loading: false,
          failed: false,
        })),
      (error: unknown) => {
        setList((current) => ({ ...current, loading: false }));
        fail(t("moreNotLoaded"), error);
      },
    );
  };

  const dateTime = new Intl.DateTimeFormat(dateLocale(locale), {
    dateStyle: "medium",
    timeStyle: "short",
    ...(timeZone === undefined ? {} : { timeZone }),
  });
  const duration = (seconds: number | null) =>
    seconds === null
      ? "—"
      : seconds < 60
        ? t("seconds", { count: seconds })
        : t("minutes", { count: Math.round(seconds / 60) });
  const decimal = new Intl.NumberFormat(dateLocale(locale), {
    maximumFractionDigits: 1,
  });
  const statusText = (status: ResponseRow["status"]) =>
    status === "complete" ? t("statusComplete") : t("statusPartial");
  const byId = new Map(questions.map((question) => [question.id, question]));
  // Grouped, the rows are the open groups' rows in their order.
  const groupItems = grouped.groups?.items ?? [];
  const shownRows: readonly ResponseRow[] =
    group === null
      ? list.rows
      : groupItems.flatMap((item) =>
          grouped.open.has(groupId(item.value))
            ? (grouped.rows[groupId(item.value)]?.rows ?? [])
            : [],
        );
  const index =
    open === null ? -1 : shownRows.findIndex((row) => row.id === open);
  const widthOf = (column: GridColumnInfo) =>
    column.key === "status"
      ? 120
      : column.key === "duration"
        ? 90
        : column.key === "language"
          ? 90
          : column.key === "person:name"
            ? 160
            : column.part === "person"
              ? 140
              : column.type === undefined
                ? 140
                : numberTypes.has(column.type)
                  ? 100
                  : column.type === "date"
                    ? 130
                    : column.type === "short-text" ||
                        column.type === "long-text"
                      ? 240
                      : 160;
  const answerCell = (column: ResponseColumn) => (row: ResponseRow) =>
    column.type === "privacy" ? (
      <Agreement
        agreed={row.agreed}
        text={row.answers[column.variable] ?? ""}
      />
    ) : row.changed?.[column.variable] !== undefined ? (
      <ChangedAnswer
        t={t}
        text={
          column.type === "date"
            ? dateAnswer(row.answers[column.variable] ?? "", locale)
            : (row.answers[column.variable] ?? "")
        }
        was={
          column.type === "date"
            ? dateAnswer(row.changed[column.variable] ?? "", locale)
            : (row.changed[column.variable] ?? "")
        }
      />
    ) : column.type === "date" ? (
      dateAnswer(row.answers[column.variable] ?? "", locale)
    ) : (
      (row.answers[column.variable] ?? "")
    );
  const gridColumn = (
    column: GridColumnInfo,
    position: number,
  ): DataGridColumn<ResponseRow> => {
    const question = byId.get(column.key);
    const base = {
      key: column.key,
      width: widthOf(column),
      sortable: sortParam(column, column.key) !== null,
      ...(position >= 3 ? { phone: "hidden" as const } : {}),
    };

    if (question !== undefined) {
      return {
        ...base,
        header: question.variable,
        subheader: question.text,
        ...(numberTypes.has(question.type) ? { align: "end" as const } : {}),
        ...(question.type === "short-text" || question.type === "long-text"
          ? { wrap: true }
          : {}),
        cell: answerCell(question),
      };
    }

    return column.key === "status"
      ? {
          ...base,
          header: t("status"),
          cell: (row) => (
            <span className={`results-status results-status--${row.status}`}>
              {statusText(row.status)}
            </span>
          ),
        }
      : column.key === "duration"
        ? {
            ...base,
            header: t("duration"),
            align: "end",
            cell: (row) => duration(row.durationSeconds),
          }
        : column.key === "language"
          ? {
              ...base,
              header: t("lang"),
              cell: (row) => row.language.toUpperCase(),
            }
          : column.key === "person:name"
            ? {
                ...base,
                header: t("person"),
                cell: (row) => personName(row.person),
              }
            : {
                ...base,
                header: column.title,
                cell: (row) => row.person?.[column.key.slice(7)] ?? "",
              };
  };
  const gridColumns: DataGridColumn<ResponseRow>[] = [
    {
      key: "started",
      header: t("started"),
      align: "end",
      sortable: true,
      phone: "title",
      width: 196,
      cell: (row) => dateTime.format(new Date(row.startedAt)),
    },
    ...visible.map(gridColumn),
  ];
  const groups: DataGridGroup<ResponseRow>[] | undefined =
    group === null
      ? undefined
      : groupItems.map((item) => {
          const id = groupId(item.value);
          const loaded = grouped.rows[id];
          const rest = item.count - (loaded?.rows?.length ?? 0);

          return {
            key: id,
            label: (
              <>
                {groupName(t, locale, group, item.value, item.label)}
                <span className="results-group__count">
                  {item.count === 1
                    ? t("groupCountOne")
                    : t("groupCount", { count: item.count })}
                </span>
              </>
            ),
            open: grouped.open.has(id),
            onToggle: () => grouped.toggle(item.value),
            rows: loaded?.rows ?? null,
            summary: Object.fromEntries(
              visible
                .filter(
                  (column) =>
                    byId.get(column.key) !== undefined &&
                    item.averages[byId.get(column.key)!.variable] !== undefined,
                )
                .map((column) => [
                  column.key,
                  t("average", {
                    value: decimal.format(
                      item.averages[byId.get(column.key)!.variable]!,
                    ),
                  }),
                ]),
            ),
            ...(loaded?.rows != null && rest > 0 && !loaded.all
              ? {
                  more: (
                    <>
                      {t("groupMore", { count: rest })}
                      {" · "}
                      <button
                        type="button"
                        className="results-link-button"
                        disabled={loaded.loading}
                        onClick={() => grouped.showAll(item.value)}
                      >
                        {t("groupShowAll", { count: item.count })}
                      </button>
                    </>
                  ),
                }
              : {}),
          };
        });

  return (
    <div
      className={
        open === null
          ? "results-responses"
          : "results-responses results-responses--open"
      }
    >
      <div className="results-responses__list">
        <p className="results-search">
          <label htmlFor={searchId} className="results-hidden">
            {t("search")}
          </label>
          <input
            id={searchId}
            type="search"
            placeholder={`${t("search")}…`}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
          <span className="results-personbar" data-help="results-person-fields">
            {person !== null && (
              <span className="results-tag">
                {t("personIs", { name: chosenName ?? "…" })}
                <button
                  type="button"
                  className="results-tag__remove"
                  aria-label={t("personFilterRemove")}
                  onClick={onAllPeople}
                >
                  ✕
                </button>
              </span>
            )}
            <GroupMenu
              t={t}
              options={groupOptions(t, words, questions, fields, withPeople)}
              value={group}
              onChange={(next) =>
                changeView((now) => ({ ...now, group: next }))
              }
            />
            {withPeople && (
              <FieldFilter
                t={t}
                locale={locale}
                state={fields}
                current={personFilter}
                onChange={setPersonFilter}
              />
            )}
            <ColumnsMenu
              t={t}
              columns={catalog}
              view={view}
              onShown={(keys, shown) =>
                changeView((now) => ({
                  ...now,
                  shown: {
                    ...now.shown,
                    ...Object.fromEntries(keys.map((each) => [each, shown])),
                  },
                }))
              }
              onOrder={(order) => changeView((now) => ({ ...now, order }))}
              onReset={resetView}
            />
          </span>
        </p>
        {group !== null && grouped.failed && (
          <p className="results-only-person">{t("groupsFailed")}</p>
        )}
        <DataGrid
          label={t("responses")}
          columns={gridColumns}
          rows={
            group === null
              ? list.page === null || (list.loading && list.rows.length === 0)
                ? null
                : list.rows
              : grouped.groups === null
                ? null
                : shownRows
          }
          rowKey={(row) => row.id}
          sort={{ key: sortKey, descending: view.sort.descending }}
          onSort={(next) => changeView((now) => ({ ...now, sort: next }))}
          descendingFirst
          widths={{
            widths: view.widths,
            onWidth: (column, width) =>
              changeView((now) => ({
                ...now,
                widths: Object.fromEntries(
                  Object.entries({ ...now.widths, [column]: width }).filter(
                    (entry): entry is [string, number] => entry[1] !== null,
                  ),
                ),
              })),
          }}
          {...(groups === undefined ? {} : { groups })}
          onOpen={(row) => setOpen(row.id)}
          active={open}
          stickyFirst
          {...(group === null
            ? {
                more: {
                  total: list.page?.total ?? 0,
                  loading:
                    list.loading && list.page !== null && list.rows.length > 0,
                  onMore: more,
                },
              }
            : {})}
          empty={<p>{t("noMatch")}</p>}
          error={group === null ? list.failed : grouped.failed}
          onRetry={() => setAttempt((count) => count + 1)}
          texts={dataGridTexts(locale)}
        />
        {group !== null && grouped.groups?.more === true && (
          <p className="results-only-person">{t("groupsCut")}</p>
        )}
        {person !== null && (
          <p className="results-only-person">
            {t("onlyPerson", { name: chosenName ?? "…" })}
            {" · "}
            <button
              type="button"
              className="results-link-button"
              onClick={onAllPeople}
            >
              {t("showAllCount", { count: allCount })}
            </button>
          </p>
        )}
      </div>
      {open !== null && (
        <ResponsePanel
          t={t}
          locale={locale}
          client={client}
          surveyId={surveyId}
          responseId={open}
          statusText={statusText}
          dateTime={dateTime}
          answerText={(id, value) =>
            byId.get(id)?.type === "date" ? dateAnswer(value, locale) : value
          }
          duration={duration}
          onPrevious={
            index > 0 ? () => setOpen(shownRows[index - 1]!.id) : undefined
          }
          onNext={
            index >= 0 && index < shownRows.length - 1
              ? () => setOpen(shownRows[index + 1]!.id)
              : undefined
          }
          onClose={() => setOpen(null)}
          onPerson={(who) =>
            who.participantId === person?.participantId &&
            who.name != null &&
            onPersonName(who.name)
          }
          onOpenPerson={onOpenPerson}
        />
      )}
    </div>
  );
}

function ResponsePanel({
  t,
  locale,
  client,
  surveyId,
  responseId,
  statusText,
  dateTime,
  answerText,
  duration,
  onPrevious,
  onNext,
  onClose,
  onPerson,
  onOpenPerson,
}: {
  t: T;
  locale: Locale;
  client: ResultsClient;
  surveyId: string;
  responseId: string;
  statusText: (status: ResponseRow["status"]) => string;
  dateTime: Intl.DateTimeFormat;
  /** An answer as people read it: dates and times in the page's language. */
  answerText: (id: string, value: string) => string;
  duration: (seconds: number | null) => string;
  onPrevious: (() => void) | undefined;
  onNext: (() => void) | undefined;
  onClose: () => void;
  /** Who answered, once the response is in (AWK-136). */
  onPerson: (person: NonNullable<ResponseDetail["person"]>) => void;
  onOpenPerson: ((participantId: string) => void) | undefined;
}) {
  const [detail, setDetail] = useState<ResponseDetail | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const panel = useRef<HTMLElement>(null);
  const [view, setView] = useResponseView();
  const [full, setFull] = useState(false);

  useEffect(() => {
    let current = true;
    setDetail(null);
    setFailed(null);
    client.response(surveyId, responseId).then(
      (answer) => {
        if (current) {
          setDetail(answer);
          answer.person != null && onPerson(answer.person);
        }
      },
      (error: unknown) => current && setFailed(error ?? new Error("response")),
    );

    return () => {
      current = false;
    };
  }, [client, surveyId, responseId]);

  useEffect(() => {
    panel.current?.focus();
  }, []);

  return (
    <aside
      ref={panel}
      className="results-panel"
      aria-label={t("response")}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          onClose();
        }
      }}
    >
      <div className="results-panel__head">
        <h2>{t("response")}</h2>
        <span className="designer-bar__grow" />
        <button
          type="button"
          className="results-icon results-icon--full"
          aria-label={t("fullSize")}
          title={t("fullSize")}
          disabled={detail === null}
          onClick={() => setFull(true)}
        >
          <svg
            viewBox="0 0 16 16"
            width="14"
            height="14"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" />
          </svg>
        </button>
        <button
          type="button"
          className="results-icon"
          aria-label={t("previous")}
          disabled={onPrevious === undefined}
          onClick={onPrevious}
        >
          ‹
        </button>
        <button
          type="button"
          className="results-icon"
          aria-label={t("next")}
          disabled={onNext === undefined}
          onClick={onNext}
        >
          ›
        </button>
        <button
          type="button"
          className="results-icon"
          aria-label={t("close")}
          onClick={onClose}
        >
          ✕
        </button>
      </div>
      {detail === null && failed !== null ? (
        <LoadFailed
          title={t("responseNotLoaded")}
          caught={failed}
          locale={locale}
        />
      ) : detail === null ? (
        <div aria-busy="true">
          <Skeleton width="80%" height="14px" />
          <Skeleton width="60%" height="14px" />
        </div>
      ) : (
        <>
          <div className="results-panel__top">
            {detail.person != null && (
              <div className="results-panel__person">
                <h3>{detail.person.name || detail.person.email}</h3>
                <p>
                  {detail.person.email}
                  {onOpenPerson !== undefined && (
                    <>
                      {" · "}
                      <button
                        type="button"
                        className="results-link-button"
                        onClick={() =>
                          onOpenPerson(detail.person!.participantId)
                        }
                      >
                        {t("openInParticipants")}
                      </button>
                    </>
                  )}
                </p>
              </div>
            )}
            <p className="results-card__muted">
              {[
                statusText(detail.status),
                t("versionShort", { number: detail.version }),
                detail.language.toUpperCase(),
                dateTime.format(
                  new Date(detail.completedAt ?? detail.startedAt),
                ),
                duration(detail.durationSeconds),
              ]
                .filter((part) => part !== "—")
                .join(" · ")}
            </p>
            <ResponseViewSwitch t={t} view={view} onChange={setView} />
          </div>
          <div
            className="results-panel__body"
            role="region"
            aria-label={t(view === "seen" ? "viewSeen" : "viewAnswers")}
            tabIndex={0}
          >
            {view === "seen" ? (
              <SeenFrame t={t} surveyId={surveyId} responseId={responseId} />
            ) : (
              <dl className="results-answers">
                {detail.answers.map((answer, position) => (
                  <div
                    key={`${answer.id}-${position}`}
                    className={
                      answer.value === null &&
                      (answer.files == null || answer.files.length === 0)
                        ? "results-answer results-answer--empty"
                        : "results-answer"
                    }
                  >
                    <dt>{answer.text}</dt>
                    <dd>
                      {answer.files !== undefined &&
                      answer.files !== null &&
                      answer.files.length > 0 ? (
                        <span className="results-answer-files">
                          {answer.files.map((file) => (
                            <a
                              key={file.id}
                              href={client.fileUrl(surveyId, file.id)}
                              download={file.name}
                            >
                              {file.name}
                            </a>
                          ))}
                        </span>
                      ) : answer.value === null ? (
                        <span className="results-answer__none">
                          {t("notAnswered")}
                        </span>
                      ) : answer.agreed === true || answer.agreed === false ? (
                        <Agreement agreed={answer.agreed} text={answer.value} />
                      ) : (
                        answerText(answer.id, answer.value)
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          {full && (
            <SeenFull
              t={t}
              locale={locale}
              client={client}
              surveyId={surveyId}
              responseId={responseId}
              heading={{
                title:
                  detail.person?.name || detail.person?.email || t("response"),
                line: [
                  statusText(detail.status),
                  detail.language.toUpperCase(),
                  t("versionShort", { number: detail.version }),
                ].join(" · "),
              }}
              onClose={() => {
                setFull(false);
                panel.current?.focus();
              }}
            />
          )}
        </>
      )}
    </aside>
  );
}

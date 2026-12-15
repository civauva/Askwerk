// SPDX-License-Identifier: AGPL-3.0-only
import "./surveys.css";
import { ApiError, type Me, type SampleSurvey, type SurveyImportPreview, type SurveyList, type SurveyListItem, type SurveysClient, type SurveyStatus, type SurveyTemplate } from "@askwerk/app-client";
import { createTranslator, themePresets, type Locale, type ThemeTokens, type Translate } from "@askwerk/schema";
import { ContentCard } from "./ContentCard";
import { LookThumb } from "../designer/look/LookThumb";
import { ComboBox, DataGrid, dataGridTexts, pageSizes, sortFromParam, sortToParam, Switch, type DataGridColumn, type DataGridSort, Dialog } from "@askwerk/ui";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { browserStorage, type PreferenceStorage } from "../account/AccountApp";
import { surveysMessages, type SurveysMessageKey } from "./messages";
import { importErrors, importText, type ImportError } from "./importText";
import { PageBar } from "../shell/PageBar";

type SurveyListPageProps = {
  client: SurveysClient;
  me: Me;
  locale: Locale;
  onOpen: (surveyId: string) => void;
  /** Opens a survey's results (AWK-24); the response count becomes a button when given. */
  onOpenResults?: (surveyId: string) => void;
  /** The address's query (?page=2&sort=title&size=25), where the list keeps its place (W13 A). */
  address?: string;
  onAddress?: (query: string) => void;
  /** Remembers the page size on this device. */
  storage?: PreferenceStorage;
  now?: () => Date;
  timeZone?: string;
  searchDelayMs?: number;
  /** Whether the list shows the demo surveys; the person's own setting (W48, AWK-78), me.showDemos when not given. */
  showDemos?: boolean;
  /** Stores the person's demo switch. */
  saveDemos?: (show: boolean) => Promise<void>;
};

const defaultSort = "-changed";
const defaultSize = 50;
const sizeKey = "askwerk.grid.surveys.size";
/** List or Cards (W32), remembered per person on this device. */
export const viewKey = (userId: string, list: string) => `askwerk.view.${list}.${userId}`;
export type ListView = "list" | "cards";

/** Page, sort and size from the address; the size falls back to the one remembered on this device. */
function readPlace(address: string, remembered: string | null) {
  const query = new URLSearchParams(address);
  const size = [query.get("size"), remembered].map(Number).find((value) => (pageSizes as readonly number[]).includes(value)) ?? defaultSize;
  const page = Math.max(1, Math.floor(Number(query.get("page")) || 1));

  return { page, sort: sortFromParam(query.get("sort") || defaultSort), size };
}

/** Only what differs from the defaults goes into the address. */
function writePlace(page: number, sort: DataGridSort, size: number): string {
  const query = new URLSearchParams();
  page > 1 && query.set("page", String(page));
  sortToParam(sort) !== defaultSort && query.set("sort", sortToParam(sort));
  size !== defaultSize && query.set("size", String(size));
  const text = query.toString();

  return text ? `?${text}` : "";
}

type Filter = "all" | SurveyStatus;

const filters: [Filter, SurveysMessageKey][] = [
  ["all", "filterAll"],
  ["draft", "filterDraft"],
  ["published", "filterPublished"],
  ["closed", "filterClosed"],
  // Archived surveys (AWK-100): out of All, found and restored here; the chip shows once there is one.
  ["archived", "filterArchived"],
];

const editorRoles = ["owner", "admin", "editor"];

/** The organisation's surveys (AWK-15 step 3, W6): filters, search, rows that open the designer, and New survey. */
export function SurveyListPage({
  client,
  me,
  locale,
  onOpen,
  onOpenResults,
  address = "",
  onAddress,
  storage = browserStorage,
  now = () => new Date(),
  timeZone,
  searchDelayMs = 250,
  showDemos: shownAtStart,
  saveDemos,
}: SurveyListPageProps) {
  const t = createTranslator(surveysMessages, locale);
  const count = new Intl.NumberFormat(locale);
  const organisation = me.organisations.find((candidate) => candidate.id === me.currentOrganisationId) ?? me.organisations[0];
  const canCreate = organisation !== undefined && editorRoles.includes(organisation.role);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [place] = useState(() => readPlace(address, storage.get(sizeKey)));
  const [page, setPage] = useState(place.page);
  const [sort, setSort] = useState<DataGridSort>(place.sort);
  const [size, setSize] = useState(place.size);
  const [list, setList] = useState<SurveyList | null>(null);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  // The demos (W48, AWK-78): each person shows or hides them in their own lists.
  const [showDemos, setShowDemos] = useState(shownAtStart ?? me.showDemos !== false);
  const changeDemos = (next: boolean) => {
    setShowDemos(next);
    setPage(1);
    void saveDemos?.(next).catch(() => undefined);
  };
  const [view, setView] = useState<ListView>(() => (storage.get(viewKey(me.id, "surveys")) === "cards" ? "cards" : "list"));
  const changeView = (next: ListView) => {
    setView(next);
    storage.set(viewKey(me.id, "surveys"), next);
  };
  // What the cards show (W38): what each survey asks, or its key result; remembered like List or Cards.
  const [show, setShow] = useState<"contents" | "key">(() => (storage.get(viewKey(me.id, "surveys-show")) === "key" ? "key" : "contents"));
  const changeShow = (next: "contents" | "key") => {
    setShow(next);
    storage.set(viewKey(me.id, "surveys-show"), next);
  };

  // Lists already fetched, by what was asked (W42, AWK-58): switching List and Cards back and forth shows them at once,
  // and pointing at Cards fetches the cards before the click.
  const fetched = useRef(new Map<string, Promise<SurveyList>>());
  const query = useCallback(
    (cards: boolean) => ({ ...(filter !== "all" && { status: filter }), search, sort: sortToParam(sort), offset: (page - 1) * size, limit: size, ...(cards && { cards: true }), ...(!showDemos && { demos: false }) }),
    [filter, search, sort, page, size, showDemos],
  );
  const fetchList = useCallback(
    (cards: boolean) => {
      const asked = query(cards);
      const key = JSON.stringify(asked);
      let pending = fetched.current.get(key);

      if (pending === undefined) {
        pending = client.list(asked);
        pending.catch(() => fetched.current.delete(key));
        fetched.current.set(key, pending);
      }

      return pending;
    },
    [client, query],
  );

  const viewNow = useRef(view);
  viewNow.current = view;
  const load = useCallback(async () => {
    setFailed(false);
    fetched.current.clear();

    try {
      setList(await fetchList(viewNow.current === "cards"));
    } catch {
      setFailed(true);
    }
  }, [fetchList]);

  const showView = useCallback(async () => {
    try {
      setList(await fetchList(view === "cards"));
    } catch {
      setFailed(true);
    }
  }, [fetchList, view]);

  // Only typing waits (W42): a changed filter, page or sort loads at once.
  const typed = useRef(search);
  useEffect(() => {
    const wait = typed.current !== search ? searchDelayMs : 0;
    typed.current = search;
    const timer = setTimeout(() => void load(), wait);

    return () => clearTimeout(timer);
  }, [load, search, searchDelayMs]);

  // List or Cards from what was fetched for the same question.
  const shownView = useRef(view);
  useEffect(() => {
    if (shownView.current !== view) {
      shownView.current = view;
      void showView();
    }
  }, [view, showView]);

  const latestOnAddress = useRef(onAddress);
  latestOnAddress.current = onAddress;
  useEffect(() => latestOnAddress.current?.(writePlace(page, sort, size)), [page, sort, size]);

  // Hidden demos do not make the organisation empty: the list stays, with its switch to show them again.
  const archivedCount = list?.counts.archived ?? 0;
  const empty = list !== null && list.counts.all === 0 && archivedCount === 0 && (showDemos || (list.demos ?? 0) === 0);
  const hiddenDemos = !showDemos && (list?.demos ?? 0) > 0 ? list!.demos! : 0;
  const hiddenNote = hiddenDemos === 0 ? null : hiddenDemos === 1 ? t("demosHiddenOne") : t("demosHidden", { count: hiddenDemos });
  const columns: DataGridColumn<SurveyListItem>[] = [
    {
      key: "title",
      header: t("title"),
      sortable: true,
      phone: "title",
      cell: (survey) => (
        <span className="surveys__title">
          <a
            href={`/surveys/${survey.id}`}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onOpen(survey.id);
            }}
          >
            {survey.title}
          </a>
          {survey.isDemo === true && <span className="surveys__demo">{t("demo")}</span>}
          <span className="surveys__muted">{t("by", { name: survey.isDemo === true ? "Askwerk" : survey.createdBy })}</span>
        </span>
      ),
    },
    {
      key: "status",
      header: t("status"),
      sortable: true,
      // A chip (W32): outlined, amber while a draft or changes wait.
      cell: (survey) => (
        <span className="surveys__status" data-draft={survey.status === "draft" || (survey.status === "published" && survey.hasChanges) ? "" : undefined}>
          {statusText(t, survey)}
        </span>
      ),
    },
    { key: "languages", header: t("languages"), cell: (survey) => survey.languages.map((language) => language.toUpperCase()).join(" ") },
    {
      key: "responses",
      header: t("responses"),
      sortable: true,
      cell: (survey) =>
        survey.publishedVersion === null ? (
          "—"
        ) : onOpenResults === undefined ? (
          count.format(Number(survey.responses))
        ) : (
          <button
            type="button"
            className="surveys__count"
            aria-label={Number(survey.responses) === 1 ? t("responseOne") : t("responsesCount", { count: Number(survey.responses) })}
            onClick={(event) => {
              event.stopPropagation();
              onOpenResults(survey.id);
            }}
          >
            {count.format(Number(survey.responses))}
          </button>
        ),
    },
    { key: "changed", header: t("changed"), sortable: true, cell: (survey) => changedText(t, locale, survey.updatedAt, now(), timeZone) },
  ];
  const grid = (
    <DataGrid
      label={t("surveys")}
      columns={columns}
      rows={list?.items ?? null}
      rowKey={(survey) => survey.id}
      sort={sort}
      onSort={setSort}
      onOpen={(survey) => onOpen(survey.id)}
      paging={{
        page,
        pageSize: size,
        total: list?.total ?? 0,
        ...(hiddenNote !== null && { note: hiddenNote }),
        onPage: setPage,
        onPageSize: (next) => {
          setSize(next);
          storage.set(sizeKey, String(next));
        },
      }}
      empty={
        <>
          <p>{search.trim() === "" ? t("nothingFound") : t("noMatch", { search: search.trim() })}</p>
          {hiddenNote !== null && <p className="surveys__muted">{hiddenNote}</p>}
          {search.trim() !== "" && (
            <button type="button" className="surveys__button" onClick={() => changeSearch("")}>
              {t("clearSearch")}
            </button>
          )}
          {search.trim() !== "" && filter !== "archived" && archivedCount > 0 && (
            <button type="button" className="surveys__button" onClick={() => (setFilter("archived"), setPage(1))}>
              {t("searchArchived")}
            </button>
          )}
        </>
      }
      error={failed}
      onRetry={() => void load()}
      texts={dataGridTexts(locale)}
    />
  );

  function changeSearch(value: string) {
    setSearch(value);
    setPage(1);
  }

  return (
    <main className={view === "cards" ? "surveys surveys--cards" : "surveys"} lang={locale}>
      <PageBar
        title={t("surveys")}
        actions={
          canCreate && !empty ? (
            <button type="button" className="surveys__button surveys__button--primary" data-help="new-survey" onClick={() => setCreating(true)}>
              {t("newSurvey")}
            </button>
          ) : undefined
        }
      />

      {list === null && grid}

      {empty && (
        <section className="surveys__empty" aria-labelledby="surveys-empty">
          <h2 id="surveys-empty">{t("emptyTitle")}</h2>
          {canCreate ? (
            <>
              <p className="surveys__muted">{t("emptyText")}</p>
              <button type="button" className="surveys__button surveys__button--primary" onClick={() => setCreating(true)}>
                <span aria-hidden="true">+ </span>
                {t("createFirst")}
              </button>
            </>
          ) : (
            <p className="surveys__muted">{t("emptyReadOnly", { organisation: organisation?.name ?? "" })}</p>
          )}
        </section>
      )}

      {list !== null && !empty && (
        <>
          <div className="surveys__tools">
            <input
              type="search"
              className="surveys__search"
              data-help="find-survey"
              aria-label={t("searchSurveys")}
              placeholder={t("searchSurveys")}
              value={search}
              onChange={(event) => changeSearch(event.target.value)}
            />
            <span className="surveys__chips" role="group" aria-label={t("filters")} data-help="survey-filters">
              {filters.filter(([key]) => key !== "archived" || archivedCount > 0 || filter === "archived").map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={filter === key}
                  onClick={() => {
                    setFilter(key);
                    setPage(1);
                  }}
                >
                  {t(label, { count: list.counts[key] ?? 0 })}
                </button>
              ))}
            </span>
            {/* At the right end, also when the row wraps (W38): the demo switch (W48 A), what the cards show, then List or Cards. */}
            <span className="view-end">
              {(list.demos ?? 0) > 0 && (
                <span className="surveys__demos" data-help="demo-surveys">
                  <Switch label={t("demoSurveys")} checked={showDemos} onChange={changeDemos} />
                </span>
              )}
              {view === "cards" && (
                <span className="view-show">
                  <span id="surveys-cards-show">{t("cardsShow")}</span>
                  <span className="view-switch view-switch--inline" role="group" aria-labelledby="surveys-cards-show">
                    <button type="button" aria-pressed={show === "contents"} onClick={() => changeShow("contents")}>
                      {t("showContents")}
                    </button>
                    <button type="button" aria-pressed={show === "key"} onClick={() => changeShow("key")}>
                      {t("showKey")}
                    </button>
                  </span>
                </span>
              )}
              <span className="view-switch view-switch--inline" role="group" aria-label={t("view")} data-help="survey-view">
                <button type="button" aria-pressed={view === "list"} onClick={() => changeView("list")}>
                  {t("viewList")}
                </button>
                <button type="button" aria-pressed={view === "cards"} onPointerEnter={() => void fetchList(true).catch(() => undefined)} onFocus={() => void fetchList(true).catch(() => undefined)} onClick={() => changeView("cards")}>
                  {t("viewCards")}
                </button>
              </span>
            </span>
          </div>
          <div className="surveys__list" data-help="survey-list">
            {view === "list" ? (
              grid
            ) : (
              <SurveyCards t={t} locale={locale} now={now()} show={show} list={list} organisation={organisation?.name ?? ""} count={count} page={page} size={size} onPage={setPage} onOpen={onOpen} />
            )}
          </div>
        </>
      )}

      {creating && <NewSurveyDialog client={client} locale={locale} onCancel={() => setCreating(false)} onCreated={onOpen} />}
    </main>
  );
}

/** Cards (W32 card A): what each survey is and asks, how answering goes, and its facts. */
function SurveyCards({
  t,
  locale,
  now,
  show,
  list,
  organisation,
  count,
  page,
  size,
  onPage,
  onOpen,
}: {
  t: Translate<SurveysMessageKey>;
  locale: Locale;
  now: Date;
  show: "contents" | "key";
  list: SurveyList;
  organisation: string;
  count: Intl.NumberFormat;
  page: number;
  size: number;
  onPage: (page: number) => void;
  onOpen: (surveyId: string) => void;
}) {
  const total = Number(list.total);
  const from = (page - 1) * size + 1;

  if (list.items.length === 0) {
    return <p className="surveys__muted">{t("nothingFound")}</p>;
  }

  return (
    <>
      <ul className="front-cards" aria-label={t("surveys")}>
        {list.items.map((survey) =>
          survey.front == null ? null : (
            <ContentCard
              key={survey.id}
              front={survey.front}
              name={survey.title}
              locale={locale}
              organisation={organisation}
              now={now}
              show={show}
              onOpen={() => onOpen(survey.id)}
              openLabel={t("openSurvey", { title: survey.title })}
              footer={
                <>
                  <span className="front-card__chip" data-draft={survey.status === "draft" || survey.hasChanges ? "" : undefined}>
                    {statusText(t, survey)}
                  </span>
                  {survey.isDemo === true && <span className="surveys__demo">{t("demo")}</span>}
                  <span className="content-card__when">
                    {survey.front.publishedAt != null ? t("publishedOn", { date: shortDate(locale, survey.front.publishedAt) }) : t("changedOn", { date: shortDate(locale, survey.updatedAt) })}
                  </span>
                  <span className="grow" />
                  {survey.front.code != null && <span className="content-card__code">/s/{survey.front.code}</span>}
                  <span>{survey.languages.map((language) => language.toUpperCase()).join(" ")}</span>
                </>
              }
            />
          ),
        )}
      </ul>
      {total > size && (
        <div className="front-pager">
          <span>{t("pageOf", { from, to: Math.min(total, from + list.items.length - 1), total })}</span>
          <button type="button" className="surveys__button" disabled={page === 1} onClick={() => onPage(page - 1)}>
            {t("previous")}
          </button>
          <button type="button" className="surveys__button" disabled={page * size >= total} onClick={() => onPage(page + 1)}>
            {t("next")}
          </button>
        </div>
      )}
    </>
  );
}

/** "2 Oct" in the reader's language. */
function shortDate(locale: Locale, at: string): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, { day: "numeric", month: "short" }).format(new Date(at));
}

function statusText(t: Translate<SurveysMessageKey>, survey: SurveyListItem): string {
  switch (survey.status) {
    case "published":
      return survey.hasChanges ? t("statusChanged") : t("statusPublished", { version: survey.publishedVersion ?? 0 });
    case "closed":
      return t("statusClosed");
    case "archived":
      return t("statusArchived");
    default:
      return t("statusDraft");
  }
}

function changedText(t: Translate<SurveysMessageKey>, locale: Locale, updatedAt: string, now: Date, timeZone: string | undefined): string {
  const zone = timeZone !== undefined ? { timeZone } : {};
  const day = (value: Date) => new Intl.DateTimeFormat("en-CA", zone).format(value);
  const changed = new Date(updatedAt);
  const yesterday = new Date(now.getTime() - 86_400_000);

  if (day(changed) === day(now)) {
    return t("today", { time: new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...zone }).format(changed) });
  }

  if (day(changed) === day(yesterday)) {
    return t("yesterday");
  }

  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, { day: "numeric", month: "short", ...zone }).format(changed);
}

const languages = [
  ["de", "languageDe"],
  ["en", "languageEn"],
] as const;

/** New survey (W6 B): internal title, languages and the default language. */
/** The largest survey file read (AWK-123): as SurveyImporter.MaxBytes. */
const maxImportBytes = 10 * 1024 * 1024;

function NewSurveyDialog({ client, locale, onCancel, onCreated }: { client: SurveysClient; locale: Locale; onCancel: () => void; onCreated: (id: string) => void }) {
  const t = createTranslator(surveysMessages, locale);
  const id = useId();
  const title = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState<string[]>([locale]);
  const [defaultLanguage, setDefaultLanguage] = useState<string>(locale);
  const [error, setError] = useState<SurveysMessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  // From a template (AWK-17, W10 C): the template brings its languages, so only the title is asked for.
  const [start, setStart] = useState<"blank" | "template" | "sample" | "file">("blank");
  const fromTemplate = start === "template";
  const setFromTemplate = (on: boolean) => setStart(on ? "template" : "blank");
  // Or a sample (W26): a complete survey with its own look and sample answers.
  const [samples, setSamples] = useState<SampleSurvey<ThemeTokens>[] | null>(null);
  const [sampleId, setSampleId] = useState<string | null>(null);
  const [templates, setTemplates] = useState<SurveyTemplate[] | null>(null);
  const [templateId, setTemplateId] = useState<string | null>(null);
  // Or a LimeSurvey or Qualtrics export (AWK-123, W67): read first, then made into a draft.
  const it = importText(locale);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<SurveyImportPreview | null>(null);
  const [fileError, setFileError] = useState<ImportError | null>(null);

  function readFile(chosenFile: File | undefined) {
    if (chosenFile === undefined) {
      return;
    }

    setFile(chosenFile);
    setPreview(null);
    setFileError(null);

    if (chosenFile.size > maxImportBytes) {
      setFileError("file-too-large");
      return;
    }

    client.checkImport(chosenFile).then(
      (read) => {
        setPreview(read);
        setName((current) => (current.trim() === "" ? read.title : current));
      },
      (caught: unknown) => {
        const code = caught instanceof ApiError ? caught.problem.errors?.file?.[0] : undefined;
        setFileError(importErrors.find((each) => each === code) ?? "unknown");
      },
    );
  }

  function otherFile() {
    setFile(null);
    setPreview(null);
    setFileError(null);
  }

  useEffect(() => {
    if (fromTemplate && templates === null) {
      client.listTemplates().then(setTemplates, () => setTemplates([]));
    }
  }, [client, fromTemplate, templates]);

  useEffect(() => {
    if (start === "sample" && samples === null) {
      client.listSamples<ThemeTokens>().then(setSamples, () => setSamples([]));
    }
  }, [client, start, samples]);

  useEffect(() => title.current?.focus(), []);

  function toggle(language: string) {
    const next = chosen.includes(language) ? chosen.filter((item) => item !== language) : languages.map(([code]) => code).filter((code) => code === language || chosen.includes(code));
    setChosen(next);

    // The message goes as soon as its problem is solved (AWK-99).
    if (next.length > 0 && error === "languageRequired") {
      setError(null);
    }

    if (!next.includes(defaultLanguage) && next[0] !== undefined) {
      setDefaultLanguage(next[0]);
    }
  }

  function pickTemplate(chosenId: string) {
    setTemplateId(chosenId);
    setError((current) => (current === "chooseTemplate" ? null : current));
  }

  function pickSample(chosenId: string) {
    setSampleId(chosenId);
    setError((current) => (current === "chooseSample" ? null : current));
  }

  async function submit(event: FormEvent) {

    event.preventDefault();

    if (start === "file") {
      if (file === null || preview === null) {
        return;
      }

      setBusy(true);
      client.importSurvey(file, name).then(onCreated, () => {
        setError("somethingWrong");
        setBusy(false);
      });
      return;
    }

    if (start === "sample") {
      const sample = samples?.find((each) => each.id === sampleId);

      if (sample === undefined) {
        setError("chooseSample");
        return;
      }

      setBusy(true);
      client.createSample(sample.id, name.trim() || (sample.names[locale] ?? sample.names.en ?? sample.id)).then(onCreated, () => {
        setError("somethingWrong");
        setBusy(false);
      });
      return;
    }

    if (fromTemplate && templateId === null) {
      setError("chooseTemplate");
      return;
    }

    if (!fromTemplate && chosen.length === 0) {
      setError("languageRequired");
      return;
    }

    setBusy(true);

    try {
      onCreated(
        await client.create(
          fromTemplate && templateId !== null ? { title: name, languages: [], defaultLanguage: "", templateId } : { title: name, languages: chosen, defaultLanguage },
        ),
      );
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.problem.errors?.title?.[0] : undefined;
      setError(code === "title-required" ? "titleRequired" : code === "title-too-long" ? "titleTooLong" : "somethingWrong");
      setBusy(false);
    }
  }

  return (
    <Dialog title={t("newSurvey")} onClose={onCancel} className={start === "sample" ? "surveys__dialog surveys__dialog--wide" : start === "file" ? "surveys__dialog surveys__dialog--file" : "surveys__dialog"}>
        <form className="surveys__form" onSubmit={(event) => void submit(event)} noValidate>
          <fieldset className="surveys__field">
            <legend className="surveys__label">{t("startWith")}</legend>
            <span className="surveys__checks">
              <label className="surveys__check">
                <input type="radio" name={`${id}-start`} checked={start === "blank"} onChange={() => setFromTemplate(false)} />
                {t("blank")}
              </label>
              <label className="surveys__check">
                <input type="radio" name={`${id}-start`} checked={fromTemplate} onChange={() => setFromTemplate(true)} />
                {t("fromTemplate")}
              </label>
              <label className="surveys__check">
                <input type="radio" name={`${id}-start`} checked={start === "sample"} onChange={() => setStart("sample")} />
                {t("fromSample")}
              </label>
              <label className="surveys__check">
                <input type="radio" name={`${id}-start`} checked={start === "file"} onChange={() => setStart("file")} />
                {it.t("fromFile")}
              </label>
            </span>
          </fieldset>
          {start === "file" &&
            (file === null ? (
              <>
                <div
                  className="surveys__drop"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    readFile(event.dataTransfer.files[0]);
                  }}
                >
                  <b>{it.t("dropHere")}</b>
                  <label className="surveys__drop-choose">
                    <input type="file" className="surveys__file-input" accept=".lss,.qsf,.xml,.json" onChange={(event) => readFile(event.target.files?.[0])} />
                    {it.t("chooseFile")}
                  </label>
                </div>
                <p className="surveys__muted surveys__hint">{it.t("fileHint")}</p>
              </>
            ) : (
              <>
                <div className="surveys__file">
                  <span className="surveys__file-icon" aria-hidden="true">
                    {(file.name.split(".").pop() ?? "").slice(0, 4).toUpperCase()}
                  </span>
                  <span className="surveys__file-name">
                    <b>{file.name}</b>
                    <small>
                      {preview !== null
                        ? it.t(preview.pages === 1 ? "fileMetaOnePage" : "fileMeta", { source: it.source(preview.source, preview.version), pages: preview.pages, questions: preview.questions, languages: it.languages(preview.languages) })
                        : fileError === null
                          ? it.t("reading")
                          : `${Math.max(1, Math.round(file.size / 1024))} KB`}
                    </small>
                  </span>
                  <button type="button" className="surveys__button surveys__button--small" onClick={otherFile}>
                    {it.t("otherFile")}
                  </button>
                </div>
                {fileError !== null && (
                  <div className="surveys__file-error" role="alert">
                    <b>{it.error(fileError).title}</b>
                    <span>{it.error(fileError).text}</span>
                  </div>
                )}
                {preview !== null && (
                  <>
                    <div className="surveys__import-counts">
                      <div className="surveys__import-count">
                        <b>{preview.taken}</b>
                        <span>{it.t("taken")}</span>
                      </div>
                      <div className="surveys__import-count surveys__import-count--simplified">
                        <b>{preview.simplified}</b>
                        <span>{it.t("simplified")}</span>
                      </div>
                      <div className="surveys__import-count surveys__import-count--left-out">
                        <b>{preview.leftOut}</b>
                        <span>{it.t("leftOut")}</span>
                      </div>
                    </div>
                    {preview.lines.length > 0 && (
                      <ul className="surveys__import-lines" aria-label={it.t("lines")} tabIndex={0}>
                        {preview.lines.map((line, index) => (
                          <li key={index}>
                            <code>{line.question ?? it.t("survey")}</code>
                            <span className={`surveys__tag surveys__tag--${line.kind}`}>{it.t(line.kind === "simplified" ? "simplified" : "leftOut")}</span>
                            <span>{it.line(line)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </>
            ))}
          {fromTemplate &&
            (templates === null ? (
              <p role="status" aria-busy="true" className="surveys__muted">
                {t("loadingTemplates")}
              </p>
            ) : (
              <div className="surveys__templates" role="radiogroup" aria-label={t("template")}>
                {templates.map((template) => {
                  const shown = template.names?.[locale] ?? template.names?.en ?? template.name ?? template.id;
                  const languagesText = template.languages.map((language) => language.toUpperCase()).join(" ");

                  return (
                    <label key={template.id} className={`surveys__template${template.id === templateId ? " surveys__template--on" : ""}`}>
                      <input type="radio" name={`${id}-template`} checked={template.id === templateId} onChange={() => pickTemplate(template.id)} />
                      <b>{shown}</b>
                      <span className="surveys__muted">
                        {template.questions === 1 ? t("templateMetaOne", { languages: languagesText }) : t("templateMeta", { count: template.questions, languages: languagesText })}
                      </span>
                    </label>
                  );
                })}
              </div>
            ))}
          {start === "sample" &&
            (samples === null ? (
              <p role="status" aria-busy="true" className="surveys__muted">
                {t("loadingSamples")}
              </p>
            ) : (
              <>
                <p className="surveys__muted">{t("samplesLead")}</p>
                <div className="surveys__samples" role="radiogroup" aria-label={t("samples")}>
                  {samples.map((sample) => {
                    const preset = themePresets.find((each) => each.id === sample.look);
                    const shown = (text: Record<string, string>) => text[locale] ?? text.en ?? "";

                    return (
                      <label key={sample.id} className={`surveys__sample${sample.id === sampleId ? " surveys__sample--on" : ""}`}>
                        <input type="radio" className="surveys__sample-radio" name={`${id}-sample`} checked={sample.id === sampleId} onChange={() => pickSample(sample.id)} />

                        <span className="surveys__sample-thumb">
                          <LookThumb tokens={sample.tokens} question={shown(sample.preview.question)} choices={sample.preview.choices.map(shown)} />
                        </span>
                        <span className="surveys__sample-body">
                          <b>{shown(sample.names)}</b>
                          <span className="surveys__muted">{shown(sample.kind)} · {t("sampleLook",
 { look: preset?.name[locale] ?? sample.look })}</span>
                          <span className="surveys__muted">{t("sampleMeta", { questions: sample.questions, responses: sample.responses })}</span>
                          <span className="surveys__features">
                            {(sample.features[locale] ?? sample.features.en ?? []).map((feature) => (
                              <span key={feature}>{feature}</span>
                            ))}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </>
            ))}
          {(start !== "file" || preview !== null) && (
          <div className="surveys__field">
            <label className="surveys__label" htmlFor={`${id}-name`}>
              {t("titleLabel")}
            </label>
            <input
              id={`${id}-name`}
              ref={title}
              className="surveys__input"
              maxLength={200}
              value={name}
              aria-invalid={error === "titleRequired" || error === "titleTooLong"}
              aria-describedby={error !== null ? `${id}-error` : undefined}
              onChange={(event) => setName(event.target.value)}
            />
            {start === "file" && <span className="surveys__muted surveys__hint">{it.t("titleHint")}</span>}
          </div>
          )}
          {start === "blank" && (
          <fieldset className="surveys__field">
            <legend className="surveys__label">{t("languagesLabel")}</legend>
            <span className="surveys__checks">
              {languages.map(([code, label]) => (
                <label key={code} className="surveys__check">
                  <input type="checkbox" checked={chosen.includes(code)} onChange={() => toggle(code)} />
                  {t(label)}
                  {chosen.length > 1 && code === defaultLanguage && <span className="surveys__muted"> {t("defaultMark")}</span>}
                </label>
              ))}
            </span>
          </fieldset>
          )}
          {start === "blank" && chosen.length > 1 && (
            <div className="surveys__field">
              <span className="surveys__label" id={`${id}-default-label`}>
                {t("defaultLanguage")}
              </span>
              <ComboBox
                id={`${id}-default`}
                labelledBy={`${id}-default-label`}
                options={languages.filter(([code]) => chosen.includes(code)).map(([code, label]) => ({ value: code, label: t(label) }))}
                value={defaultLanguage}
                onChange={setDefaultLanguage}
                texts={{ choose: t("defaultLanguage") }}
              />
            </div>
          )}
          {error !== null && (
            <span id={`${id}-error`} className="surveys__error">
              {t(error)}
            </span>
          )}
          <div className="surveys__actions">
            <button type="button" className="surveys__button" onClick={onCancel}>
              {t("cancel")}
            </button>
            <button type="submit" className="surveys__button surveys__button--primary" disabled={busy || (start === "file" && preview === null)}>
              {t("create")}
            </button>
          </div>
        </form>
    </Dialog>
  );
}

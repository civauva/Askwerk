// SPDX-License-Identifier: AGPL-3.0-only
import "./admin.css";
import "../partners/partners.css";
import type { SampleSurvey, SurveyFront, SurveysClient, SurveyTemplate } from "@askwerk/app-client";
import { createTranslator, themePresets, type Locale, type ThemeTokens } from "@askwerk/schema";
import { ConfirmDialog, DataGrid, dataGridTexts, Dialog, RowTools, Switch, type DataGridColumn, type RowTool } from "@askwerk/ui";
import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { browserStorage, type PreferenceStorage } from "../account/AccountApp";
import { ContentCard } from "../surveys/ContentCard";
import { viewKey, type ListView } from "../surveys/SurveyListPage";
import { adminMessages } from "./messages";
import { PageBar } from "../shell/PageBar";
import { useFailure } from "../shell/failure";
import { ListFailed } from "./AdminPages";

/** partner: a partner's offered kit (W52), read-only here. */
type From = "askwerk" | "organisation" | "sample" | "partner";
/** The theme a kit's chip names (W49c): ours the theme the kit picked, Askwerk's and the samples the look they bring. */
type Chip = { name: string | null; accent: string | undefined };
type Row = { id: string; name: string; from: From; questions: number; languages: string[]; front: SurveyFront | null; theme: Chip; surveysMade: number | null; changedAt: string | null; partner?: string | null; offered?: boolean | null };
type Filter = "all" | From;

type TemplatesClient = Pick<SurveysClient, "listTemplates" | "listSamples" | "create" | "createSample" | "deleteTemplate" | "editTemplate" | "copyTemplate" | "newTemplate"> & Partial<Pick<SurveysClient, "offerTemplate">>;

/** The accent colour of a card's look, for the chip's dot. */
const accentOf = (front: SurveyFront | null | undefined) => (front?.look as Partial<ThemeTokens> | undefined)?.colours?.accent;

/** The look Askwerk's kits and the samples bring, by name: the theme it is drawn in, else the preset it started from. */
function lookChip(front: SurveyFront | null | undefined, locale: Locale): Chip {
  const preset = themePresets.find((each) => each.id === front?.lookPreset);

  return { name: front?.lookName ?? (preset === undefined ? null : (preset.name[locale] ?? preset.name.en ?? preset.id)), accent: accentOf(front) };
}

/** When a kit changed (W49c): "today 16:20", "12 Nov", or with the year when it is not this year's. */
function changed(at: string, locale: Locale, today: (time: string) => string, now = new Date()): string {
  const date = new Date(at);
  const tag = locale === "de" ? "de-DE" : "en-GB";

  if (date.toDateString() === now.toDateString()) {
    return today(new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit" }).format(date));
  }

  return new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) }).format(date);
}

/**
 * Survey kits (AWK-38, W29, W32, W49c): Askwerk's kits, the samples, and the organisation's own, each one click from a
 * new survey, as a list or as cards drawn in their looks. A kit brings questions, pages and texts; how it looks comes
 * from the theme it picked. The organisation's own open in the designer to edit; Askwerk's stay and copy to ours.
 */
export function TemplatesPage({
  client,
  locale,
  canEdit,
  onOpen,
  userId = "",
  organisation = "",
  storage = browserStorage,
}: {
  client: TemplatesClient;
  locale: Locale;
  canEdit: boolean;
  /** Opens a survey: a new one made from a template, or the one a template is edited in. */
  onOpen: (surveyId: string) => void;
  /** Whose List or Cards choice to remember. */
  userId?: string;
  organisation?: string;
  storage?: PreferenceStorage;
}) {
  const t = useMemo(() => createTranslator(adminMessages, locale), [locale]);
  const { fail } = useFailure();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState<{ caught: unknown } | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [view, setView] = useState<ListView>(() => (storage.get(viewKey(userId, "templates")) === "cards" ? "cards" : "list"));
  const text = (names: Record<string, string> | null | undefined, fallback: string) => names?.[locale] ?? names?.en ?? fallback;

  const load = useCallback(() => {
    Promise.all([client.listTemplates(), client.listSamples<ThemeTokens>().catch(() => [] as SampleSurvey<ThemeTokens>[])]).then(
      ([templates, samples]: [SurveyTemplate[], SampleSurvey<ThemeTokens>[]]) =>
        setRows([
          ...templates.map((template) => ({
            id: template.id,
            name: template.name ?? text(template.names, template.id),
            from: template.scope,
            questions: template.questions,
            languages: template.languages,
            front: template.front ?? null,
            // A kit of ours without a theme of its own draws in the default theme, by name like Askwerk's (AWK-99).
            theme: template.scope === "askwerk" ? lookChip(template.front, locale) : { name: template.theme?.name ?? lookChip(template.front, locale).name, accent: template.theme?.accent ?? accentOf(template.front) },
            surveysMade: template.scope === "organisation" ? (template.surveysMade ?? 0) : null,
            changedAt: template.changedAt ?? null,
            partner: template.from ?? null,
            offered: template.offered ?? null,
          })),
          ...samples.map((sample) => ({
            id: sample.id,
            name: text(sample.names, sample.id),
            from: "sample" as const,
            questions: sample.questions,
            languages: sample.languages,
            // Like a template's card (W32): its welcome page and what it asks.
            front: sample.front ?? { title: sample.names, text: sample.kind, defaultLanguage: "en", look: sample.tokens, lookPreset: sample.look },
            theme: lookChip(sample.front ?? { title: null, text: null, defaultLanguage: "en", look: sample.tokens, lookPreset: sample.look }, locale),
            surveysMade: null,
            changedAt: null,
          })),
        ]),
      (caught: unknown) => setFailed({ caught }),
    );
    // text depends on locale only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, locale]);

  useEffect(load, [load]);

  const use = (row: Row) =>
    void (row.from === "sample" ? client.createSample(row.id, row.name) : client.create({ title: row.name, languages: [], defaultLanguage: "", templateId: row.id })).then(onOpen, (caught: unknown) => fail(t("surveyNotMade"), caught));
  // Askwerk's and the samples are edited as a copy in Ours (W42, AWK-60); ours in place.
  const edit = (row: Row) => void (row.from === "organisation" ? client.editTemplate(row.id) : client.copyTemplate(row.id, locale)).then((opened) => onOpen(opened.surveyId), (caught: unknown) => fail(t("templateNotOpened"), caught));
  const changeView = (next: ListView) => {
    setView(next);
    storage.set(viewKey(userId, "templates"), next);
  };
  const fromText = (row: Row) => (row.from === "partner" ? (row.partner ?? "") : t(row.from === "askwerk" ? "fromAskwerk" : row.from === "sample" ? "fromSample" : "fromOrganisation"));
  // In a partner (W52), its own kits can be offered to its customers.
  const offering = client.offerTemplate !== undefined && (rows ?? []).some((row) => row.offered != null);
  const shown = (rows ?? []).filter((row) => (filter === "all" || row.from === filter) && row.name.toLowerCase().includes(search.trim().toLowerCase()));
  const counts = (key: Filter) => (rows ?? []).filter((row) => key === "all" || row.from === key).length;
  // A card's one action (W32): ours are edited, Askwerk's and the samples are used.
  const main = (row: Row) => (row.from === "organisation" ? () => edit(row) : () => use(row));
  const mainLabel = (row: Row) => (row.from === "organisation" ? t("editTemplateNamed", { name: row.name }) : t("useTemplate", { name: row.name }));

  // "Use kit" (W49c), then one small toolbar per row (W42b B): edit (a copy), and delete ours.
  const actions = (row: Row) => {
    const ours = row.from === "organisation";
    const tools: RowTool[] = canEdit
      ? [
          ours
            ? { icon: "square-pen", label: t("editTemplate"), name: t("editTemplateNamed", { name: row.name }), onClick: () => edit(row) }
            : row.from === "partner"
              ? { icon: "copy-plus", label: t("makeCopy"), name: t("copyPartnerKit", { name: row.name }), onClick: () => edit(row) }
              : { icon: "copy-plus", label: t("editCopy"), name: t("copyTemplateNamed", { name: row.name }), onClick: () => edit(row) },
          ...(ours ? [{ icon: "trash-2" as const, label: t("deleteTemplate"), name: `${t("deleteTemplate")}: ${row.name}`, danger: true, onClick: () => setRemoving(row) }] : []),
        ]
      : [];

    return (
      <span className="kits__actions" data-help="kit-actions">
        {canEdit && (
          <button type="button" className="admin__button admin__button--small" data-help="use-kit" aria-label={t("useTemplate", { name: row.name })} onClick={() => use(row)}>
            {t("useKit")}
          </button>
        )}
        <RowTools label={row.name} tools={tools} />
      </span>
    );
  };
  const by = (row: Row) => (row.from === "organisation" ? t("byOrganisation", { name: organisation }) : row.from === "partner" ? t("byOrganisation", { name: row.partner ?? "" }) : row.from === "sample" ? t("bySample") : t("byAskwerk"));

  const columns: DataGridColumn<Row>[] = [
    {
      key: "name",
      header: t("colTemplate"),
      phone: "title",
      cell: (row) => (
        <span className="kits__name">
          <b>{row.name}</b>
          {(row.from !== "organisation" || organisation !== "") && <span className="kits__by">{by(row)}</span>}
        </span>
      ),
    },
    { key: "theme", header: t("colTheme"), cell: (row) => <ThemeChip name={row.theme.name ?? t("defaultTheme")} accent={row.theme.accent} /> },
    // Where a kit comes from (W52): a partner's kits carry its name as a chip.
    ...((rows ?? []).some((row) => row.from === "partner")
      ? [{ key: "from", header: t("colFrom"), cell: (row: Row) => (row.from === "partner" ? <span className="partner-chip">{row.partner}</span> : row.from === "organisation" ? organisation || fromText(row) : fromText(row)) }]
      : []),
    ...(offering
      ? [
          {
            key: "offer",
            header: t("colOffer"),
            cell: (row: Row) =>
              row.offered == null ? null : (
                <Switch label={<span className="admin__hidden">{t("offerKit", { name: row.name })}</span>} checked={row.offered} onChange={(on) => void client.offerTemplate!(row.id, on).then(load, (caught: unknown) => fail(t("offerNotChanged"), caught))} />
              ),
          },
        ]
      : []),
    { key: "questions", header: t("colQuestions"), align: "end", cell: (row) => row.questions },
    { key: "made", header: t("colSurveysMade"), align: "end", cell: (row) => row.surveysMade ?? "—" },
    { key: "changed", header: t("colChanged"), cell: (row) => (row.changedAt === null ? "—" : changed(row.changedAt, locale, (time) => t("changedToday", { time }))) },
    { key: "actions", header: t("colActions"), align: "end", cell: actions },
  ];
  const filters: [Filter, Parameters<typeof t>[0]][] = [
    ["all", "templatesAll"],
    ["askwerk", "templatesAskwerk"],
    ["organisation", "templatesOurs"],
    ["sample", "templatesSamples"],
    ...(counts("partner") > 0 ? [["partner", "templatesPartner"] as [Filter, Parameters<typeof t>[0]]] : []),
  ];
  const partnerName = (rows ?? []).find((row) => row.from === "partner")?.partner ?? "";
  // With a search, "nothing" means nothing matches it (AWK-99).
  const empty = <p>{search.trim() === "" ? t("noTemplates") : t("noTemplatesMatch", { search: search.trim() })}</p>;

  return (
    <main className={view === "cards" ? "admin admin--wide admin--cards" : "admin admin--wide"} lang={locale}>
      <PageBar
        path={[{ place: "library" }]}
        title={t("templates")}
        actions={
          canEdit ? (
            <button type="button" className="admin__button" data-help="new-kit" onClick={() => setCreating(true)}>
              {t("newTemplate")}
            </button>
          ) : undefined
        }
      />
      <p className="admin__lead">{t("templatesLead")}</p>
      <div className="admin__tools">
        <input type="search" className="admin__search" data-help="kits-search" aria-label={t("searchTemplates")} placeholder={t("searchTemplates")} value={search} onChange={(event) => setSearch(event.target.value)} />
        <span className="admin__chips" role="group" aria-label={t("colFrom")} data-help="kits-filters">
          {filters.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {t(label, { count: counts(key), partner: partnerName })}
            </button>
          ))}
        </span>
        <span className="view-switch" role="group" aria-label={t("view")} data-help="kits-view">
          <button type="button" aria-pressed={view === "list"} onClick={() => changeView("list")}>
            {t("viewList")}
          </button>
          <button type="button" aria-pressed={view === "cards"} onClick={() => changeView("cards")}>
            {t("viewCards")}
          </button>
        </span>
      </div>
      {failed !== null && rows === null ? (
        <ListFailed title={t("templatesNotLoaded")} caught={failed.caught} locale={locale} onRetry={load} />
      ) : view === "list" || rows === null ? (
        <DataGrid label={t("templates")} columns={columns} rows={rows === null ? null : shown} rowKey={(row) => `${row.from}:${row.id}`} empty={empty} texts={dataGridTexts(locale === "de" ? "de" : "en")} />
      ) : shown.length === 0 ? (
        empty
      ) : (
        <ul className="front-cards" aria-label={t("templates")}>
          {shown.map((row) => (
            <ContentCard
              key={`${row.from}:${row.id}`}
              front={row.front ?? { title: null, text: null, defaultLanguage: "en", look: {} }}
              name={row.name}
              locale={locale}
              organisation={organisation}
              {...(canEdit ? { onOpen: main(row), openLabel: mainLabel(row) } : {})}
              footer={
                <>
                  <span className={row.from === "partner" ? "front-card__chip partner-chip" : "front-card__chip"}>{fromText(row)}</span>
                  <span>{row.questions === 1 ? t("questionOne") : t("questionsCount", { count: row.questions })}</span>
                  <span className="grow" />
                  {canEdit && (
                    <button type="button" className="admin__button admin__button--small" data-help={row.from === "organisation" ? "edit-kit" : "use-kit"} aria-label={mainLabel(row)} onClick={main(row)}>
                      {row.from === "organisation" ? t("editTemplate") : t("use")}
                    </button>
                  )}
                </>
              }
            />
          ))}
        </ul>
      )}
      {creating && <NewTemplateDialog client={client} locale={locale} onCancel={() => setCreating(false)} onCreated={onOpen} />}
      {removing !== null && (
        <ConfirmDialog
          title={t("deleteTemplate")}
          text={t("deleteTemplateAsk", { name: removing.name })}
          confirm={t("deleteTemplate")}
          cancel={t("cancel")}
          onCancel={() => setRemoving(null)}
          onConfirm={() => void client.deleteTemplate(removing.id).then(() => (setRemoving(null), load()), (caught: unknown) => (setRemoving(null), fail(t("templateNotDeleted"), caught)))}
        />
      )}
    </main>
  );
}

/** A theme by name with its accent colour as a dot (W49c), as in Themes. */
function ThemeChip({ name, accent }: { name: string; accent: string | undefined }) {
  return (
    <span className="theme-chip">
      <i className="theme-chip__dot" style={accent === undefined ? undefined : { background: `linear-gradient(135deg, ${accent} 0 50%, #1a1917 50%)` }} aria-hidden="true" />
      {name}
    </span>
  );
}

/** New kit (W32): a name, then the designer opens on the empty kit. */
function NewTemplateDialog({ client, locale, onCancel, onCreated }: { client: TemplatesClient; locale: Locale; onCancel: () => void; onCreated: (surveyId: string) => void }) {
  const t = createTranslator(adminMessages, locale);
  const id = useId();
  const [name, setName] = useState("");
  const { fail } = useFailure();
  const [error, setError] = useState<"nameRequired" | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();

    if (name.trim() === "") {
      setError("nameRequired");
      return;
    }

    setBusy(true);
    client.newTemplate(name.trim(), locale).then(
      (made) => onCreated(made.surveyId),
      (caught: unknown) => {
        fail(t("templateNotCreated"), caught);
        setBusy(false);
      },
    );
  };

  return (
    <Dialog title={t("newTemplate")} onClose={onCancel}>
      <form className="admin__form" onSubmit={submit} noValidate>
        <label className="admin__label" htmlFor={`${id}-name`}>
          {t("name")}
        </label>
        <input
          id={`${id}-name`}
          className="admin__input"
          autoFocus
          maxLength={200}
          value={name}
          aria-invalid={error === "nameRequired"}
          aria-describedby={error !== null ? `${id}-error` : undefined}
          onChange={(event) => setName(event.target.value)}
        />
        {error !== null && (
          <span id={`${id}-error`} className="admin__error" role="alert">
            {t(error)}
          </span>
        )}
        <div className="admin__row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="admin__button" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button type="submit" className="admin__button admin__button--primary" disabled={busy}>
            {t("createTemplate")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

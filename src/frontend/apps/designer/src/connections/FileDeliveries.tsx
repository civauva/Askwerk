// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type FileDeliveriesClient, type FileDeliveryItem, type FileDeliveryKind, type FileDeliveryRequest, type FileDeliveryRun, type FileDeliverySchedule, type FileDeliveryStatus, type LinkColumn, type LinksFile, type ParticipantsClient, type PeopleColumn, type SurveysClient } from "@askwerk/app-client";
import { createTranslator, type Locale, type Translate } from "@askwerk/schema";
import { ComboBox, ConfirmDialog, TimeField } from "@askwerk/ui";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { deliveryMessages, type DeliveryMessageKey } from "./deliveryMessages";
import { PeopleColumns } from "./PeopleColumns";
import { LoadFailed, useFailure } from "../shell/failure";

type T = Translate<DeliveryMessageKey>;

type FileDeliveriesTabProps = {
  client: FileDeliveriesClient;
  surveys: Pick<SurveysClient, "list">;
  /** The survey's participants, for the fields a personal-links CSV can show (AWK-111) and a sample list's columns (AWK-127). */
  participants?: Pick<ParticipantsClient, "list"> & Partial<Pick<ParticipantsClient, "table">>;
  locale: Locale;
  /** Opens the documentation page for file deliveries. */
  guideUrl?: string;
  /** How long to wait before reading a test's result again. */
  pollMs?: number;
  /** Copies the API address of a Fetch people delivery (W70). */
  writeClipboard?: (text: string) => Promise<void>;
  /** This Askwerk's address, for the API address of a Fetch people delivery. */
  baseUrl?: string;
};

/** What the right-hand side shows. */
type Side = { kind: "none" } | { kind: "new" } | { kind: "edit"; delivery: FileDeliveryItem } | { kind: "open"; id: string };

const statusKey: Record<FileDeliveryStatus, DeliveryMessageKey> = { ok: "statusOk", nothing: "statusNothing", warning: "statusWarning", failed: "statusFailed" };
const kindKey: Record<FileDeliveryKind, DeliveryMessageKey> = { answers: "kindAnswers", links: "kindLinks", people: "kindPeople" };

/**
 * Connections → File deliveries (W49, AWK-105): Askwerk makes the answers or the personal links as files and puts
 * them on an SFTP server or sends them by email, or fetches lists of people, on a schedule. Mockup:
 * design/AWK-104-bridge/w48b-files.png. A list on the left; the form or one delivery with its activity on the right.
 */
export function FileDeliveriesTab({ client, surveys, participants, locale, guideUrl = guideOf(locale), pollMs = 1500, writeClipboard = (text) => navigator.clipboard.writeText(text), baseUrl = location.origin }: FileDeliveriesTabProps) {
  const t = useMemo(() => createTranslator(deliveryMessages, locale), [locale]);
  const [items, setItems] = useState<FileDeliveryItem[] | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [side, setSide] = useState<Side>({ kind: "none" });
  const [surveyList, setSurveyList] = useState<{ id: string; title: string }[]>([]);

  const reload = useCallback(() => client.list().then((next) => (setItems(next), setFailed(null)), (caught: unknown) => setFailed(caught ?? new Error())), [client]);

  useEffect(() => {
    void reload();
    surveys.list({ limit: 100 }).then((list) => setSurveyList(list.items.map((survey) => ({ id: survey.id, title: survey.title }))), () => undefined);
  }, [reload, surveys]);

  const saved = (delivery: FileDeliveryItem) => {
    void reload();
    setSide({ kind: "open", id: delivery.id });
  };

  return (
    <div className="fd">
      <p className="fd__lead">
        {t("lead")}{" "}
        <a href={guideUrl} target="_blank" rel="noreferrer">
          {t("guide")}
        </a>
      </p>
      {failed !== null && <LoadFailed title={t("notLoaded")} caught={failed} locale={locale} />}
      <div className="fd__split">
        <div className="fd__list">
          <div className="fd__toolbar">
            <button type="button" className="designer-button designer-button--primary" onClick={() => setSide({ kind: "new" })}>
              {t("newDelivery")}
            </button>
          </div>
          {items !== null && items.length === 0 && <p className="connections__empty">{t("empty")}</p>}
          {items !== null && items.length > 0 && (
            <table className="fd__table" aria-label={t("list")}>
              <thead>
                <tr>
                  <th scope="col">{t("colDelivery")}</th>
                  <th scope="col">{t("colWhen")}</th>
                  <th scope="col">{t("colLast")}</th>
                  <th scope="col">
                    <span className="aw-visually-hidden">{t("open")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((delivery) => (
                  <tr key={delivery.id} aria-selected={side.kind === "open" && side.id === delivery.id}>
                    <td>
                      <b>{delivery.name}</b>
                      <small>
                        {t(kindKey[delivery.kind])} · {delivery.surveyTitle} · {delivery.target === "sftp" ? `SFTP ${delivery.sftpHost ?? ""}${delivery.sftpFolder ?? ""}` : delivery.target === "upload" ? t("targetUpload") : delivery.emailTo}
                      </small>
                    </td>
                    <td>{delivery.paused ? t("pausedNote") : delivery.target === "upload" ? t("byUpload") : when(t, delivery.schedule, delivery.dailyAt)}</td>
                    <td>
                      <Status t={t} status={delivery.lastStatus} />
                    </td>
                    <td>
                      <button type="button" className="designer-button" aria-label={`${t("open")}: ${delivery.name}`} onClick={() => setSide({ kind: "open", id: delivery.id })}>
                        {t("open")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="fd__side">
          {side.kind === "new" && <DeliveryForm t={t} client={client} surveys={surveyList} participants={participants} onSaved={saved} onCancel={() => setSide({ kind: "none" })} />}
          {side.kind === "edit" && <DeliveryForm t={t} client={client} surveys={surveyList} participants={participants} delivery={side.delivery} onSaved={saved} onCancel={() => setSide({ kind: "open", id: side.delivery.id })} />}
          {side.kind === "open" && (
            <DeliveryPanel
              key={side.id}
              t={t}
              client={client}
              id={side.id}
              locale={locale}
              pollMs={pollMs}
              writeClipboard={writeClipboard}
              baseUrl={baseUrl}
              onEdit={(delivery) => setSide({ kind: "edit", delivery })}
              onChanged={() => void reload()}
              onClosed={(removed) => {
                setSide({ kind: "none" });
                removed && void reload();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/** The API documentation's page on lists of people, in the reader's language. */
function apiGuideOf(locale: Locale): string {
  return `https://github.com/civauva/Askwerk/blob/main/docs/api/people-lists${locale === "de" ? ".de" : ""}.md`;
}

/** The documentation's Files page, in the reader's language. */
function guideOf(locale: Locale): string {
  return `https://github.com/civauva/Askwerk/blob/main/docs/user/lead-systems/files${locale === "de" ? ".de" : ""}.md`;
}

function when(t: T, schedule: FileDeliverySchedule, dailyAt: string | null): string {
  return schedule === "daily" ? `${t("daily")} ${dailyAt ?? ""}` : schedule === "hourly" ? t("hourly") : t("soon");
}

function Status({ t, status }: { t: T; status: FileDeliveryStatus | null }) {
  return status === null ? <span className="connection-muted">—</span> : <span className={`fd-pill fd-pill--${status}`}>{t(statusKey[status])}</span>;
}

type Draft = {
  name: string;
  kind: FileDeliveryKind;
  surveyId: string | null;
  format: "csv" | "excel";
  layout: "wide" | "long";
  values: "labels" | "codes" | "both";
  sendInvitations: boolean;
  target: "sftp" | "email" | "upload";
  sftpHost: string;
  sftpPort: string;
  sftpUser: string;
  sftpFolder: string;
  secret: string;
  emailTo: string;
  schedule: FileDeliverySchedule;
  dailyAt: string | null;
  linksFile: LinksFile;
  columns: DraftColumn[];
  separator: string;
  headingRow: boolean;
  peopleColumns: PeopleColumn[];
};

/** A column of the personal-links CSV in the form: ticked or not, in the file's order. */
type DraftColumn = { source: string; heading: string; on: boolean };

const baseSources = ["externalId", "firstName", "lastName", "name", "email", "language", "link", "token"] as const;
const sourceKey: Record<(typeof baseSources)[number], DeliveryMessageKey> = {
  externalId: "colExternalId",
  firstName: "colFirstName",
  lastName: "colLastName",
  name: "colName",
  email: "colEmail",
  language: "colLanguage",
  link: "colLink",
  token: "colToken",
};
const defaultHeading: Record<(typeof baseSources)[number], string> = { externalId: "external_id", firstName: "first_name", lastName: "last_name", name: "name", email: "email", language: "language", link: "link", token: "token" };
const zipColumns = ["externalId", "name", "email", "link"];

/** The columns to choose from: the saved ones first, in their order, then the rest, unticked. */
function columnsOf(saved: readonly LinkColumn[], fields: readonly string[]): DraftColumn[] {
  const chosen: DraftColumn[] = saved.length > 0 ? saved.map((column) => ({ ...column, on: true })) : zipColumns.map((source) => ({ source, heading: defaultHeading[source as (typeof baseSources)[number]], on: true }));
  const rest = [...baseSources.map((source) => ({ source, heading: defaultHeading[source] })), ...fields.map((field) => ({ source: `field:${field}`, heading: field }))];

  return [...chosen, ...rest.filter((column) => !chosen.some((each) => each.source === column.source)).map((column) => ({ ...column, on: false }))];
}

/** Adds fields that came later, unticked, keeping the order and choices made. */
function withFields(columns: DraftColumn[], fields: readonly string[]): DraftColumn[] {
  const missing = fields.filter((field) => !columns.some((column) => column.source === `field:${field}`));

  return missing.length === 0 ? columns : [...columns, ...missing.map((field) => ({ source: `field:${field}`, heading: field, on: false }))];
}

const fieldErrors: Record<string, DeliveryMessageKey> = {
  name: "errName",
  surveyId: "errSurvey",
  sftpHost: "errHost",
  sftpUser: "errUser",
  emailTo: "errEmail",
  dailyAt: "errTime",
  sftpFolder: "errFolder",
  linkColumns: "errColumns",
};

/** New or changed: what, which survey, format, where and when (W49 mockup, right-hand side). */
function DeliveryForm({ t, client, surveys, participants, delivery, onSaved, onCancel }: { t: T; client: FileDeliveriesClient; surveys: { id: string; title: string }[]; participants?: Pick<ParticipantsClient, "list"> & Partial<Pick<ParticipantsClient, "table">> | undefined; delivery?: FileDeliveryItem; onSaved: (delivery: FileDeliveryItem) => void; onCancel: () => void }) {
  const id = useId();
  const [draft, setDraft] = useState<Draft>(() => ({
    name: delivery?.name ?? "",
    kind: delivery?.kind ?? "answers",
    surveyId: delivery?.surveyId ?? null,
    format: delivery?.format ?? "excel",
    layout: delivery?.layout ?? "wide",
    values: delivery?.values ?? "labels",
    sendInvitations: delivery?.sendInvitations ?? false,
    target: delivery?.target ?? "sftp",
    sftpHost: delivery?.sftpHost ?? "",
    sftpPort: String(delivery?.sftpPort ?? 22),
    sftpUser: delivery?.sftpUser ?? "",
    sftpFolder: delivery?.sftpFolder ?? "/",
    secret: "",
    emailTo: delivery?.emailTo ?? "",
    schedule: delivery?.schedule ?? "daily",
    dailyAt: delivery?.dailyAt ?? "06:00",
    linksFile: delivery?.linksFile ?? "zip",
    columns: columnsOf(delivery?.linkColumns ?? [], []),
    separator: delivery?.separator ?? ";",
    headingRow: delivery?.headingRow ?? true,
    peopleColumns: [...(delivery?.peopleColumns ?? [])],
  }));
  const [errors, setErrors] = useState<Record<string, DeliveryMessageKey>>({});
  const [busy, setBusy] = useState(false);
  const { fail } = useFailure();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((old) => ({ ...old, [key]: value }));
  const people = draft.kind === "people";
  // Fetch people comes from an SFTP folder or by upload only (W70); the other kinds go to SFTP or email.
  const target = people ? (draft.target === "upload" ? "upload" : "sftp") : draft.target === "upload" ? "sftp" : draft.target;
  const upload = target === "upload";
  const surveyTitle = surveys.find((survey) => survey.id === draft.surveyId)?.title ?? "";
  const suggestedName = `${t(kindKey[draft.kind])}${surveyTitle ? ` · ${surveyTitle}` : ""}`;
  const linksCsv = draft.kind === "links" && draft.linksFile === "csv";

  // The fields the survey's people have, to offer as columns.
  useEffect(() => {
    if (!linksCsv || draft.surveyId === null || participants === undefined) {
      return;
    }

    let current = true;
    participants.list(draft.surveyId, { limit: 1 }).then(
      (list) => current && setDraft((old) => ({ ...old, columns: withFields(old.columns, list.fieldKeys ?? []) })),
      () => undefined,
    );

    return () => {
      current = false;
    };
  }, [linksCsv, draft.surveyId, participants]);

  const save = async () => {
    const name = draft.name.trim() || suggestedName;
    const found: Record<string, DeliveryMessageKey> = {};

    if (draft.surveyId === null) {
      found.surveyId = "errSurvey";
    }

    if (target === "sftp" && draft.sftpHost.trim() === "") {
      found.sftpHost = "errHost";
    }

    if (target === "sftp" && draft.sftpUser.trim() === "") {
      found.sftpUser = "errUser";
    }

    if (target === "email" && !draft.emailTo.includes("@")) {
      found.emailTo = "errEmail";
    }

    if (!upload && draft.schedule === "daily" && draft.dailyAt === null) {
      found.dailyAt = "errTime";
    }

    const chosen = draft.columns.filter((column) => column.on).map((column) => ({ source: column.source, heading: column.heading.trim() }));
    const headings = chosen.map((column) => column.heading.toLowerCase());

    if (linksCsv && (chosen.length === 0 || headings.some((heading, index) => heading === "" || headings.indexOf(heading) !== index))) {
      found.linkColumns = "errColumns";
    }

    setErrors(found);

    if (Object.keys(found).length > 0) {
      return;
    }

    const request: FileDeliveryRequest = {
      name,
      kind: draft.kind,
      surveyId: draft.surveyId!,
      format: draft.kind === "links" ? "csv" : draft.format,
      layout: draft.layout,
      values: draft.values,
      sendInvitations: people && draft.sendInvitations,
      ...(people ? { peopleColumns: draft.peopleColumns } : {}),
      ...(draft.kind === "links" ? { linksFile: draft.linksFile } : {}),
      ...(linksCsv ? { linkColumns: chosen, separator: draft.separator, headingRow: draft.headingRow } : {}),
      target,
      // Upload only never runs on its own; its schedule is kept but unused.
      schedule: upload ? "soon" : draft.schedule,
      ...(!upload && draft.schedule === "daily" && draft.dailyAt !== null ? { dailyAt: draft.dailyAt } : {}),
      ...(target === "sftp"
        ? { sftpHost: draft.sftpHost.trim(), sftpPort: Number(draft.sftpPort) || 22, sftpUser: draft.sftpUser.trim(), sftpFolder: draft.sftpFolder.trim() || "/", ...(draft.secret.trim() === "" ? {} : { secret: draft.secret }) }
        : target === "email"
          ? { emailTo: draft.emailTo.trim() }
          : {}),
    };

    setBusy(true);

    try {
      onSaved(delivery === undefined ? await client.create(request) : await client.change(delivery.id, request));
    } catch (error) {
      // A field the server refuses is said at the field; anything else in a toast (W71).
      const fields = (error instanceof ApiError ? Object.keys(error.problem.errors ?? {}) : []).filter((field) => fieldErrors[field] !== undefined);

      if (fields.length > 0) {
        setErrors(Object.fromEntries(fields.map((field) => [field, fieldErrors[field]!])));
      } else {
        fail(t("notSaved"), error, { reasons: { "deliveries-too-many": t("errTooMany") } });
      }
    } finally {
      setBusy(false);
    }
  };

  const error = (field: string) =>
    errors[field] === undefined ? null : (
      <span className="designer-error" id={`${id}-${field}-error`}>
        {t(errors[field]!)}
      </span>
    );

  return (
    <form
      className="fd-card fd-form"
      aria-label={delivery === undefined ? t("newDelivery").replace(/^\+\s*/, "") : delivery.name}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h2 className="fd-card__title">{delivery === undefined ? t("newDelivery").replace(/^\+\s*/, "") : delivery.name}</h2>

      <fieldset className="fd-form__group">
        <legend className="fd-form__label">{t("what")}</legend>
        <div className="fd-tiles">
          {(["answers", "links", "people"] as const).map((kind) => (
            <label key={kind} className={draft.kind === kind ? "fd-tile fd-tile--on" : "fd-tile"}>
              <input type="radio" name={`${id}-kind`} className="aw-visually-hidden" checked={draft.kind === kind} onChange={() => set("kind", kind)} />
              <b>{t(kindKey[kind])}</b>
              <span>{t(kind === "answers" ? "kindAnswersHint" : kind === "links" ? "kindLinksHint" : "kindPeopleHint")}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="fd-form__group">
        <span className="fd-form__label" id={`${id}-survey`}>
          {t("survey")}
        </span>
        <ComboBox
          labelledBy={`${id}-survey`}
          options={surveys.map((survey) => ({ value: survey.id, label: survey.title }))}
          value={draft.surveyId}
          onChange={(value) => set("surveyId", value)}
          invalid={errors.surveyId !== undefined}
          texts={{ choose: t("chooseSurvey"), search: t("survey"), results: (shown) => String(shown), noResults: "" }}
        />
        {error("surveyId")}
      </div>

      <div className="fd-form__group">
        <span className="fd-form__label" id={`${id}-format`}>
          {t("format")}
        </span>
        {draft.kind === "answers" && (
          <div className="fd-row">
            <Segment label={t("format")} value={draft.format} options={[["excel", t("formatExcel")], ["csv", t("formatCsv")]]} onChange={(value) => set("format", value)} />
            <Segment label={t("format")} value={draft.layout} options={[["wide", t("layoutWide")], ["long", t("layoutLong")]]} onChange={(value) => set("layout", value)} />
            <Segment label={t("format")} value={draft.values} options={[["labels", t("valuesLabels")], ["codes", t("valuesCodes")], ["both", t("valuesBoth")]]} onChange={(value) => set("values", value)} />
          </div>
        )}
        {draft.kind === "links" && (
          <>
            <Segment label={t("linksFile")} value={draft.linksFile} options={[["zip", t("linksZip")], ["csv", t("linksCsv")]]} onChange={(value) => set("linksFile", value)} />
            <p className="fd-form__note">{t(draft.linksFile === "csv" ? "linksCsvHint" : "linksFormat")}</p>
          </>
        )}
        {linksCsv && (
          <>
            <LinkColumns t={t} columns={draft.columns} onChange={(columns) => set("columns", columns)} />
            {error("linkColumns")}
            <details className="fd-more">
              <summary>{t("more")}</summary>
              <div className="fd-row">
                <Segment label={t("separator")} value={draft.separator} options={[[";", t("separatorSemicolon")], [",", ","], ["\t", t("separatorTab")]]} onChange={(value) => set("separator", value)} />
                <label className="fd-check">
                  <input type="checkbox" checked={draft.headingRow} onChange={(event) => set("headingRow", event.target.checked)} /> {t("headingRow")}
                </label>
              </div>
            </details>
          </>
        )}
        {people && (
          <label className="fd-check">
            <input type="checkbox" checked={draft.sendInvitations} onChange={(event) => set("sendInvitations", event.target.checked)} /> {t("sendInvitations")}
          </label>
        )}
      </div>

      {people && (
        <PeopleColumns
          t={t}
          value={draft.peopleColumns}
          onChange={(columns) => set("peopleColumns", columns)}
          readSample={participants?.table === undefined || draft.surveyId === null ? undefined : (file) => participants.table!(draft.surveyId!, file)}
        />
      )}

      <div className="fd-form__group">
        <span className="fd-form__label">{people ? t("whereFetch") : t("where")}</span>
        {people ? (
          <Segment label={t("whereFetch")} value={target as "sftp" | "upload"} options={[["sftp", t("targetFolder")], ["upload", t("targetUpload")]]} onChange={(value) => set("target", value)} />
        ) : (
          <Segment label={t("where")} value={target as "sftp" | "email"} options={[["sftp", t("targetSftp")], ["email", t("targetEmail")]]} onChange={(value) => set("target", value)} />
        )}
        {upload ? (
          <p className="fd-form__note">{t("uploadOnlyHint")}</p>
        ) : target === "sftp" ? (
          <div className="fd-grid">
            <label className="fd-field fd-field--wide">
              {t("host")}
              <input className="designer-input" value={draft.sftpHost} placeholder="sftp.acme.at" aria-invalid={errors.sftpHost !== undefined} onChange={(event) => set("sftpHost", event.target.value)} />
              {error("sftpHost")}
            </label>
            <label className="fd-field">
              {t("port")}
              <input className="designer-input" inputMode="numeric" value={draft.sftpPort} onChange={(event) => set("sftpPort", event.target.value.replace(/\D/g, ""))} />
            </label>
            <label className="fd-field">
              {t("user")}
              <input className="designer-input" value={draft.sftpUser} autoComplete="off" aria-invalid={errors.sftpUser !== undefined} onChange={(event) => set("sftpUser", event.target.value)} />
              {error("sftpUser")}
            </label>
            <label className="fd-field">
              {t("folder")}
              <input className="designer-input" value={draft.sftpFolder} placeholder="/inbox" aria-invalid={errors.sftpFolder !== undefined} onChange={(event) => set("sftpFolder", event.target.value)} />
              {error("sftpFolder")}
            </label>
            <label className="fd-field fd-field--full">
              {t("secret")}
              <textarea className="designer-input fd-secret" rows={2} value={draft.secret} autoComplete="off" spellCheck={false} placeholder={delivery?.hasSecret ? t("secretKept") : ""} onChange={(event) => set("secret", event.target.value)} />
              <small>{t("secretHint")}</small>
            </label>
          </div>
        ) : (
          <label className="fd-field">
            {t("emailTo")}
            <input className="designer-input" type="email" value={draft.emailTo} placeholder="office@acme.at" aria-invalid={errors.emailTo !== undefined} onChange={(event) => set("emailTo", event.target.value)} />
            {error("emailTo")}
          </label>
        )}
      </div>

      {!upload && (
        <div className="fd-form__group">
          <span className="fd-form__label">{t("when")}</span>
          <div className="fd-row">
            <Segment
              label={t("when")}
              value={draft.schedule}
              options={[["daily", t("daily").replace(/ (um|at)$/, "")], ["hourly", t("hourly")], ["soon", t("soon")]]}
              onChange={(value) => set("schedule", value)}
            />
            {draft.schedule === "daily" && (
              <span className="fd-time">
                <label id={`${id}-time`} htmlFor={`${id}-time-field`}>
                  {t("daily")}
                </label>
                <TimeField id={`${id}-time-field`} value={draft.dailyAt} onChange={(value) => set("dailyAt", value)} describedBy={`${id}-time`} texts={{ chooseTime: t("when"), invalid: t("errTime") }} />
              </span>
            )}
          </div>
          {draft.schedule === "soon" && <p className="fd-form__note">{t("soonHint")}</p>}
          {error("dailyAt")}
        </div>
      )}

      <label className="fd-field fd-form__group">
        {t("name")}
        <input className="designer-input" value={draft.name} placeholder={suggestedName} onChange={(event) => set("name", event.target.value)} />
      </label>

      <div className="fd-actions">
        <button type="submit" className="designer-button designer-button--primary" disabled={busy}>
          {busy ? t("saving") : t("save")}
        </button>
        <button type="button" className="designer-button" onClick={onCancel}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}

/** The personal-links CSV's columns (W63): tick, rename and order them. */
function LinkColumns({ t, columns, onChange }: { t: T; columns: DraftColumn[]; onChange: (columns: DraftColumn[]) => void }) {
  const label = (source: string) => (source.startsWith("field:") ? t("colField", { name: source.slice(6) }) : t(sourceKey[source as (typeof baseSources)[number]]));
  const change = (index: number, column: Partial<DraftColumn>) => onChange(columns.map((each, at) => (at === index ? { ...each, ...column } : each)));
  // Ticked columns stay together at the top, in the file's order: a newly ticked one comes last among them.
  const tick = (index: number, on: boolean) => {
    const rest = columns.filter((_, at) => at !== index);
    const place = rest.filter((column) => column.on).length;
    onChange([...rest.slice(0, place), { ...columns[index]!, on }, ...rest.slice(place)]);
  };
  const move = (index: number, by: number) => {
    const next = [...columns];
    const [column] = next.splice(index, 1);
    next.splice(index + by, 0, column!);
    onChange(next);
  };
  const ticked = columns.filter((column) => column.on).length;

  return (
    <table className="fd-columns" aria-label={t("columns")}>
      <thead>
        <tr>
          <th scope="col">
            <span className="aw-visually-hidden">{t("columnUsed")}</span>
          </th>
          <th scope="col">{t("column")}</th>
          <th scope="col">{t("heading")}</th>
          <th scope="col">{t("order")}</th>
        </tr>
      </thead>
      <tbody>
        {columns.map((column, index) => (
          <tr key={column.source} className={column.on ? undefined : "fd-columns__off"}>
            <td>
              <input type="checkbox" aria-label={label(column.source)} checked={column.on} onChange={(event) => tick(index, event.target.checked)} />
            </td>
            <td aria-hidden="true">{label(column.source)}</td>
            <td>{column.on && <input className="designer-input" aria-label={t("headingOf", { name: label(column.source) })} value={column.heading} maxLength={100} onChange={(event) => change(index, { heading: event.target.value })} />}</td>
            <td>
              {column.on && (
                <span className="fd-columns__order">
                  <button type="button" className="designer-button" aria-label={t("moveUp", { name: label(column.source) })} disabled={index === 0} onClick={() => move(index, -1)}>
                    ↑
                  </button>
                  <button type="button" className="designer-button" aria-label={t("moveDown", { name: label(column.source) })} disabled={index >= ticked - 1} onClick={() => move(index, 1)}>
                    ↓
                  </button>
                </span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Segment<V extends string>({ label, value, options, onChange }: { label: string; value: V; options: readonly (readonly [V, string])[]; onChange: (value: V) => void }) {
  return (
    <span className="fd-seg" role="group" aria-label={label}>
      {options.map(([option, text]) => (
        <button key={option} type="button" aria-pressed={value === option} onClick={() => onChange(option)}>
          {text}
        </button>
      ))}
    </span>
  );
}

/** One delivery: where it goes, the next run, the actions, and the last runs. */
function DeliveryPanel({ t, client, id, locale, pollMs, writeClipboard, baseUrl, onEdit, onChanged, onClosed }: { t: T; client: FileDeliveriesClient; id: string; locale: Locale; pollMs: number; writeClipboard: (text: string) => Promise<void>; baseUrl: string; onEdit: (delivery: FileDeliveryItem) => void; onChanged: () => void; onClosed: (removed: boolean) => void }) {
  const [detail, setDetail] = useState<{ delivery: FileDeliveryItem; runs: FileDeliveryRun[] } | null>(null);
  const [busy, setBusy] = useState<"test" | "run" | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const { fail } = useFailure();
  const [removing, setRemoving] = useState(false);
  const dates = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }), [locale]);

  const load = useCallback(() => client.get(id).then(setDetail, (caught: unknown) => setFailed(caught ?? new Error())), [client, id]);

  useEffect(() => {
    void load();
  }, [load]);

  // A test or a run happens in the background; its result is the newest run.
  const start = async (what: "test" | "run") => {
    const before = detail?.runs.length ?? 0;
    setBusy(what);

    try {
      await (what === "test" ? client.test(id) : client.run(id));

      for (let attempt = 0; attempt < 20; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, pollMs));
        const next = await client.get(id);
        setDetail(next);

        if (next.runs.length !== before || (next.runs[0] !== undefined && next.runs[0].at !== detail?.runs[0]?.at)) {
          break;
        }
      }

      onChanged();
    } catch (caught) {
      fail(what === "test" ? t("testNotStarted") : t("runNotStarted"), caught);
    } finally {
      setBusy(null);
    }
  };

  // What failed is the toast's title (W71).
  const act = async (title: string, action: () => Promise<FileDeliveryItem>) => {
    try {
      const delivery = await action();
      setDetail((old) => (old === null ? old : { ...old, delivery }));
      onChanged();
    } catch (caught) {
      fail(title, caught);
    }
  };

  if (detail === null) {
    return failed !== null ? (
      <LoadFailed title={t("deliveryNotLoaded")} caught={failed} locale={locale} />
    ) : (
      <p role="status" aria-busy="true" className="connection-muted">
        …
      </p>
    );
  }

  const { delivery, runs } = detail;
  const keyChanged = delivery.lastStatus === "failed" && (delivery.lastMessage ?? "").includes("key changed");
  const upload = delivery.target === "upload";

  return (
    <section className="fd-card" aria-label={delivery.name}>
      <div className="fd-card__head">
        <h2 className="fd-card__title">{delivery.name}</h2>
        <button type="button" className="designer-button" onClick={() => onClosed(false)}>
          {t("close")}
        </button>
      </div>
      <p className="fd-card__meta">
        {t(kindKey[delivery.kind])} · {delivery.surveyTitle} · {delivery.target === "sftp" ? `SFTP ${delivery.sftpUser ?? ""}@${delivery.sftpHost ?? ""}:${delivery.sftpPort}${delivery.sftpFolder ?? ""}` : upload ? t("targetUpload") : delivery.emailTo}
        <br />
        {delivery.paused
          ? t("pausedNote")
          : upload
            ? delivery.lastRunAt === null
              ? t("byUpload")
              : (
                <>
                  {t("last", { date: dates.format(new Date(delivery.lastRunAt)) })} <Status t={t} status={delivery.lastStatus} /> {delivery.lastMessage ?? ""}
                </>
              )
            : `${when(t, delivery.schedule, delivery.dailyAt)}${delivery.nextRunAt === null ? "" : ` · ${t("next", { date: dates.format(new Date(delivery.nextRunAt)) })}`}`}
        {delivery.hostKey !== null && (
          <>
            <br />
            {t("hostKey")}: <code>{delivery.hostKey}</code> ({t("hostKeyFirst")})
          </>
        )}
      </p>
      {delivery.kind === "people" && <UploadList t={t} client={client} delivery={delivery} onDone={() => void load().then(onChanged)} />}
      <div className="fd-actions">
        {!upload && (
          <>
            <button type="button" className="designer-button designer-button--primary" disabled={busy !== null} onClick={() => void start("test")}>
              {busy === "test" ? t("testing") : delivery.kind === "people" ? t("testPeople") : t("test")}
            </button>
            <button type="button" className="designer-button" disabled={busy !== null} onClick={() => void start("run")}>
              {t("run")}
            </button>
          </>
        )}
        <button type="button" className="designer-button" onClick={() => void act(delivery.paused ? t("notResumed") : t("notPaused"), () => client.pause(delivery.id, !delivery.paused))}>
          {delivery.paused ? t("resume") : t("pause")}
        </button>
        <button type="button" className="designer-button" onClick={() => onEdit(delivery)}>
          {t("edit")}
        </button>
        <button type="button" className="designer-button" onClick={() => setRemoving(true)}>
          {t("remove")}
        </button>
        {keyChanged && (
          <button type="button" className="designer-button" onClick={() => void act(t("keyNotTrusted"), () => client.trustNewKey(delivery.id))}>
            {t("trustKey")}
          </button>
        )}
      </div>
      {delivery.kind === "people" && <ByApi t={t} id={delivery.id} locale={locale} baseUrl={baseUrl} writeClipboard={writeClipboard} />}
      <h3 className="fd-card__sub">{t("activity")}</h3>
      {runs.length === 0 ? (
        <p className="connection-muted">{t("noRuns")}</p>
      ) : (
        <ul className="fd-runs" aria-label={t("activity")}>
          {runs.map((run) => (
            <li key={run.at + run.message}>
              <span className="fd-runs__when">{dates.format(new Date(run.at))}</span>
              <Status t={t} status={run.status} />
              {run.test && <span className="fd-pill fd-pill--test">{t("testRun")}</span>}
              <span className="fd-runs__what">{run.message}</span>
            </li>
          ))}
        </ul>
      )}
      {removing && (
        <ConfirmDialog
          title={t("removeTitle", { name: delivery.name })}
          text={t("removeText")}
          confirm={t("remove")}
          cancel={t("cancel")}
          onCancel={() => setRemoving(false)}
          onConfirm={() =>
            void client.remove(delivery.id).then(
              () => onClosed(true),
              (caught: unknown) => {
                setRemoving(false);
                fail(t("notRemoved"), caught);
              },
            )
          }
        />
      )}
    </section>
  );
}

const uploadProblems: Record<string, DeliveryMessageKey> = {
  "not-a-list": "uploadNotAList",
  "file-type": "uploadFileType",
  "file-too-large": "uploadTooLarge",
  paused: "uploadPaused",
  "not-published": "uploadNotPublished",
};

/** Upload a list… (W70): a list read with the delivery's columns and invited, like one fetched from its folder. */
function UploadList({ t, client, delivery, onDone }: { t: T; client: FileDeliveriesClient; delivery: FileDeliveryItem; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  // A list taken in with warnings says so here, like a run; taken in well or refused is a toast (W71).
  const [warning, setWarning] = useState<string | null>(null);
  const { fail, done } = useFailure();

  const send = async (file: File) => {
    setBusy(true);
    setWarning(null);

    try {
      const taken = await client.uploadList(delivery.id, file);
      const text = `${file.name}: ${taken.message}`;
      taken.status === "ok" ? done(text) : setWarning(text);
      onDone();
    } catch (error) {
      fail(t("listNotUploaded"), error, { reasons: Object.fromEntries(Object.entries(uploadProblems).map(([code, key]) => [code, t(key)])) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fd-upload">
      <label className="designer-button designer-button--primary fd-upload__button" aria-disabled={busy || delivery.paused}>
        {busy ? t("uploading") : t("uploadList")}
        <input
          type="file"
          className="aw-visually-hidden"
          accept=".csv,.txt,.xlsx"
          disabled={busy || delivery.paused}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            file !== undefined && void send(file);
          }}
        />
      </label>
      <span className="fd-upload__hint">{delivery.paused ? t("uploadPaused") : t("uploadHint")}</span>
      {warning !== null && (
        <p role="alert" className="designer-error">
          {warning}
        </p>
      )}
    </div>
  );
}

/** By API (W70): where the lead system sends its lists. */
function ByApi({ t, id, locale, baseUrl, writeClipboard }: { t: T; id: string; locale: Locale; baseUrl: string; writeClipboard: (text: string) => Promise<void> }) {
  const [copied, setCopied] = useState(false);
  const address = `${baseUrl.replace(/\/$/, "")}/api/v1/file-deliveries/${id}/lists`;

  return (
    <div className="fd-api">
      <h3 className="fd-card__sub">{t("byApi")}</h3>
      <p className="fd-form__note">
        {t("byApiHint")}{" "}
        <a href={apiGuideOf(locale)} target="_blank" rel="noreferrer">
          {t("byApiHow")}
        </a>
      </p>
      <code className="fd-api__address">POST {address}</code>
      <button type="button" className="designer-button" onClick={() => void writeClipboard(address).then(() => setCopied(true), () => undefined)}>
        {copied ? t("copied") : t("copyAddress")}
      </button>
    </div>
  );
}

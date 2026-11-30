// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type FileDeliveriesClient, type FileDeliveryItem, type FileDeliveryKind, type FileDeliveryRequest, type FileDeliveryRun, type FileDeliverySchedule, type FileDeliveryStatus, type SurveysClient } from "@askwerk/app-client";
import { createTranslator, type Locale, type Translate } from "@askwerk/schema";
import { ComboBox, ConfirmDialog, TimeField } from "@askwerk/ui";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { deliveryMessages, type DeliveryMessageKey } from "./deliveryMessages";

type T = Translate<DeliveryMessageKey>;

type FileDeliveriesTabProps = {
  client: FileDeliveriesClient;
  surveys: Pick<SurveysClient, "list">;
  locale: Locale;
  /** Opens the documentation page for file deliveries. */
  guideUrl?: string;
  /** How long to wait before reading a test's result again. */
  pollMs?: number;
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
export function FileDeliveriesTab({ client, surveys, locale, guideUrl = guideOf(locale), pollMs = 1500 }: FileDeliveriesTabProps) {
  const t = useMemo(() => createTranslator(deliveryMessages, locale), [locale]);
  const [items, setItems] = useState<FileDeliveryItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [side, setSide] = useState<Side>({ kind: "none" });
  const [surveyList, setSurveyList] = useState<{ id: string; title: string }[]>([]);

  const reload = useCallback(() => client.list().then(setItems, () => setFailed(true)), [client]);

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
      {failed && (
        <p role="alert" className="designer-error">
          {t("failed")}
        </p>
      )}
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
                        {t(kindKey[delivery.kind])} · {delivery.surveyTitle} · {delivery.target === "sftp" ? `SFTP ${delivery.sftpHost ?? ""}${delivery.sftpFolder ?? ""}` : delivery.emailTo}
                      </small>
                    </td>
                    <td>{delivery.paused ? t("pausedNote") : when(t, delivery.schedule, delivery.dailyAt)}</td>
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
          {side.kind === "new" && <DeliveryForm t={t} client={client} surveys={surveyList} onSaved={saved} onCancel={() => setSide({ kind: "none" })} />}
          {side.kind === "edit" && <DeliveryForm t={t} client={client} surveys={surveyList} delivery={side.delivery} onSaved={saved} onCancel={() => setSide({ kind: "open", id: side.delivery.id })} />}
          {side.kind === "open" && (
            <DeliveryPanel
              key={side.id}
              t={t}
              client={client}
              id={side.id}
              locale={locale}
              pollMs={pollMs}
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
  target: "sftp" | "email";
  sftpHost: string;
  sftpPort: string;
  sftpUser: string;
  sftpFolder: string;
  secret: string;
  emailTo: string;
  schedule: FileDeliverySchedule;
  dailyAt: string | null;
};

const fieldErrors: Record<string, DeliveryMessageKey> = {
  name: "errName",
  surveyId: "errSurvey",
  sftpHost: "errHost",
  sftpUser: "errUser",
  emailTo: "errEmail",
  dailyAt: "errTime",
  sftpFolder: "errFolder",
};

/** New or changed: what, which survey, format, where and when (W49 mockup, right-hand side). */
function DeliveryForm({ t, client, surveys, delivery, onSaved, onCancel }: { t: T; client: FileDeliveriesClient; surveys: { id: string; title: string }[]; delivery?: FileDeliveryItem; onSaved: (delivery: FileDeliveryItem) => void; onCancel: () => void }) {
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
  }));
  const [errors, setErrors] = useState<Record<string, DeliveryMessageKey>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<DeliveryMessageKey | null>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((old) => ({ ...old, [key]: value }));
  const people = draft.kind === "people";
  const target = people ? "sftp" : draft.target;
  const surveyTitle = surveys.find((survey) => survey.id === draft.surveyId)?.title ?? "";
  const suggestedName = `${t(kindKey[draft.kind])}${surveyTitle ? ` · ${surveyTitle}` : ""}`;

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

    if (draft.schedule === "daily" && draft.dailyAt === null) {
      found.dailyAt = "errTime";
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
      target,
      schedule: draft.schedule,
      ...(draft.schedule === "daily" && draft.dailyAt !== null ? { dailyAt: draft.dailyAt } : {}),
      ...(target === "sftp"
        ? { sftpHost: draft.sftpHost.trim(), sftpPort: Number(draft.sftpPort) || 22, sftpUser: draft.sftpUser.trim(), sftpFolder: draft.sftpFolder.trim() || "/", ...(draft.secret.trim() === "" ? {} : { secret: draft.secret }) }
        : { emailTo: draft.emailTo.trim() }),
    };

    setBusy(true);
    setFailed(null);

    try {
      onSaved(delivery === undefined ? await client.create(request) : await client.change(delivery.id, request));
    } catch (error) {
      const fields = error instanceof ApiError ? Object.keys(error.problem.errors ?? {}) : [];

      if (fields.length > 0) {
        setErrors(Object.fromEntries(fields.map((field) => [field, fieldErrors[field] ?? "failed"])));
      } else {
        setFailed(error instanceof ApiError && error.status === 409 ? "errTooMany" : "failed");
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
        {draft.kind === "links" && <p className="fd-form__note">{t("linksFormat")}</p>}
        {people && (
          <label className="fd-check">
            <input type="checkbox" checked={draft.sendInvitations} onChange={(event) => set("sendInvitations", event.target.checked)} /> {t("sendInvitations")}
          </label>
        )}
      </div>

      <div className="fd-form__group">
        <span className="fd-form__label">{people ? t("whereFetch") : t("where")}</span>
        {!people && <Segment label={t("where")} value={target} options={[["sftp", t("targetSftp")], ["email", t("targetEmail")]]} onChange={(value) => set("target", value)} />}
        {target === "sftp" ? (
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
              <span id={`${id}-time`}>{t("daily")}</span>
              <TimeField id={`${id}-time-field`} value={draft.dailyAt} onChange={(value) => set("dailyAt", value)} describedBy={`${id}-time`} texts={{ chooseTime: t("when"), invalid: t("errTime") }} />
            </span>
          )}
        </div>
        {draft.schedule === "soon" && <p className="fd-form__note">{t("soonHint")}</p>}
        {error("dailyAt")}
      </div>

      <label className="fd-field fd-form__group">
        {t("name")}
        <input className="designer-input" value={draft.name} placeholder={suggestedName} onChange={(event) => set("name", event.target.value)} />
      </label>

      {failed !== null && (
        <p role="alert" className="designer-error">
          {t(failed)}
        </p>
      )}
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
function DeliveryPanel({ t, client, id, locale, pollMs, onEdit, onChanged, onClosed }: { t: T; client: FileDeliveriesClient; id: string; locale: Locale; pollMs: number; onEdit: (delivery: FileDeliveryItem) => void; onChanged: () => void; onClosed: (removed: boolean) => void }) {
  const [detail, setDetail] = useState<{ delivery: FileDeliveryItem; runs: FileDeliveryRun[] } | null>(null);
  const [busy, setBusy] = useState<"test" | "run" | null>(null);
  const [failed, setFailed] = useState(false);
  const [removing, setRemoving] = useState(false);
  const dates = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }), [locale]);

  const load = useCallback(() => client.get(id).then(setDetail, () => setFailed(true)), [client, id]);

  useEffect(() => {
    void load();
  }, [load]);

  // A test or a run happens in the background; its result is the newest run.
  const start = async (what: "test" | "run") => {
    const before = detail?.runs.length ?? 0;
    setBusy(what);
    setFailed(false);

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
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  const act = async (action: () => Promise<FileDeliveryItem>) => {
    try {
      const delivery = await action();
      setDetail((old) => (old === null ? old : { ...old, delivery }));
      onChanged();
    } catch {
      setFailed(true);
    }
  };

  if (detail === null) {
    return failed ? (
      <p role="alert" className="designer-error">
        {t("failed")}
      </p>
    ) : (
      <p role="status" aria-busy="true" className="connection-muted">
        …
      </p>
    );
  }

  const { delivery, runs } = detail;
  const keyChanged = delivery.lastStatus === "failed" && (delivery.lastMessage ?? "").includes("key changed");

  return (
    <section className="fd-card" aria-label={delivery.name}>
      <div className="fd-card__head">
        <h2 className="fd-card__title">{delivery.name}</h2>
        <button type="button" className="designer-button" onClick={() => onClosed(false)}>
          {t("close")}
        </button>
      </div>
      <p className="fd-card__meta">
        {t(kindKey[delivery.kind])} · {delivery.surveyTitle} · {delivery.target === "sftp" ? `SFTP ${delivery.sftpUser ?? ""}@${delivery.sftpHost ?? ""}:${delivery.sftpPort}${delivery.sftpFolder ?? ""}` : delivery.emailTo}
        <br />
        {delivery.paused ? t("pausedNote") : `${when(t, delivery.schedule, delivery.dailyAt)}${delivery.nextRunAt === null ? "" : ` · ${t("next", { date: dates.format(new Date(delivery.nextRunAt)) })}`}`}
        {delivery.hostKey !== null && (
          <>
            <br />
            {t("hostKey")}: <code>{delivery.hostKey}</code> ({t("hostKeyFirst")})
          </>
        )}
      </p>
      <div className="fd-actions">
        <button type="button" className="designer-button designer-button--primary" disabled={busy !== null} onClick={() => void start("test")}>
          {busy === "test" ? t("testing") : delivery.kind === "people" ? t("testPeople") : t("test")}
        </button>
        <button type="button" className="designer-button" disabled={busy !== null} onClick={() => void start("run")}>
          {t("run")}
        </button>
        <button type="button" className="designer-button" onClick={() => void act(() => client.pause(delivery.id, !delivery.paused))}>
          {delivery.paused ? t("resume") : t("pause")}
        </button>
        <button type="button" className="designer-button" onClick={() => onEdit(delivery)}>
          {t("edit")}
        </button>
        <button type="button" className="designer-button" onClick={() => setRemoving(true)}>
          {t("remove")}
        </button>
        {keyChanged && (
          <button type="button" className="designer-button" onClick={() => void act(() => client.trustNewKey(delivery.id))}>
            {t("trustKey")}
          </button>
        )}
      </div>
      {failed && (
        <p role="alert" className="designer-error">
          {t("failed")}
        </p>
      )}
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
              () => {
                setRemoving(false);
                setFailed(true);
              },
            )
          }
        />
      )}
    </section>
  );
}

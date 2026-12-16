// SPDX-License-Identifier: AGPL-3.0-only
import { copyText } from "@askwerk/ui";
import "./admin.css";
import "./diagnostics.css";
import { ApiError, type Diagnostics, type DiagnosticsClient, type PartState, type RequestError } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { LoadFailed, reasonOf, referenceOf } from "../shell/failure";
import { PageBar } from "../shell/PageBar";
import { diagnosticsMessages, type DiagnosticsMessageKey } from "./diagnosticsMessages";

type T = (key: DiagnosticsMessageKey, values?: Record<string, string | number>) => string;

/** How often the page reads again. */
export const refreshEvery = 30_000;

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** A span of time as people say it: 3 days 4 h, 2 h 5 min, 40 s. */
export function span(t: T, seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const days = Math.floor(whole / 86_400);
  const hours = Math.floor((whole % 86_400) / 3600);
  const minutes = Math.floor((whole % 3600) / 60);

  if (days > 0) {
    return days === 1 ? t("oneDay", { hours }) : t("days", { days, hours });
  }

  if (hours > 0) {
    return t("hours", { hours, minutes });
  }

  return minutes > 0 ? t("minutes", { minutes }) : t("seconds", { seconds: whole });
}

/** Free space in GB, or MB below one GB. */
function size(bytes: number): string {
  return bytes >= 1024 ** 3 ? `${Math.round(bytes / 1024 ** 3)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
}

/** Twelve small bars for the last hour; steps with errors are red. */
function Spark({ values, hot = false }: { values: readonly number[]; hot?: boolean }) {
  const top = Math.max(1, ...values);

  return (
    <span className="diag__spark" aria-hidden="true">
      {values.map((value, index) => (
        <span key={index} className={hot && value > 0 ? "diag__bar diag__bar--hot" : "diag__bar"} style={{ height: `${Math.max(2, Math.round((value / top) * 22))}px` }} />
      ))}
    </span>
  );
}

function Part({ state, name, children }: { state: PartState; name: string; children: ReactNode }) {
  return (
    <li className={`diag__part diag__part--${state}`}>
      <b>
        <i aria-hidden="true" />
        {name}
      </b>
      <span>{children}</span>
    </li>
  );
}

function Tile({ name, value, note, bad = false, spark }: { name: string; value: string; note: string; bad?: boolean; spark: ReactNode }) {
  return (
    <li className="diag__tile">
      <small>{name}</small>
      <b>{value}</b>
      <em className={bad ? "diag__bad" : undefined}>{note}</em>
      {spark}
    </li>
  );
}

/**
 * This Askwerk → Diagnostics (W66, AWK-119): a first look for whoever runs Askwerk, without a monitoring system. The
 * parts, the last hour, background work and recent errors of this instance since it started; read again every 30
 * seconds. Installation administrators only.
 */
export function DiagnosticsPage({ client, locale, copy = copyText }: { client: DiagnosticsClient; locale: Locale; copy?: (text: string) => Promise<void> }) {
  const t: T = useMemo(() => createTranslator(diagnosticsMessages, locale), [locale]);
  const id = useId();
  const [data, setData] = useState<Diagnostics | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const number = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const clock = useMemo(() => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }), [locale]);

  const load = useCallback(() => {
    client.get().then(
      (loaded) => (setData(loaded), setFailed(null)),
      (caught: unknown) => setFailed(caught ?? new Error()),
    );
  }, [client]);

  useEffect(() => {
    load();
    const timer = setInterval(load, refreshEvery);

    return () => clearInterval(timer);
  }, [load]);

  if (data === null) {
    return (
      <main className="admin" aria-busy={failed === null}>
        {failed !== null && <LoadFailed title={t("notLoaded")} caught={failed} locale={locale} />}
      </main>
    );
  }

  const now = new Date(data.now).getTime();
  const { parts, lastHour: hour } = data;
  const requests = sum(hour.requests);
  const errors = sum(hour.serverErrors);
  const lockouts = sum(hour.lockouts);
  const browserErrors = sum(hour.designerErrors) + sum(hour.runnerErrors);
  const share = requests === 0 ? 0 : Math.round((errors / requests) * 1000) / 10;

  return (
    <main className="admin diag" lang={locale}>
      <PageBar
        path={[{ place: "thisAskwerk" }]}
        title={t("diagnostics")}
        actions={
          <>
            <span className="diag__updated">{t("updated", { time: clock.format(new Date(data.now)) })}</span>
            <button type="button" className="admin__button" onClick={load} data-help="diagnostics-refresh">
              {t("refresh")}
            </button>
          </>
        }
      />
      {failed !== null && <LoadFailed title={t("notLoaded")} caught={failed} locale={locale} />}

      <div className="diag__head" data-help="diagnostics-state">
        <p className={data.issues === 0 ? "diag__state" : "diag__state diag__state--warn"} role="status">
          <i aria-hidden="true" />
          {data.issues === 0 ? t("allWorking") : data.issues === 1 ? t("issuesOne") : t("issues", { count: data.issues })}
        </p>
        <span className="diag__meta">{t("meta", { version: data.version.split("+")[0] ?? data.version, uptime: span(t, (now - new Date(data.startedAt).getTime()) / 1000) })}</span>
      </div>

      <section className="diag__card" aria-labelledby={`${id}-parts`} data-help="diagnostics-parts">
        <h2 id={`${id}-parts`}>{t("parts")}</h2>
        <ul className="diag__parts">
          <Part state={parts.database.state} name={t("database")}>
            {parts.database.state === "ok" ? t("databaseOk", { ms: parts.database.milliseconds }) : t("databaseNotReady")}
          </Part>
          <Part state={parts.jobs.state} name={t("jobs")}>
            {parts.jobs.lastRound === null ? t("jobsNever") : t("jobsLast", { ago: span(t, (now - new Date(parts.jobs.lastRound).getTime()) / 1000) })}
          </Part>
          <Part state={parts.email.state} name={t("email")}>
            {!parts.email.configured ? t("emailOff") : parts.email.failed > 0 ? t("emailFailed", { failed: parts.email.failed, total: parts.email.total }) : t("emailSent", { total: parts.email.total })}
          </Part>
          <Part state={parts.storage.state} name={t("storage")}>
            {parts.storage.freeBytes === null ? t("storageUnknown") : t("storageFree", { size: size(parts.storage.freeBytes) })}
          </Part>
          <Part state={parts.monitoring.state} name={t("monitoring")}>
            {parts.monitoring.endpoint === null ? t("monitoringOff") : t("monitoringOn", { endpoint: parts.monitoring.endpoint })}
          </Part>
        </ul>
      </section>

      <section className="diag__card" aria-labelledby={`${id}-hour`} data-help="diagnostics-hour">
        <h2 id={`${id}-hour`}>{t("lastHour")}</h2>
        <p className="diag__note">{t("lastHourNote", { minutes: hour.stepMinutes })}</p>
        <ul className="diag__tiles">
          <Tile name={t("requests")} value={number.format(requests)} note={hour.medianMs === null ? t("noRequests") : t("requestTimes", { median: hour.medianMs, slowest: hour.slowestMs ?? hour.medianMs })} spark={<Spark values={hour.requests} />} />
          <Tile name={t("serverErrors")} value={number.format(errors)} note={t("ofRequests", { share: number.format(share) })} bad={errors > 0} spark={<Spark values={hour.serverErrors} hot />} />
          <Tile name={t("responses")} value={number.format(sum(hour.responsesStarted))} note={t("responsesNote", { finished: number.format(sum(hour.responsesFinished)) })} spark={<Spark values={hour.responsesStarted} />} />
          <Tile name={t("signIns")} value={number.format(sum(hour.signInFailures))} note={lockouts === 1 ? t("lockedOne") : t("locked", { count: lockouts })} spark={<Spark values={hour.signInFailures} />} />
          <Tile name={t("browsers")} value={number.format(browserErrors)} note={t("browsersNote", { designer: sum(hour.designerErrors), runner: sum(hour.runnerErrors) })} spark={<Spark values={hour.designerErrors.map((value, index) => value + (hour.runnerErrors[index] ?? 0))} />} />
        </ul>
      </section>

      <section className="diag__card" aria-labelledby={`${id}-work`} data-help="diagnostics-work">
        <h2 id={`${id}-work`}>{t("work")}</h2>
        <p className="diag__note">{t("workNote")}</p>
        <table className="diag__table" aria-labelledby={`${id}-work`}>
          <thead>
            <tr>
              <th scope="col">{t("kind")}</th>
              <th scope="col" className="diag__n">{t("waiting")}</th>
              <th scope="col" className="diag__n">{t("oldest")}</th>
              <th scope="col" className="diag__n">{t("done")}</th>
              <th scope="col" className="diag__n">{t("failedCount")}</th>
              <th scope="col">{t("lastFailure")}</th>
            </tr>
          </thead>
          <tbody>
            {data.work.map((row) => (
              <tr key={row.key}>
                <th scope="row">{t(`work.${row.key}`)}</th>
                <td className="diag__n">{row.waiting === null ? "–" : number.format(row.waiting)}</td>
                <td className="diag__n">{row.oldestSeconds === null ? "–" : span(t, row.oldestSeconds)}</td>
                <td className="diag__n">{number.format(row.done)}</td>
                <td className={row.failed > 0 ? "diag__n diag__bad" : "diag__n"}>{number.format(row.failed)}</td>
                <td>{row.lastFailureAt === null ? "–" : `${clock.format(new Date(row.lastFailureAt)).slice(0, 5)} · ${row.lastFailure ?? ""}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <RecentErrors client={client} locale={locale} t={t} copy={copy} reload={data.now} />

      <section className="diag__card" aria-labelledby={`${id}-errors`} data-help="diagnostics-errors">
        <h2 id={`${id}-errors`}>{t("errors")}</h2>
        <p className="diag__note">{t("errorsNote")}</p>
        {data.errors.length === 0 ? (
          <p>{t("noErrors")}</p>
        ) : (
          <table className="diag__table" aria-labelledby={`${id}-errors`}>
            <thead>
              <tr>
                <th scope="col">{t("when")}</th>
                <th scope="col">{t("where")}</th>
                <th scope="col">{t("what")}</th>
                <th scope="col">{t("reference")}</th>
              </tr>
            </thead>
            <tbody>
              {data.errors.map((error, index) => (
                <tr key={`${error.at}-${index}`}>
                  <td className="diag__nowrap">{clock.format(new Date(error.at))}</td>
                  <td className="diag__where">{error.where}</td>
                  <td>
                    {error.what}
                    {error.detail !== null && <small className="diag__detail">{error.detail}</small>}
                  </td>
                  <td className="diag__nowrap">
                    {error.traceId === null ? (
                      "–"
                    ) : (
                      <>
                        <span className="admin__mono">{error.traceId.slice(0, 8)}…</span>{" "}
                        <button type="button" className="diag__copy" aria-label={t("copyReference", { reference: error.traceId })} onClick={() => void copy(error.traceId!).then(() => setCopied(error.traceId))}>
                          {copied === error.traceId ? t("copied") : t("copy")}
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}

// "Participants.Invite" as people read it: Participants · Invite.
function actionText(action: string, method: string, route: string): string {
  if (action === "") {
    return `${method} /${route}`;
  }

  const words = (part: string) => part.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^(.)(.*)$/, (_, first: string, rest: string) => first + rest.toLowerCase());

  return action.split(".").map(words).join(" · ");
}

/**
 * Recent errors (W71, AWK-129): everything Askwerk refused or failed in the last 30 days, found by the reference
 * people see in an error toast, a person, a key, an organisation or what was done.
 */
function RecentErrors({ client, locale, t, copy, reload }: { client: DiagnosticsClient; locale: Locale; t: T; copy: (text: string) => Promise<void>; reload: string }) {
  const id = useId();
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<readonly RequestError[] | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const when = useMemo(() => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }), [locale]);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      () =>
        client.errors(search).then(
          (found) => current && (setItems(found.items), setFailed(null)),
          (caught: unknown) => current && setFailed(caught ?? new Error()),
        ),
      search === "" ? 0 : 300,
    );

    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [client, search, reload]);

  const who = (item: RequestError) =>
    item.actorKind === "anonymous"
      ? t("anonymous")
      : item.actorKind === "api-key"
        ? t("apiKey", { name: item.actor ?? t("removed") })
        : item.actorKind === "oauth-client"
          ? t("oauthClient", { name: item.actor ?? t("removed") })
          : (item.actor ?? t("removed"));

  return (
    <section className="diag__card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t("requestErrors")}</h2>
      <p className="diag__note">{t("requestErrorsNote")}</p>
      <p className="diag__search">
        <input type="search" aria-label={t("search")} className="admin__input" placeholder={t("searchHint")} value={search} onChange={(event) => setSearch(event.target.value)} />
      </p>
      {failed !== null && <LoadFailed title={t("errorsNotLoaded")} caught={failed} locale={locale} />}
      {items !== null && items.length === 0 && <p>{search.trim() === "" ? t("noRequestErrors") : t("noMatch", { search: search.trim() })}</p>}
      {items !== null && items.length > 0 && (
        <table className="diag__table" aria-labelledby={`${id}-title`}>
          <thead>
            <tr>
              <th scope="col">{t("when")}</th>
              <th scope="col">{t("who")}</th>
              <th scope="col">{t("what")}</th>
              <th scope="col">{t("why")}</th>
              <th scope="col">{t("reference")}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const reference = referenceOf(item.traceId) ?? item.traceId;
              const why = item.status >= 500 ? t("serverError") : `${reasonOf(new ApiError(item.status, item.traceId, "", item.code === null ? {} : { code: item.code }), locale).text}${item.code === null ? "" : ` (${item.code})`}`;

              return (
                <tr key={`${item.traceId}-${item.at}`}>
                  <td className="diag__nowrap">{when.format(new Date(item.at))}</td>
                  <td>
                    <span className="diag__nowrap">{who(item)}</span>
                    {item.organisation !== null && <small className="diag__detail">{item.organisation}</small>}
                  </td>
                  <td>
                    {actionText(item.action, item.method, item.route)}
                    {item.subject !== null && ` · ${item.subject}`}
                  </td>
                  <td>
                    {why}
                    {item.detail !== null && <small className="diag__detail">{item.detail}</small>}
                  </td>
                  <td className="diag__nowrap">
                    <span className="admin__mono">{reference}</span>{" "}
                    <button type="button" className="diag__copy" aria-label={t("copyReference", { reference })} onClick={() => void copy(reference).then(() => setCopied(reference))}>
                      {copied === reference ? t("copied") : t("copy")}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

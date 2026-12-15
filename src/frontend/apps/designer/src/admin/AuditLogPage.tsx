// SPDX-License-Identifier: AGPL-3.0-only
import "./admin.css";
import "./audit.css";
import type { AuditCheck, AuditClient, AuditFilter, AuditItem, AuditKind, AuditPage } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { ComboBox, DataGrid, dataGridTexts, Menu, MenuLink, type DataGridColumn } from "@askwerk/ui";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { PageBar } from "../shell/PageBar";
import { useFailure } from "../shell/failure";
import { ListFailed } from "./AdminPages";
import { auditMessages, type AuditMessageKey } from "./auditMessages";

type T = (key: AuditMessageKey, values?: Record<string, string | number>) => string;

type Period = "7" | "30" | "90" | "all";

const kinds: readonly AuditKind[] = ["people", "surveys", "results", "settings", "integrations"];

type AuditLogPageProps = {
  client: AuditClient;
  locale: Locale;
  /** The organisation's log (Administration) or the installation's (This Askwerk). */
  scope: "organisation" | "installation";
  /** Opens a page of the app, e.g. a survey from its entry. */
  onNavigate?: (path: string) => void;
  /** For tests: now. */
  now?: () => Date;
};

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** One stored detail, in words: a change from → to, or a value. */
export type Detail = { readonly label: string; readonly from?: string; readonly to?: string; readonly value?: string };

const plain = (value: unknown): string => (value === null || value === undefined ? "—" : typeof value === "string" ? value : typeof value === "boolean" || typeof value === "number" ? String(value) : JSON.stringify(value));

const pair = (value: unknown): { from: unknown; to: unknown } | null => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;

  return "from" in record && "to" in record ? { from: record.from, to: record.to } : "before" in record && "after" in record ? { from: record.before, to: record.after } : null;
};

/** "closesAt" → "Closes at"; "smtp_host" → "Smtp host". */
const words = (key: string) => {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase();

  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

/** What an entry's stored JSON says: "role: editor → admin", or each field and its value. */
export function details(diff: string | null, change: string): Detail[] {
  if (diff === null) {
    return [];
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(diff);
  } catch {
    return [{ label: change, value: diff }];
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return [{ label: change, value: plain(parsed) }];
  }

  const whole = pair(parsed);
  const record = parsed as Record<string, unknown>;
  const rest = Object.entries(record).filter(([key]) => whole === null || !["from", "to", "before", "after"].includes(key));
  const rows: Detail[] = whole === null ? [] : [{ label: change, from: plain(whole.from), to: plain(whole.to) }];

  for (const [key, value] of rest) {
    const inner = pair(value);
    rows.push(inner === null ? { label: words(key), value: plain(value) } : { label: words(key), from: plain(inner.from), to: plain(inner.to) });
  }

  return rows;
}

/**
 * Administration → Audit log and This Askwerk → Audit log (W64, AWK-112): who did what and when, newest first;
 * filters, an entry opened beside the list with what changed, export as CSV or JSON, and the integrity check.
 */
export function AuditLogPage({ client, locale, scope, onNavigate, now = () => new Date() }: AuditLogPageProps) {
  const t: T = useMemo(() => createTranslator(auditMessages, locale), [locale]);
  const id = useId();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [actor, setActor] = useState("");
  const [kind, setKind] = useState<AuditKind | "">("");
  const [period, setPeriod] = useState<Period>("30");
  const [page, setPage] = useState<AuditPage | null>(null);
  const [rows, setRows] = useState<readonly AuditItem[] | null>(null);
  const { fail } = useFailure();
  const [failed, setFailed] = useState<{ caught: unknown } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [open, setOpen] = useState<AuditItem | null>(null);
  const [check, setCheck] = useState<AuditCheck | null>(null);
  const [verifying, setVerifying] = useState(false);
  const language = locale === "de" ? "de" : "en";
  const latest = useRef(0);

  const formats = useMemo(() => {
    const tag = locale === "de" ? "de" : "en-GB";
    const time = new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit" });
    const day = new Intl.DateTimeFormat(tag, { day: "numeric", month: "short" });
    const full = new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

    return {
      /** "today 14:32", "yesterday 17:48", "8 Dec 15:41". */
      short: (at: string) => {
        const date = new Date(at);
        const days = Math.round((startOfDay(date) - startOfDay(now())) / 86_400_000);

        return days === 0 ? t("today", { time: time.format(date) }) : days === -1 ? t("yesterday", { time: time.format(date) }) : `${day.format(date)} ${time.format(date)}`;
      },
      full: (at: string) => full.format(new Date(at)),
      count: (count: number) => new Intl.NumberFormat(tag).format(count),
    };
    // now is a test seam; it does not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale, t]);

  // Typing searches after a short pause, not on every key.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);

    return () => clearTimeout(timer);
  }, [search]);

  const filter: AuditFilter = useMemo(() => {
    const from = period === "all" ? undefined : new Date(now().getTime() - Number(period) * 86_400_000).toISOString();

    return { ...(query !== "" && { q: query }), ...(actor !== "" && { actor }), ...(kind !== "" && { kind }), ...(from !== undefined && { from }) };
    // now is a test seam; it does not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, actor, kind, period]);

  const load = useCallback(() => {
    const call = ++latest.current;
    setFailed(null);
    setRows(null);
    client.page(filter, language).then(
      (result) => {
        if (call === latest.current) {
          setPage(result);
          setRows(result.items);
          setCheck(result.check);
        }
      },
      (caught: unknown) => call === latest.current && setFailed({ caught }),
    );
  }, [client, filter, language]);

  useEffect(load, [load]);

  const more = () => {
    if (page?.next === null || page === null) {
      return;
    }

    const call = latest.current;
    setLoadingMore(true);
    client.page(filter, language, page.next).then(
      (result) => {
        if (call === latest.current) {
          setPage(result);
          setRows((before) => [...(before ?? []), ...result.items]);
        }

        setLoadingMore(false);
      },
      (caught: unknown) => {
        setLoadingMore(false);
        fail(t("moreNotLoaded"), caught);
      },
    );
  };

  const verify = () => {
    setVerifying(true);
    client.verify().then(
      (result) => {
        setCheck(result);
        setVerifying(false);

        // A break found now is recorded in the log itself: show it.
        if (!result.intact) {
          load();
        }
      },
      (caught: unknown) => {
        setVerifying(false);
        fail(t("verifyFailed"), caught);
      },
    );
  };

  const who = (row: AuditItem) => {
    const tag = row.actorKind === "job" ? t("job") : row.actorKind === "apiKey" ? t("apiKey") : row.actorKind === "oauthClient" ? t("oauthClient") : null;
    const name = row.actorKind === "job" || row.actorKind === "system" ? t("askwerk") : (row.actorName ?? t("someoneDeleted"));

    return (
      <span className="audit__who">
        {name}
        {tag !== null && <span className="audit__tag">{tag}</span>}
      </span>
    );
  };

  const brokenAt = check?.intact === false ? check.brokenAt : null;
  const what = (row: AuditItem) => (
    <>
      {row.what}
      {brokenAt !== null && row.sequence === brokenAt && <span className="audit__changed">{t("changedAfterwards")}</span>}
    </>
  );

  const compact = open !== null;
  const columns: DataGridColumn<AuditItem>[] = [
    { key: "when", header: t("when"), cell: (row) => <span className="audit__mono">{formats.short(row.occurredAt)}</span> },
    { key: "who", header: t("who"), cell: who },
    compact
      ? {
          key: "what",
          header: t("what"),
          phone: "title",
          cell: (row) => (
            <span className="audit__what">
              {what(row)}
              {row.item !== null && <small>{row.item}</small>}
            </span>
          ),
        }
      : { key: "what", header: t("what"), phone: "title", cell: what },
    ...(compact ? [] : [{ key: "item", header: t("item"), cell: (row: AuditItem) => row.item ?? "" } satisfies DataGridColumn<AuditItem>]),
  ];

  const periodWords = period === "7" ? t("entriesInLast7") : period === "30" ? t("entriesInLast30") : t("entriesInLast90");
  const total = page?.total ?? 0;
  const totalText = period === "all" ? (total === 1 ? t("oneEntry") : t("entriesAll", { count: formats.count(total) })) : t("entriesIn", { count: formats.count(total), period: periodWords });

  const status = (
    <span className="audit__check" role="status" data-help="audit-check">
      {check === null ? (
        <span className="audit__muted">{t("notChecked")}</span>
      ) : (
        <>
          <span className={check.intact ? "audit__state audit__state--ok" : "audit__state audit__state--bad"}>{check.intact ? t("intact") : t("broken")}</span>
          <span className="audit__muted">· {t("checkedAt", { when: formats.short(check.checkedAt) })}</span>
        </>
      )}
    </span>
  );

  const actions = (
    <>
      {status}
      <button type="button" className="admin__button" disabled={verifying} onClick={verify} data-help="audit-verify">
        {verifying ? t("verifying") : t("verifyNow")}
      </button>
      <Menu
        label={t("export")}
        className="audit__export"
        trigger={(props) => (
          <button type="button" className="admin__button" data-help="audit-export" {...props}>
            {t("export")} ▾
          </button>
        )}
      >
        <MenuLink href={client.exportUrl("csv", filter, language)}>
          <span className="audit__option">
            {t("csv")}
            <small>{t("csvHint", { count: formats.count(total) })}</small>
          </span>
        </MenuLink>
        <MenuLink href={client.exportUrl("json", filter, language)}>
          <span className="audit__option">
            {t("json")}
            <small>{t("jsonHint")}</small>
          </span>
        </MenuLink>
      </Menu>
    </>
  );

  const bar =
    scope === "organisation" ? (
      <PageBar path={[{ place: "administration" }]} title={t("auditLog")} actions={actions} />
    ) : (
      <PageBar path={[{ place: "administration" }, { place: "thisAskwerk" }]} title={t("auditLog")} actions={actions} />
    );

  const actorOptions = [{ value: "", label: t("anyone") }, ...(page?.actors ?? []).map((option) => ({ value: option.key, label: option.kind === "job" || option.kind === "system" ? `${t("askwerk")} · ${option.name ?? ""}` : (option.name ?? t("someoneDeleted")) }))];

  return (
    <main className={compact ? "admin admin--wide audit audit--split" : "admin admin--wide audit"} lang={locale}>
      {bar}
      <div className="audit__body">
        <div className="audit__list" data-help="audit-list">
          <p className="audit__intro">{scope === "organisation" ? t("introOrganisation") : t("introInstallation")}</p>
          {brokenAt !== null && (
            <div className="audit__banner" role="alert">
              <strong>{t("brokenTitle", { n: brokenAt })}</strong>
              <span>{t("brokenText", { n: brokenAt })}</span>
            </div>
          )}
          <div className="audit__filters" data-help="audit-filters">
            <input
              type="search"
              className="admin__input audit__search"
              data-help="audit-search"
              aria-label={t("search")}
              placeholder={scope === "organisation" ? t("searchPlaceholder") : t("searchPlaceholderInstallation")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <span className="audit__filter">
              <span className="audit__label" id={`${id}-who`}>
                {t("who")}
              </span>
              <ComboBox labelledBy={`${id}-who`} options={actorOptions} value={actor} onChange={(value) => setActor(value)} texts={{ choose: t("who") }} />
            </span>
            <span className="audit__filter">
              <span className="audit__label" id={`${id}-kind`}>
                {t("kind")}
              </span>
              <ComboBox labelledBy={`${id}-kind`} options={[{ value: "", label: t("everything") }, ...kinds.map((value) => ({ value, label: t(`kind.${value}`) }))]} value={kind} onChange={(value) => setKind(value as AuditKind | "")} texts={{ choose: t("kind") }} />
            </span>
            <span className="audit__filter">
              <span className="audit__label" id={`${id}-period`}>
                {t("period")}
              </span>
              <ComboBox
                labelledBy={`${id}-period`}
                options={[
                  { value: "7", label: t("last7") },
                  { value: "30", label: t("last30") },
                  { value: "90", label: t("last90") },
                  { value: "all", label: t("allTime") },
                ]}
                value={period}
                onChange={(value) => setPeriod(value as Period)}
                texts={{ choose: t("period") }}
              />
            </span>
          </div>
          {failed !== null && rows === null ? (
            <ListFailed title={t("loadFailed")} caught={failed.caught} locale={locale} onRetry={load} />
          ) : (
          <DataGrid
            label={t("auditLog")}
            columns={columns}
            rows={rows}
            rowKey={(row) => String(row.sequence)}
            onOpen={(row) => setOpen(row)}
            active={open === null ? null : String(open.sequence)}
            empty={<p className="audit__empty">{t("empty")}</p>}
            texts={dataGridTexts(locale === "de" ? "de" : "en")}
          />
          )}
          {rows !== null && rows.length > 0 && (
            <div className="audit__more">
              <span>{totalText}</span>
              {page?.next !== null && (
                <button type="button" className="admin__button admin__button--small" disabled={loadingMore} onClick={more}>
                  {t("showMore")}
                </button>
              )}
            </div>
          )}
        </div>
        {open !== null && <Entry item={open} t={t} formats={formats} scope={scope} who={who} onClose={() => setOpen(null)} {...(onNavigate !== undefined && { onNavigate })} />}
      </div>
    </main>
  );
}

type EntryProps = {
  item: AuditItem;
  t: T;
  formats: { full: (at: string) => string };
  scope: "organisation" | "installation";
  who: (row: AuditItem) => ReactNode;
  onClose: () => void;
  onNavigate?: (path: string) => void;
};

/** One entry beside the list (W64 B): when, who, the item, and what changed. */
function Entry({ item, t, formats, scope, who, onClose, onNavigate }: EntryProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const rows = details(item.diff, t("whatChanged"));
  const changes = rows.some((row) => row.from !== undefined);

  useEffect(() => heading.current?.focus(), [item.sequence]);

  return (
    <aside className="audit__entry" aria-label={item.what}>
      <div className="audit__entry-head">
        <h2 tabIndex={-1} ref={heading}>
          {item.what}
        </h2>
        <button type="button" className="audit__close" onClick={onClose}>
          {t("close")}
        </button>
      </div>
      {item.item !== null && (
        <p className="audit__sub">
          {item.item}
          {item.entityType === "Survey" && onNavigate !== undefined && (
            <>
              {" · "}
              <a
                href={`/surveys/${encodeURIComponent(item.entityId)}`}
                onClick={(event) => {
                  event.preventDefault();
                  onNavigate(`/surveys/${encodeURIComponent(item.entityId)}`);
                }}
              >
                {t("openSurvey")}
              </a>
            </>
          )}
        </p>
      )}
      <dl className="audit__facts">
        <dt>{t("whenLong")}</dt>
        <dd>{formats.full(item.occurredAt)}</dd>
        <dt>{t("whoLong")}</dt>
        <dd>
          {who(item)}
          {item.actorEmail !== null && <span className="audit__muted"> · {item.actorEmail}</span>}
        </dd>
      </dl>
      {rows.length > 0 && (
        <>
          <h3 className="audit__kicker">{changes ? t("whatChanged") : t("details")}</h3>
          <div className="audit__diff">
            {rows.map((row, index) => (
              <div key={`${row.label}-${index}`}>
                <b>{row.label}</b>
                {row.from !== undefined ? (
                  <span>
                    <del>{row.from}</del> → <ins>{row.to}</ins>
                  </span>
                ) : (
                  <span>{row.value === "true" ? t("yes") : row.value === "false" ? t("no") : row.value}</span>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      <p className="audit__note">{scope === "organisation" ? t("entryNumber", { n: item.sequence }) : t("entryNumberInstallation", { n: item.sequence })}</p>
      {item.traceId !== null && <p className="audit__trace">{t("trace", { id: item.traceId })}</p>}
    </aside>
  );
}

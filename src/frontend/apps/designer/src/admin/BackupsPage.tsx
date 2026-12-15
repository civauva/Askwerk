// SPDX-License-Identifier: AGPL-3.0-only
import "./admin.css";
import "./backups.css";
import { ApiError, type BackupFrequency, type BackupItem, type BackupsClient, type BackupsPage as BackupsData, type BackupTarget } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { ComboBox, ConfirmDialog, DataGrid, dataGridTexts, TimeField, type DataGridColumn } from "@askwerk/ui";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { PageBar } from "../shell/PageBar";
import { backupsMessages, type BackupsMessageKey } from "./backupsMessages";

type T = (key: BackupsMessageKey, values?: Record<string, string | number>) => string;

type Form = {
  frequency: BackupFrequency;
  at: string;
  weekday: number;
  keep: string;
  target: BackupTarget;
  sftpHost: string;
  sftpPort: string;
  sftpUser: string;
  sftpFolder: string;
  /** null: keep the stored secret. */
  sftpSecret: string | null;
  /** null: keep the stored password; "" with removePassword: remove it. */
  password: string | null;
  removePassword: boolean;
};

type Errors = Partial<Record<"keep" | "at" | "sftpHost" | "sftpPort" | "sftpUser" | "sftpSecret" | "password" | "form", string>>;

const formOf = (data: BackupsData): Form => ({
  frequency: data.schedule.frequency,
  at: data.schedule.at,
  weekday: data.schedule.weekday,
  keep: String(data.schedule.keep),
  target: data.schedule.target,
  sftpHost: data.schedule.sftpHost ?? "",
  sftpPort: String(data.schedule.sftpPort),
  sftpUser: data.schedule.sftpUser ?? "",
  sftpFolder: data.schedule.sftpFolder ?? "",
  sftpSecret: data.schedule.hasSftpSecret ? null : "",
  password: data.schedule.hasPassword ? null : "",
  removePassword: false,
});

const fieldCode = (error: unknown, field: string) => (error instanceof ApiError ? error.problem.errors?.[field]?.[0] : undefined);

/** 412 MB; small backups in KB. */
export function formatSize(bytes: number | null): string {
  if (bytes === null) {
    return "—";
  }

  return bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** How many days lie between today and the given moment, in this browser's time zone: -1 yesterday, 0 today, 1 tomorrow. */
const daysFromToday = (at: Date, now: Date) => Math.round((startOfDay(at) - startOfDay(now)) / 86_400_000);

function useFormats(locale: Locale, t: T) {
  return useMemo(() => {
    const tag = locale === "de" ? "de" : "en-GB";
    const time = new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit" });
    const day = new Intl.DateTimeFormat(tag, { day: "numeric", month: "short" });

    return {
      /** The list: "Today, 03:00", "Yesterday, 16:42", "2 Dec, 03:00". */
      made: (at: string, now = new Date()) => {
        const date = new Date(at);
        const days = daysFromToday(date, now);

        return days === 0 ? t("today", { time: time.format(date) }) : days === -1 ? t("yesterday", { time: time.format(date) }) : `${day.format(date)}, ${time.format(date)}`;
      },
      /** In a sentence: "today at 03:00", "tomorrow at 03:00", "on 2 Dec at 03:00". */
      when: (at: string, now = new Date()) => {
        const date = new Date(at);
        const days = daysFromToday(date, now);
        const values = { time: time.format(date), day: day.format(date) };

        return days === 0 ? t("todayAt", values) : days === -1 ? t("yesterdayAt", values) : days === 1 ? t("tomorrowAt", values) : t("dayAt", values);
      },
    };
  }, [locale, t]);
}

/** The weekdays from Monday, in the page's language. */
function weekdays(locale: Locale): { value: string; label: string }[] {
  const format = new Intl.DateTimeFormat(locale === "de" ? "de" : "en-GB", { weekday: "long" });

  // 5 January 2026 is a Monday.
  return [1, 2, 3, 4, 5, 6, 0].map((weekday) => ({ value: String(weekday), label: format.format(new Date(2026, 0, 4 + (weekday === 0 ? 7 : weekday))) }));
}

/**
 * Administration → This Askwerk → Backups (W61, AWK-108): back up now, a schedule, where backups go (this server or
 * SFTP), an optional but recommended password, and every backup with download and delete. Installation administrators
 * only.
 */
export function BackupsPage({ client, locale }: { client: BackupsClient; locale: Locale }) {
  const t: T = useMemo(() => createTranslator(backupsMessages, locale), [locale]);
  const formats = useFormats(locale, t);
  const id = useId();
  const [data, setData] = useState<BackupsData | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [failed, setFailed] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [saved, setSaved] = useState<"saved" | "passwordRemoved" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [test, setTest] = useState<{ ok: true } | { ok: false; code: string } | null>(null);
  const [deleting, setDeleting] = useState<BackupItem | null>(null);
  const days = useMemo(() => weekdays(locale), [locale]);

  const load = useCallback(
    (resetForm: boolean) =>
      client.get().then(
        (loaded) => {
          setData(loaded);
          setFailed(false);

          if (resetForm) {
            setForm(formOf(loaded));
          }
        },
        () => setFailed(true),
      ),
    [client],
  );

  useEffect(() => void load(true), [load]);

  const running = data?.items.some((item) => item.status === "running") === true;

  // While a backup is being made, the list follows it.
  useEffect(() => {
    if (!running) {
      return undefined;
    }

    const timer = setInterval(() => void load(false), 2000);

    return () => clearInterval(timer);
  }, [running, load]);

  const backUpNow = () => {
    setProblem(null);
    client.now().then(
      () => load(false),
      (error: unknown) => setProblem(error instanceof ApiError && error.status === 409 ? t("alreadyRunning") : t("startFailed")),
    );
  };

  const bar = (
    <PageBar
      path={[{ place: "thisAskwerk" }]}
      title={t("backups")}
      actions={
        <button type="button" className="admin__button admin__button--primary" disabled={running} onClick={backUpNow}>
          {t("backUpNow")}
        </button>
      }
    />
  );

  if (data === null || form === null) {
    return (
      <main className="admin backups" lang={locale} aria-busy={!failed}>
        {bar}
        {failed && <p role="alert">{t("failed")}</p>}
      </main>
    );
  }

  const set = <K extends keyof Form>(key: K, value: Form[K]) => (setForm({ ...form, [key]: value }), setSaved(null), setTest(null));
  const sftp = form.target === "sftp";
  const port = Number.parseInt(form.sftpPort, 10);
  const sftpDetails = { sftpHost: form.sftpHost.trim(), sftpPort: Number.isNaN(port) ? 22 : port, sftpUser: form.sftpUser.trim(), sftpFolder: form.sftpFolder.trim() || "/", sftpSecret: form.sftpSecret === "" ? null : form.sftpSecret };

  const save = () => {
    setSaved(null);
    setErrors({});
    const keep = Number.parseInt(form.keep, 10);
    const password = form.removePassword ? "" : form.password === "" ? null : form.password;

    client
      .saveSchedule({ frequency: form.frequency, at: form.at, weekday: form.weekday, keep: Number.isNaN(keep) ? 0 : keep, target: form.target, ...sftpDetails, password })
      .then(
        () => (setSaved(form.removePassword ? "passwordRemoved" : "saved"), load(true)),
        (error: unknown) => {
          const found: Errors = {
            ...(fieldCode(error, "keep") !== undefined && { keep: t("keepInvalid") }),
            ...(fieldCode(error, "at") !== undefined && { at: t("timeInvalid") }),
            ...(fieldCode(error, "sftpHost") !== undefined && { sftpHost: t("hostRequired") }),
            ...(fieldCode(error, "sftpPort") !== undefined && { sftpPort: t("portInvalid") }),
            ...(fieldCode(error, "sftpUser") !== undefined && { sftpUser: t("userRequired") }),
            ...(fieldCode(error, "sftpSecret") !== undefined && { sftpSecret: t("secretRequired") }),
            ...(fieldCode(error, "password") !== undefined && { password: t("passwordTooShort") }),
          };
          setErrors(Object.keys(found).length > 0 ? found : { form: t("saveFailed") });
        },
      );
  };

  const reason = (code: string | null) => t(`error.${code ?? "failed"}` as BackupsMessageKey);
  const last = data.items.find((item) => item.status === "done");
  const latest = data.items[0];
  const keep = data.schedule.keep;

  const columns: DataGridColumn<BackupItem>[] = [
    { key: "made", header: t("made"), phone: "title", cell: (row) => formats.made(row.createdAt) },
    { key: "size", header: t("size"), cell: (row) => <span className="backups__mono">{formatSize(row.size)}</span> },
    { key: "where", header: t("whereColumn"), cell: (row) => (row.target === "sftp" ? t("sftp") : t("serverColumn")) },
    { key: "by", header: t("by"), cell: (row) => (row.by === "schedule" ? t("bySchedule") : (row.byName ?? "—")) },
    {
      key: "result",
      header: t("result"),
      cell: (row) =>
        row.status === "done" ? (
          <span className="backups__status backups__status--done">{t("done")}</span>
        ) : row.status === "running" ? (
          <span className="backups__status backups__status--running">{t("runningStatus")}</span>
        ) : (
          <span className="backups__failed">
            <span className="backups__status backups__status--failed">{t("failedStatus")}</span>
            <small>
              {reason(row.error)} {t("adminsEmailed")}
            </small>
          </span>
        ),
    },
    {
      key: "actions",
      header: t("actions"),
      hideHeader: true,
      align: "end",
      cell: (row) =>
        row.status === "done" ? (
          <span className="backups__tools">
            <a className="admin__button" href={client.downloadUrl(row.id)} download={row.fileName}>
              {t("download")}
            </a>
            <button type="button" className="backups__link" onClick={() => setDeleting(row)}>
              {t("delete")}
            </button>
          </span>
        ) : row.status === "failed" ? (
          <button type="button" className="admin__button" disabled={running} onClick={backUpNow}>
            {t("tryAgain")}
          </button>
        ) : null,
    },
  ];

  return (
    <main className="admin admin--wide backups" lang={locale}>
      {bar}
      {problem !== null && (
        <p className="admin__problem" role="alert">
          {problem}
        </p>
      )}

      <section className="backups__summary" aria-live="polite">
        <span className={`backups__dot backups__dot--${last === undefined || latest?.status === "failed" ? "warn" : "ok"}`} aria-hidden="true" />
        <div>
          <b>
            {last === undefined
              ? t("noBackupYet")
              : t("lastBackup", { when: formats.when(last.createdAt), size: formatSize(last.size), where: last.target === "sftp" ? t("onSftp", { host: data.schedule.sftpHost ?? "" }) : t("onServer") })}
          </b>
          <p>{last === undefined ? t("noBackupYetText") : data.next !== null ? t("nextAndKeep", { when: formats.when(data.next), keep }) : t("noNextAndKeep", { keep })}</p>
        </div>
      </section>

      <h2 className="backups__kicker" id={`${id}-schedule`}>
        {t("schedule")}
      </h2>
      <section className="backups__card" aria-labelledby={`${id}-schedule`}>
        <div className="backups__when">
          <span className="backups__seg" role="group" aria-label={t("schedule")}>
            {(["off", "daily", "weekly"] as const).map((frequency) => (
              <button key={frequency} type="button" aria-pressed={form.frequency === frequency} onClick={() => set("frequency", frequency)}>
                {t(frequency)}
              </button>
            ))}
          </span>
          {form.frequency === "weekly" && (
            <span className="backups__inline">
              <span id={`${id}-weekday`}>{t("on")}</span>
              <span className="backups__weekday">
                <ComboBox labelledBy={`${id}-weekday`} options={days} value={String(form.weekday)} onChange={(value) => set("weekday", Number(value))} texts={{ choose: t("on") }} />
              </span>
            </span>
          )}
          {form.frequency !== "off" && (
            <>
              <span className="backups__inline">
                <label id={`${id}-at`} htmlFor={`${id}-at-field`}>
                  {t("at")}
                </label>
                <TimeField id={`${id}-at-field`} value={form.at} onChange={(value) => set("at", value ?? "")} describedBy={`${id}-at`} texts={{ chooseTime: t("at"), invalid: t("timeInvalid") }} />
              </span>
              <label className="backups__inline">
                {t("keepTheLast")}
                <input className="admin__input backups__keep" inputMode="numeric" value={form.keep} aria-invalid={errors.keep !== undefined} onChange={(event) => set("keep", event.target.value.replace(/\D/g, ""))} />
                {t("backupsUnit")}
              </label>
            </>
          )}
        </div>
        {(errors.keep ?? errors.at) !== undefined && (
          <p className="admin__problem" role="alert">
            {errors.keep ?? errors.at}
          </p>
        )}

        <div className={sftp ? "backups__grid" : "backups__half"}>
          <div className="backups__field">
            <span className="backups__label" id={`${id}-where`}>
              {t("where")}
            </span>
            <ComboBox labelledBy={`${id}-where`} options={[{ value: "server", label: t("thisServer") }, { value: "sftp", label: t("sftpServer") }]} value={form.target} onChange={(value) => set("target", value as BackupTarget)} texts={{ choose: t("where") }} />
          </div>
          {sftp && (
            <>
              <label className="backups__field">
                <span className="backups__label">{t("user")}</span>
                <input className="admin__input" autoComplete="off" value={form.sftpUser} aria-invalid={errors.sftpUser !== undefined} onChange={(event) => set("sftpUser", event.target.value)} />
                {errors.sftpUser !== undefined && <small className="admin__problem">{errors.sftpUser}</small>}
              </label>
              <div className="backups__server">
                <label className="backups__field">
                  <span className="backups__label">{t("server")}</span>
                  <input className="admin__input" placeholder="backup.example.org" value={form.sftpHost} aria-invalid={errors.sftpHost !== undefined} onChange={(event) => set("sftpHost", event.target.value)} />
                </label>
                <label className="backups__field backups__port">
                  <span className="backups__label">{t("port")}</span>
                  <input className="admin__input" inputMode="numeric" value={form.sftpPort} aria-invalid={errors.sftpPort !== undefined} onChange={(event) => set("sftpPort", event.target.value.replace(/\D/g, ""))} />
                </label>
                {(errors.sftpHost ?? errors.sftpPort) !== undefined && <small className="admin__problem backups__wide">{errors.sftpHost ?? errors.sftpPort}</small>}
              </div>
              <div className="backups__field">
                <span className="backups__label" id={`${id}-secret`}>
                  {t("secret")}
                </span>
                {form.sftpSecret === null ? (
                  <span className="backups__kept">
                    <span aria-labelledby={`${id}-secret`}>••••••••</span>
                    <button type="button" className="backups__link" onClick={() => set("sftpSecret", "")}>
                      {t("replace")}
                    </button>
                  </span>
                ) : (
                  <textarea className="admin__input backups__secret" rows={1} aria-labelledby={`${id}-secret`} autoComplete="off" spellCheck={false} value={form.sftpSecret} aria-invalid={errors.sftpSecret !== undefined} onChange={(event) => set("sftpSecret", event.target.value)} />
                )}
                {errors.sftpSecret !== undefined && <small className="admin__problem">{errors.sftpSecret}</small>}
              </div>
              <label className="backups__field">
                <span className="backups__label">{t("folder")}</span>
                <input className="admin__input" placeholder="/" value={form.sftpFolder} onChange={(event) => set("sftpFolder", event.target.value)} />
              </label>
              <div className="backups__test">
                <button
                  type="button"
                  className="admin__button"
                  disabled={sftpDetails.sftpHost === "" || sftpDetails.sftpUser === ""}
                  onClick={() => {
                    setTest(null);
                    client.testSftp(sftpDetails).then(
                      () => setTest({ ok: true }),
                      (error: unknown) => setTest({ ok: false, code: error instanceof ApiError && typeof error.problem.code === "string" ? error.problem.code : "failed" }),
                    );
                  }}
                >
                  {t("testConnection")}
                </button>
                {test?.ok === true && (
                  <span className="admin__ok" role="status">
                    ✓ {t("connected")}
                  </span>
                )}
                {test?.ok === false && (
                  <span className="admin__problem" role="alert">
                    {reason(test.code)}
                  </span>
                )}
              </div>
            </>
          )}
        </div>
        {!sftp && <p className="backups__warn">{t("serverWarning")}</p>}

        <div className="backups__half backups__field">
          <span className="backups__label" id={`${id}-password`}>
            {t("password")} {!data.schedule.hasPassword && <span className="backups__muted">{t("recommended")}</span>}
          </span>
          {form.password === null ? (
            <span className="backups__kept">
              <span aria-labelledby={`${id}-password`}>••••••••••••••</span>
              <button type="button" className="backups__link" onClick={() => set("password", "")}>
                {t("change")}
              </button>
            </span>
          ) : (
            <input className="admin__input" type="password" autoComplete="new-password" aria-labelledby={`${id}-password`} value={form.password} disabled={form.removePassword} aria-invalid={errors.password !== undefined} onChange={(event) => set("password", event.target.value)} />
          )}
          {errors.password !== undefined && <small className="admin__problem">{errors.password}</small>}
        </div>
        {data.schedule.hasPassword && form.password !== null && (
          <label className="admin__checkbox backups__remove">
            <input type="checkbox" checked={form.removePassword} onChange={(event) => set("removePassword", event.target.checked)} />
            <span>{t("removePassword")}</span>
          </label>
        )}
        <p className={data.schedule.hasPassword || (form.password ?? "") !== "" ? "backups__note" : "backups__warn"}>{data.schedule.hasPassword || (form.password ?? "") !== "" ? t("passwordText") : t("noPasswordText")}</p>

        <div className="admin__row">
          {errors.form !== undefined && (
            <span className="admin__problem" role="alert">
              {errors.form}
            </span>
          )}
          <span className="admin__grow" />
          {saved !== null && <span role="status">{saved === "passwordRemoved" ? t("passwordRemoved") : t("saved")}</span>}
          <button type="button" className="admin__button admin__button--primary" onClick={save}>
            {t("save")}
          </button>
        </div>
      </section>

      <h2 className="backups__kicker" id={`${id}-list`}>
        {t("list")}
      </h2>
      <DataGrid label={t("list")} columns={columns} rows={data.items} rowKey={(row) => row.id} empty={null} error={failed} onRetry={() => void load(false)} texts={dataGridTexts(locale === "de" ? "de" : "en")} />
      <p className="backups__note">{t("auditNote")}</p>

      {deleting !== null && (
        <ConfirmDialog
          title={t("deleteAsk")}
          text={t("deleteText", { when: formats.made(deleting.createdAt), where: deleting.target === "sftp" ? t("deleteSftp") : t("deleteHere") })}
          confirm={t("delete")}
          cancel={t("cancel")}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            const row = deleting;
            setDeleting(null);
            setProblem(null);
            client.remove(row.id).then(() => load(false), () => setProblem(t("deleteFailed")));
          }}
        />
      )}
    </main>
  );
}

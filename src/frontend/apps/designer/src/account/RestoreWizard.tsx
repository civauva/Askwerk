// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type RestoreClient, type RestoreFacts, type RestoreProgress } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { LanguageMenu } from "@askwerk/ui";
import { useEffect, useId, useRef, useState } from "react";
import { Logo } from "../designer/Logo";
import { accountMessages, type AccountMessageKey } from "./messages";

type RestoreWizardProps = {
  client: RestoreClient;
  locale: Locale;
  /** Back to the first screen: new or restore. */
  onBack: () => void;
  /** Askwerk is back on the restored data: on to signing in. */
  onSignIn: () => void;
  onLocaleChange?: (locale: Locale) => void;
};

type Problem = { code: string; version?: string; thisVersion?: string };

type Phase = "backup" | "restoring" | "back";

const megabytes = (bytes: number) => (bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

const problemOf = (error: unknown): Problem => {
  const problem = error instanceof ApiError ? (error.problem as Record<string, unknown>) : {};

  return {
    code: typeof problem.code === "string" ? problem.code : "failed",
    ...(typeof problem.version === "string" && { version: problem.version }),
    ...(typeof problem.thisVersion === "string" && { thisVersion: problem.thisVersion }),
  };
};

const problemText: Record<string, AccountMessageKey> = {
  "password-required": "restorePasswordRequired",
  "password-wrong": "restorePasswordWrong",
  "not-a-backup": "restoreDamaged",
  damaged: "restoreDamaged",
  "data-key-differs": "restoreDataKey",
  upload: "restoreUploadFailed",
};

/**
 * Restore a backup in the setup wizard (W61 C, D; AWK-108): choose the file, give its password, see what is in it,
 * restore, wait for the restart, sign in. Askwerk checks the whole file before anything is replaced.
 */
export function RestoreWizard({ client, locale, onBack, onSignIn, onLocaleChange }: RestoreWizardProps) {
  const t = createTranslator(accountMessages, locale);
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>("backup");
  const [file, setFile] = useState<{ name: string; size: number; token: string | null } | null>(null);
  const [password, setPassword] = useState("");
  const [facts, setFacts] = useState<RestoreFacts | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<RestoreProgress | null>(null);
  const tag = locale === "de" ? "de" : "en-GB";

  const check = async (token: string, given: string) => {
    setBusy(true);
    setProblem(null);
    setFacts(null);

    try {
      setFacts(await client.check(token, given === "" ? null : given));
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  };

  const choose = async (chosen: File) => {
    setFile({ name: chosen.name, size: chosen.size, token: null });
    setFacts(null);
    setProblem(null);
    setBusy(true);

    try {
      const token = await client.upload(chosen);
      setFile({ name: chosen.name, size: chosen.size, token });
      await check(token, password);
    } catch {
      setProblem({ code: "upload" });
      setBusy(false);
    }
  };

  const restore = async () => {
    if (file?.token == null) {
      return;
    }

    setBusy(true);

    try {
      await client.start(file.token, password === "" ? null : password);
      setPhase("restoring");
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  };

  // While restoring: the progress, then, once Askwerk stopped to restart, whether it is back.
  useEffect(() => {
    if (phase !== "restoring") {
      return undefined;
    }

    let restarting = false;
    const timer = setInterval(() => {
      if (restarting) {
        void client.isBack().then((back) => back && setPhase("back"), () => undefined);
        return;
      }

      client.progress().then(
        (current) => {
          setProgress(current);
          restarting = current.state === "done";

          if (current.state === "failed") {
            setPhase("backup");
            setProblem({ code: "restore-failed" });
          }
        },
        () => {
          // The server is gone: it is restarting.
          restarting = true;
        },
      );
    }, 1000);

    return () => clearInterval(timer);
  }, [phase, client]);

  const steps: [AccountMessageKey, AccountMessageKey][] = [
    ["stepStart", "stepStartRestoreSub"],
    ["stepBackup", "stepBackupSub"],
    ["stepRestore", "stepRestoreSub"],
  ];
  const current = phase === "backup" ? 1 : 2;
  const newer = facts !== null && facts.askwerkVersion !== facts.thisVersion;
  const share = progress === null ? 0 : progress.step === "files" ? (progress.filesTotal === 0 ? 0.5 : (progress.filesDone / progress.filesTotal) * 0.6) : progress.step === "database" ? 0.75 : 1;

  return (
    <div className="wizard" lang={locale}>
      <header className="wizard__top">
        <Logo />
        <span className="auth__kicker">{t("setup")}</span>
        <span className="wizard__grow" />
        {onLocaleChange !== undefined && phase === "backup" && <LanguageMenu label={t("language")} languages={["de", "en"]} value={locale} onChange={(language) => onLocaleChange(language as Locale)} />}
      </header>
      <div className="wizard__body">
        <nav className="wizard__nav" aria-label={t("setupSteps")}>
          <ol className="wizard__steps" aria-label={t("setupSteps")}>
            {steps.map(([title, subtitle], index) => (
              <li
                key={title}
                className={index < current || phase === "back" ? "wizard__step wizard__step--done" : index === current ? "wizard__step wizard__step--current" : "wizard__step"}
                aria-current={index === current && phase !== "back" ? "step" : undefined}
              >
                <b aria-hidden="true">{index < current || phase === "back" ? "✓" : index + 1}</b>
                <span>
                  {t(title)}
                  <small>{t(subtitle)}</small>
                </span>
              </li>
            ))}
          </ol>
        </nav>
        <main className="wizard__main">
          {phase === "backup" && (
            <>
              <span className="auth__kicker">{t("stepOf", { number: 2, total: 3 })}</span>
              <h1>{t("restoreTitle")}</h1>
              <p className="auth__lead">{t("restoreLead")}</p>
              <input
                ref={picker}
                type="file"
                accept=".askwerk-backup"
                className="restore__picker"
                aria-label={t("chooseBackup")}
                onChange={(event) => {
                  const chosen = event.target.files?.[0];
                  event.target.value = "";

                  if (chosen !== undefined) {
                    void choose(chosen);
                  }
                }}
              />
              {file === null ? (
                <button type="button" className="auth__button restore__choose" onClick={() => picker.current?.click()}>
                  {t("chooseBackup")}
                </button>
              ) : (
                <div className="restore__file">
                  <span className="restore__name">{file.token === null ? t("uploading", { name: file.name }) : `${file.name} · ${megabytes(file.size)}`}</span>
                  <button type="button" className="auth__button" disabled={busy} onClick={() => picker.current?.click()}>
                    {t("chooseAnother")}
                  </button>
                </div>
              )}
              <div className="auth__field restore__password">
                <label className="auth__label" htmlFor={`${id}-password`}>
                  {t("backupPassword")}
                </label>
                <span className="restore__row">
                  <input
                    id={`${id}-password`}
                    className="auth__input"
                    type="password"
                    autoComplete="off"
                    value={password}
                    aria-invalid={problem?.code === "password-wrong"}
                    onChange={(event) => (setPassword(event.target.value), setFacts(null))}
                    onKeyDown={(event) => event.key === "Enter" && file?.token != null && void check(file.token, password)}
                  />
                  {file?.token != null && facts === null && (
                    <button type="button" className="auth__button" disabled={busy} onClick={() => void check(file.token!, password)}>
                      {t("checkBackup")}
                    </button>
                  )}
                </span>
              </div>
              {problem !== null && problem.code === "newer" ? (
                <div className="restore__refused" role="alert">
                  <span className="auth__kicker">{t("refused")}</span>
                  <b>{t("refusedNewerTitle")}</b>
                  <span>{t("refusedNewerText", { version: problem.version ?? "?", current: problem.thisVersion ?? "?" })}</span>
                </div>
              ) : (
                problem !== null && (
                  <p className="auth__error" role="alert">
                    {t(problemText[problem.code] ?? "restoreFailed")}
                  </p>
                )
              )}
              {facts !== null && (
                <>
                  <p className="wizard__ok restore__ok" role="status">
                    {facts.encrypted ? t("backupOk") : t("backupOkPlain")}
                  </p>
                  <dl className="restore__facts">
                    <dt>{t("factMade")}</dt>
                    <dd>{new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(facts.createdAt))}</dd>
                    <dt>{t("factAskwerk")}</dt>
                    <dd>{t(newer ? "factVersionNewer" : "factVersion", { name: facts.instanceName, version: facts.askwerkVersion, current: facts.thisVersion })}</dd>
                    <dt>{t("factContains")}</dt>
                    <dd>{t("factCounts", Object.fromEntries(Object.entries(facts.counts).map(([key, value]) => [key, new Intl.NumberFormat(tag).format(value)])))}</dd>
                  </dl>
                </>
              )}
              <div className="wizard__actions restore__actions">
                <button type="button" className="auth__button auth__button--primary" disabled={facts === null || busy} onClick={() => void restore()}>
                  {t("restore")}
                </button>
                <button type="button" className="auth__button" onClick={onBack}>
                  {t("back")}
                </button>
              </div>
            </>
          )}
          {phase === "restoring" && (
            <>
              <span className="auth__kicker">{t("stepOf", { number: 3, total: 3 })}</span>
              <h1>{t("restoringTitle")}</h1>
              <p className="auth__lead" aria-live="polite">
                {progress === null || progress.step === "files"
                  ? t("restoringFiles", { done: progress?.filesDone ?? 0, total: progress?.filesTotal ?? facts?.counts.files ?? 0 })
                  : progress.step === "database"
                    ? t("restoringDatabase")
                    : newer
                      ? t("restoringUpdate", { version: facts?.thisVersion ?? "" })
                      : t("restoringRestart")}
              </p>
              <div className="restore__bar" role="progressbar" aria-label={t("restoringTitle")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
                <span style={{ width: `${Math.round(share * 100)}%` }} />
              </div>
              <p className="auth__hint">{t("restoringKeep")}</p>
            </>
          )}
          {phase === "back" && (
            <>
              <span className="auth__kicker">{t("done")}</span>
              <h1>{t("backTitle")}</h1>
              <p className="auth__lead" role="status">
                {t("backText")}
              </p>
              <button type="button" className="auth__button auth__button--primary restore__choose" onClick={onSignIn}>
                {t("signIn")}
              </button>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

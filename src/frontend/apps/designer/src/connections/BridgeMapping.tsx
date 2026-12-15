// SPDX-License-Identifier: AGPL-3.0-only
import type { BridgeItem, BridgeMappingDetail, BridgeMappingItem, BridgeRunStatus, BridgesClient, BridgeVersion, BridgeWrite } from "@askwerk/app-client";
import type { Locale, Translate } from "@askwerk/schema";
import { ConfirmDialog } from "@askwerk/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { bridgeMessages, type BridgeMessageKey } from "./bridgeMessages";
import { diffLines, recipeFile, stepLines } from "./bridgeSteps";
import { LoadFailed, useFailure } from "../shell/failure";

type T = Translate<BridgeMessageKey>;

const statusKey: Record<BridgeRunStatus, BridgeMessageKey> = { ok: "statusOk", nothing: "statusNothing", warning: "statusWarning", failed: "statusFailed" };
const writeCss: Record<BridgeWrite["status"], string> = { written: "fd-pill--ok", skipped: "fd-pill--warning", failed: "fd-pill--failed" };

/** Saves a text file in the browser. */
export type SaveFile = (name: string, text: string) => void;

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Watching a mapping, fixing it, going back (w48b-status, W51 AWK-107): what arrived, what was skipped and why, which
 * version wrote it; after a fix the skipped and failed responses are written again with one click. Each save is a
 * version, with its changes against the one before and a way back.
 */
export function MappingPage({
  t,
  locale,
  client,
  bridge,
  id,
  pollMs,
  saveFile = download,
  onEdit,
  onChanged,
  onClosed,
}: {
  t: T;
  locale: Locale;
  client: BridgesClient;
  bridge: BridgeItem | undefined;
  id: string;
  pollMs: number;
  saveFile?: SaveFile;
  onEdit: (mapping: BridgeMappingItem) => void;
  onChanged: () => void;
  onClosed: (bridgeId: string, removed: boolean) => void;
}) {
  const [detail, setDetail] = useState<BridgeMappingDetail | null>(null);
  const [tab, setTab] = useState<"activity" | "versions">("activity");
  const [failed, setFailed] = useState<unknown>(null);
  const { fail, done } = useFailure();
  const [removing, setRemoving] = useState(false);
  const [recipeName, setRecipeName] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<BridgeVersion | null>(null);
  const dates = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }), [locale]);
  const times = useMemo(() => new Intl.DateTimeFormat(locale, { timeStyle: "short" }), [locale]);

  const load = useCallback(() => client.mapping(id).then(setDetail, (caught: unknown) => setFailed(caught ?? new Error())), [client, id]);

  useEffect(() => {
    void load();
  }, [load]);

  // While a test or a replay waits for the bridge, look again now and then.
  const waiting = detail?.mapping.testWaiting === true || detail?.mapping.replayWaiting === true || detail?.mapping.runWaiting === true;

  useEffect(() => {
    if (!waiting) {
      return undefined;
    }

    const timer = setInterval(() => void load(), pollMs);

    return () => clearInterval(timer);
  }, [waiting, load, pollMs]);

  // What failed is the toast's title (W71).
  const act = async (title: string, action: () => Promise<unknown>) => {
    try {
      await action();
      await load();
      onChanged();
    } catch (caught) {
      fail(title, caught);
    }
  };

  if (detail === null) {
    return failed !== null ? (
      <LoadFailed title={t("mappingNotLoaded")} caught={failed} locale={locale} />
    ) : (
      <p role="status" aria-busy="true" className="connection-muted">
        …
      </p>
    );
  }

  const { mapping, runs, writes, stats, versions } = detail;
  const people = mapping.settings.recipe === "people";
  const again = stats.skipped + stats.failed;
  const person = (write: BridgeWrite) => write.name ?? (write.externalId === null ? (write.email ?? t("anonymous")) : t("externalId", { id: write.externalId }));

  return (
    <div className="bridge-editor bridge-mapping" aria-label={mapping.name} role="region">
      <div className="bridge-editor__bar">
        <p className="bridge-editor__path">
          {t("crumbConnections")} ›{" "}
          <button type="button" className="bridge-crumb" onClick={() => onClosed(mapping.bridgeId, false)}>
            {bridge?.name ?? ""}
          </button>{" "}
          › <b>{mapping.name}</b> {mapping.paused ? <span className="fd-pill">{t("paused")}</span> : <span className={`fd-pill ${bridge?.running === true ? "fd-pill--ok" : "fd-pill--failed"}`}>{bridge?.running === true ? t("running") : t("notSeen")}</span>}
        </p>
        <div className="fd-actions">
          <button type="button" className="designer-button" disabled={mapping.testWaiting} onClick={() => void act(t("testNotStarted"), () => client.testMapping(mapping.id))}>
            {mapping.testWaiting ? t("testing") : people ? t("peopleTest") : t("testLast")}
          </button>
          {people && (
            <button type="button" className="designer-button" disabled={mapping.runWaiting} onClick={() => void act(t("runNotStarted"), () => client.runMapping(mapping.id))}>
              {mapping.runWaiting ? t("peopleRunning") : t("peopleRunNow")}
            </button>
          )}
          <button type="button" className="designer-button" onClick={() => void act(mapping.paused ? t("mappingNotResumed") : t("mappingNotPaused"), () => client.pauseMapping(mapping.id, !mapping.paused))}>
            {mapping.paused ? t("resume") : t("pause")}
          </button>
          <button type="button" className="designer-button designer-button--primary" onClick={() => onEdit(mapping)}>
            {t("edit")}
          </button>
        </div>
      </div>
      {mapping.testWaiting && <p className="fd-form__note">{t("testWaiting")}</p>}
      {mapping.replayWaiting && <p className="fd-form__note">{t("replayWaiting")}</p>}
      {mapping.runWaiting && <p className="fd-form__note">{t("peopleRunWaiting")}</p>}

      <div className="bridge-tabs" role="tablist" aria-label={mapping.name}>
        <button type="button" role="tab" aria-selected={tab === "activity"} className="bridge-tabs__tab" onClick={() => setTab("activity")}>
          {t("activity")}
        </button>
        <button type="button" role="tab" aria-selected={tab === "versions"} className="bridge-tabs__tab" onClick={() => setTab("versions")}>
          {t("versions")}
        </button>
      </div>

      {tab === "activity" && people ? (
        <PeopleActivity t={t} dates={dates} runs={runs} />
      ) : tab === "activity" ? (
        <>
          <div className="bridge-tiles">
            <div className="bridge-tile">
              <small>{t("writtenToday")}</small>
              <b>{stats.writtenToday}</b>
            </div>
            <div className="bridge-tile">
              <small>{t("waitingCount")}</small>
              <b>{stats.waiting}</b>
            </div>
            <div className="bridge-tile">
              <small>{t("skippedCount")}</small>
              <b className={stats.skipped > 0 ? "bridge-tile--warn" : undefined}>{stats.skipped}</b>
            </div>
            <div className="bridge-tile">
              <small>{t("failedCount")}</small>
              <b className={stats.failed > 0 ? "bridge-tile--bad" : undefined}>{stats.failed}</b>
            </div>
            <div className="bridge-tile">
              <small>{t("lastRun")}</small>
              <b>{stats.lastRunAt === null ? "—" : times.format(new Date(stats.lastRunAt))}</b>
            </div>
          </div>
          <div className="bridge-mapping__split">
            <section className="fd-card" aria-label={t("responses")}>
              {writes.length === 0 ? (
                <p className="connection-muted">{t("noWrites")}</p>
              ) : (
                <table className="fd__table bridge-writes" aria-label={t("responses")}>
                  <thead>
                    <tr>
                      <th scope="col">{t("colResponse")}</th>
                      <th scope="col">{t("colResult")}</th>
                      <th scope="col">{t("colVersion")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {writes.map((write) => (
                      <tr key={write.responseId}>
                        <td>
                          <b>{person(write)}</b>
                          <small>
                            {write.surveyTitle} · {write.completedAt === null ? "—" : dates.format(new Date(write.completedAt))}
                          </small>
                        </td>
                        <td>
                          <span className={`fd-pill ${writeCss[write.status]}`}>{t(`write.${write.status}` as BridgeMessageKey)}</span>
                          <small>{write.status === "written" ? t("rowsWritten", { count: String(write.rows) }) : write.message}</small>
                        </td>
                        <td>v{write.version}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {again > 0 && (
                <div className="fd-actions">
                  <button type="button" className="designer-button" disabled={mapping.replayWaiting} onClick={() => void act(t("replayNotStarted"), () => client.replayMapping(mapping.id))}>
                    {t("writeAgain", { count: String(again) })}
                  </button>
                </div>
              )}
            </section>
            <section className="fd-card" aria-label={t("runs")}>
              <h3 className="fd-card__sub">{t("runs")}</h3>
              {runs.length === 0 ? (
                <p className="connection-muted">{t("noRuns")}</p>
              ) : (
                <ul className="fd-runs" aria-label={t("runs")}>
                  {runs.map((run) => (
                    <li key={run.at + run.message}>
                      <span className="fd-runs__when">{dates.format(new Date(run.at))}</span>
                      <span className={`fd-pill fd-pill--${run.status}`}>{t(statusKey[run.status])}</span>
                      {run.test && <span className="fd-pill fd-pill--test">{t("testRun")}</span>}
                      <span className="fd-runs__what">{run.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      ) : (
        <Versions t={t} dates={dates} mapping={mapping} versions={versions} onRestore={setRestoring} />
      )}

      <div className="fd-actions bridge-mapping__more">
        {people ? null : recipeName === null ? (
          <button type="button" className="designer-button" onClick={() => setRecipeName(mapping.name)}>
            {t("saveRecipe")}
          </button>
        ) : (
          <form
            className="fd-row"
            onSubmit={(event) => {
              event.preventDefault();
              void act(t("recipeNotSaved"), async () => {
                await client.createRecipe(recipeName.trim() || mapping.name, mapping.settings);
                setRecipeName(null);
                done(t("recipeSaved"));
              });
            }}
          >
            <input className="designer-input" aria-label={t("recipeNameLabel")} value={recipeName} onChange={(event) => setRecipeName(event.target.value)} />
            <button type="submit" className="designer-button designer-button--primary">
              {t("save")}
            </button>
          </form>
        )}
        {!people && (
          <button type="button" className="designer-button" onClick={() => saveFile(`${mapping.name.replace(/[^\w-]+/g, "-").toLowerCase()}.askwerk-recipe.json`, JSON.stringify(recipeFile(mapping.name, mapping.settings), null, 2))}>
            {t("exportRecipe")}
          </button>
        )}
        <button type="button" className="designer-button" onClick={() => setRemoving(true)}>
          {t("remove")}
        </button>
      </div>

      {restoring !== null && (
        <ConfirmDialog
          title={t("goBackTitle", { version: String(restoring.number) })}
          text={t("goBackText", { version: String(mapping.version + 1) })}
          confirm={t("goBack")}
          cancel={t("cancel")}
          onCancel={() => setRestoring(null)}
          onConfirm={() => {
            const number = restoring.number;
            setRestoring(null);
            void act(t("versionNotRestored"), () => client.restoreVersion(mapping.id, number));
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={t("removeMappingTitle", { name: mapping.name })}
          text={t("removeMappingText")}
          confirm={t("remove")}
          cancel={t("cancel")}
          onCancel={() => setRemoving(false)}
          onConfirm={() =>
            void client.removeMapping(mapping.id).then(
              () => onClosed(mapping.bridgeId, true),
              (caught: unknown) => {
                setRemoving(false);
                fail(t("mappingNotRemoved"), caught);
              },
            )
          }
        />
      )}
    </div>
  );
}

/** The versions, newest first: each with its changes against the one before, and a way back. */
function Versions({ t, dates, mapping, versions, onRestore }: { t: T; dates: Intl.DateTimeFormat; mapping: BridgeMappingItem; versions: readonly BridgeVersion[]; onRestore: (version: BridgeVersion) => void }) {
  const [shown, setShown] = useState(versions[0]?.number ?? 0);
  const version = versions.find((candidate) => candidate.number === shown);
  const before = versions.find((candidate) => candidate.number < shown);
  const changes = version === undefined ? [] : diffLines(before === undefined ? [] : stepLines(before.settings), stepLines(version.settings)).filter((line) => line.kind !== "same");

  return (
    <div className="bridge-mapping__split">
      <section className="fd-card" aria-label={t("versions")}>
        <ul className="bridge-versions">
          {versions.map((candidate) => (
            <li key={candidate.number} className={candidate.number === shown ? "bridge-versions__item bridge-versions__item--on" : "bridge-versions__item"}>
              <button type="button" className="bridge-versions__show" aria-pressed={candidate.number === shown} onClick={() => setShown(candidate.number)}>
                <b>v{candidate.number}</b> · {dates.format(new Date(candidate.savedAt))}
                {candidate.savedBy === null ? "" : ` · ${t("savedBy", { name: candidate.savedBy })}`}
                {candidate.note === "" ? "" : ` · ${candidate.note}`}
              </button>
              {candidate.number === mapping.version ? (
                <span className="fd-pill fd-pill--ok">{t("current")}</span>
              ) : (
                <button type="button" className="bridge-more" onClick={() => onRestore(candidate)}>
                  {t("goBack")}
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section className="fd-card" aria-label={t("changesOf", { version: String(shown) })}>
        <div className="fd-card__head">
          <h3 className="fd-card__title">{t("versionTitle", { version: String(shown) })}</h3>
          {before !== undefined && <span className="fd-pill">{t("comparedWith", { version: String(before.number) })}</span>}
        </div>
        {changes.length === 0 ? (
          <p className="connection-muted">{before === undefined ? t("firstVersion") : t("noChanges")}</p>
        ) : (
          <pre className="bridge-diff">
            {changes.map((line, at) => (
              <span key={at} className={line.kind === "added" ? "bridge-diff__added" : "bridge-diff__removed"}>
                {line.kind === "added" ? "+ " : "− "}
                {line.text}
                {"\n"}
              </span>
            ))}
          </pre>
        )}
      </section>
    </div>
  );
}

/** Fetch people (W62, AWK-111): the newest test's first rows (C) and each run's counts with why a row was refused (D). */
function PeopleActivity({ t, dates, runs }: { t: T; dates: Intl.DateTimeFormat; runs: BridgeMappingDetail["runs"] }) {
  const test = runs.find((run) => run.test && run.people?.sample != null);
  const sample = test?.people?.sample ?? [];
  const fields = [...new Set(sample.flatMap((row) => Object.keys(row.fields ?? {})))];

  return (
    <div className="bridge-mapping__split">
      <section className="fd-card" aria-label={t("runs")}>
        <h3 className="fd-card__sub">{t("runs")}</h3>
        {runs.length === 0 ? (
          <p className="connection-muted">{t("noRuns")}</p>
        ) : (
          <ul className="fd-runs" aria-label={t("runs")}>
            {runs.map((run) => (
              <li key={run.at + run.message}>
                <span className="fd-runs__when">{dates.format(new Date(run.at))}</span>
                {run.test ? <span className="fd-pill fd-pill--test">{t("testRun")}</span> : <span>{t("peopleRunNow")}</span>}
                {(run.status === "warning" || run.status === "failed") && <span className={`fd-pill fd-pill--${run.status}`}>{t(statusKey[run.status])}</span>}
                <span className="fd-runs__what">
                  {run.people == null
                    ? run.message
                    : run.test
                      ? t("peopleTestCounts", { matched: String(run.people.matched), invited: String(run.people.invited), updated: String(run.people.updated), refused: String(run.people.refused?.length ?? 0) })
                      : t("peopleCounts", { invited: String(run.people.invited), updated: String(run.people.updated), refused: String(run.people.refused?.length ?? 0) })}
                  {(run.people?.refused ?? []).slice(0, 10).map((refusal) => (
                    <small key={refusal.row}>{t("peopleRefused", { row: String(refusal.row), why: refusedWhy(t, refusal.code) })}</small>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {test !== undefined && (
        <section className="fd-card" aria-label={t("peopleSample")}>
          <h3 className="fd-card__sub">{t("peopleSample")}</h3>
          <table className="fd__table" aria-label={t("peopleSample")}>
            <thead>
              <tr>
                <th scope="col">{t("peopleExternalId")}</th>
                <th scope="col">{t("peopleName")}</th>
                <th scope="col">{t("peopleEmail")}</th>
                {fields.map((field) => (
                  <th key={field} scope="col">
                    {field}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sample.map((row, index) => (
                <tr key={index}>
                  <td>{row.externalId ?? "—"}</td>
                  <td>{[row.firstName, row.lastName].filter((part) => part != null).join(" ") || "—"}</td>
                  <td>{row.email ?? "—"}</td>
                  {fields.map((field) => (
                    <td key={field}>{row.fields?.[field] ?? ""}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="fd-form__hint">{t("peopleSampleHint")}</p>
        </section>
      )}
    </div>
  );
}

function refusedWhy(t: T, code: string): string {
  const key = `refused.${code}`;

  return key in bridgeMessages.en ? t(key as BridgeMessageKey) : code;
}

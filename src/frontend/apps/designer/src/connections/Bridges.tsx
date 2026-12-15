// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type BridgeItem, type BridgeMappingItem, type BridgeRunStatus, type BridgeSettings, type BridgesClient, type SurveysClient } from "@askwerk/app-client";
import { createTranslator, type Locale, type Translate } from "@askwerk/schema";
import { ConfirmDialog } from "@askwerk/ui";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { MappingEditor } from "./BridgeEditor";
import { MappingPage, type SaveFile } from "./BridgeMapping";
import { bridgeMessages, type BridgeMessageKey } from "./bridgeMessages";
import { RecipeChooser } from "./BridgeRecipes";
import { PeopleEditor } from "./PeopleEditor";
import { LoadFailed, useFailure } from "../shell/failure";

type T = Translate<BridgeMessageKey>;
type SurveyOption = { id: string; title: string };

type BridgesTabProps = {
  client: BridgesClient;
  surveys: Pick<SurveysClient, "list">;
  locale: Locale;
  /** Counts up each time the page's "Pair a bridge" button is pressed. */
  pairRequests?: number;
  guideUrl?: string;
  now?: () => Date;
  /** How long to wait before reading a test's result again. */
  pollMs?: number;
  /** Saves an exported recipe; the browser's download unless given. */
  saveFile?: SaveFile;
};

/** The right-hand side, or the whole width for the mapping editor. */
type Side =
  | { kind: "none" }
  | { kind: "pair" }
  | { kind: "bridge"; id: string }
  | { kind: "recipe"; bridgeId: string; connection: string }
  | { kind: "editor"; bridgeId: string; mapping?: BridgeMappingItem; start?: { settings: BridgeSettings; note: string }; connection: string }
  | { kind: "people"; bridgeId: string; mapping?: BridgeMappingItem }
  | { kind: "mapping"; id: string };

const statusKey: Record<BridgeRunStatus, BridgeMessageKey> = { ok: "statusOk", nothing: "statusNothing", warning: "statusWarning", failed: "statusFailed" };
const providers: Record<string, string> = { sqlserver: "SQL Server", postgresql: "PostgreSQL", mysql: "MySQL / MariaDB" };

/**
 * Connections → Bridges (W50, AWK-106; W51, AWK-107): pair a bridge with the code it shows, see what it reaches, and
 * set up what it writes: steps, starting from a recipe, with a live preview on a real response; watch it, write the
 * skipped again, go back to a version. Mockups: design/AWK-104-bridge/w48b-pair.png, w48b-engine.png,
 * w48b-recipes.png, w48b-builder.png and w48b-status.png.
 */
export function BridgesTab({ client, surveys, locale, pairRequests = 0, guideUrl = guideOf(locale), now = () => new Date(), pollMs = 2000, saveFile }: BridgesTabProps) {
  const t = useMemo(() => createTranslator(bridgeMessages, locale), [locale]);
  const [data, setData] = useState<{ bridges: BridgeItem[]; mappings: BridgeMappingItem[] } | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [side, setSide] = useState<Side>({ kind: "none" });
  const [surveyList, setSurveyList] = useState<SurveyOption[]>([]);

  const reload = useCallback(() => client.list().then((next) => (setData(next), setFailed(null)), (caught: unknown) => setFailed(caught ?? new Error())), [client]);

  useEffect(() => {
    void reload();
    surveys.list({ limit: 100 }).then((list) => setSurveyList(list.items.map((survey) => ({ id: survey.id, title: survey.title }))), () => undefined);
  }, [reload, surveys]);

  useEffect(() => {
    pairRequests > 0 && setSide({ kind: "pair" });
  }, [pairRequests]);

  // A freshly paired bridge reports within a minute; look again until it has.
  const waiting = data?.bridges.some((bridge) => bridge.reportedAt === null) ?? false;

  useEffect(() => {
    if (!waiting) {
      return undefined;
    }

    const timer = setInterval(() => void reload(), pollMs * 5);

    return () => clearInterval(timer);
  }, [waiting, reload, pollMs]);

  const bridgeOf = (id: string) => data?.bridges.find((bridge) => bridge.id === id);

  if (side.kind === "editor") {
    const bridge = bridgeOf(side.bridgeId);

    return bridge === undefined ? null : (
      <MappingEditor
        t={t}
        locale={locale}
        client={client}
        bridge={bridge}
        connection={side.connection}
        start={side.start}
        mapping={side.mapping}
        surveys={surveyList}
        onSaved={(mapping) => {
          void reload();
          setSide({ kind: "mapping", id: mapping.id });
        }}
        onCancel={() => setSide(side.mapping === undefined ? { kind: "bridge", id: bridge.id } : { kind: "mapping", id: side.mapping.id })}
      />
    );
  }

  // Starting from a recipe, never from blank (w48b-recipes): the starts take the whole width.
  if (side.kind === "recipe" && bridgeOf(side.bridgeId) !== undefined) {
    return (
      <RecipeChooser
        t={t}
        client={client}
        bridge={bridgeOf(side.bridgeId)!}
        connection={side.connection}
        onStart={(settings, note) => setSide({ kind: "editor", bridgeId: side.bridgeId, start: { settings, note }, connection: side.connection })}
        onCancel={() => setSide({ kind: "bridge", id: side.bridgeId })}
      />
    );
  }

  // Fetch people (W62, AWK-111): its own form, the whole width.
  if (side.kind === "people" && bridgeOf(side.bridgeId) !== undefined) {
    return (
      <PeopleEditor
        t={t}
        client={client}
        bridge={bridgeOf(side.bridgeId)!}
        mapping={side.mapping}
        surveys={surveyList}
        onSaved={(saved) => {
          void reload();
          setSide({ kind: "mapping", id: saved.id });
        }}
        onCancel={() => setSide(side.mapping === undefined ? { kind: "bridge", id: side.bridgeId } : { kind: "mapping", id: side.mapping.id })}
      />
    );
  }

  if (side.kind === "mapping") {
    const mapping = data?.mappings.find((candidate) => candidate.id === side.id);

    return (
      <MappingPage
        key={side.id}
        t={t}
        locale={locale}
        client={client}
        bridge={mapping === undefined ? undefined : bridgeOf(mapping.bridgeId)}
        id={side.id}
        pollMs={pollMs}
        {...(saveFile === undefined ? {} : { saveFile })}
        onEdit={(edited) => setSide(edited.settings.recipe === "people" ? { kind: "people", bridgeId: edited.bridgeId, mapping: edited } : { kind: "editor", bridgeId: edited.bridgeId, mapping: edited, connection: edited.connection })}
        onChanged={() => void reload()}
        onClosed={(bridgeId, removed) => {
          setSide({ kind: "bridge", id: bridgeId });
          removed && void reload();
        }}
      />
    );
  }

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
          {data !== null && data.bridges.length === 0 && <p className="connections__empty">{t("empty")}</p>}
          {data !== null && data.bridges.length > 0 && (
            <table className="fd__table" aria-label={t("list")}>
              <thead>
                <tr>
                  <th scope="col">{t("colBridge")}</th>
                  <th scope="col">{t("colReaches")}</th>
                  <th scope="col">{t("colStatus")}</th>
                  <th scope="col">
                    <span className="aw-visually-hidden">{t("open")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.bridges.map((bridge) => (
                  <tr key={bridge.id} aria-selected={(side.kind === "bridge" && side.id === bridge.id)}>
                    <td>
                      <b>{bridge.name}</b>
                      <small>
                        {bridge.version === null ? "" : `v${bridge.version} · `}
                        {bridge.lastSeenAt === null ? t("neverSeen") : t("seen", { when: ago(locale, new Date(bridge.lastSeenAt), now()) })}
                      </small>
                    </td>
                    <td>
                      {bridge.connections.length === 0 ? (
                        <span className="connection-muted">—</span>
                      ) : (
                        bridge.connections.map((connection) => (
                          <span key={connection.name} className="bridge-reach">
                            {connection.name}
                            <small>
                              {providers[connection.provider] ?? connection.provider}
                              {connection.reachable ? ` · ${t("tables", { count: String(connection.tables.length) })}` : ` · ${t("unreachable")}`}
                            </small>
                          </span>
                        ))
                      )}
                    </td>
                    <td>
                      <span className={`fd-pill ${bridge.running ? "fd-pill--ok" : "fd-pill--failed"}`}>{bridge.running ? t("running") : t("notSeen")}</span>
                    </td>
                    <td>
                      <button type="button" className="designer-button" aria-label={`${t("open")}: ${bridge.name}`} onClick={() => setSide({ kind: "bridge", id: bridge.id })}>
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
          {side.kind === "pair" && (
            <PairForm
              t={t}
              client={client}
              onPaired={(bridge) => {
                void reload();
                setSide({ kind: "bridge", id: bridge.id });
              }}
              onCancel={() => setSide({ kind: "none" })}
            />
          )}
          {side.kind === "bridge" && bridgeOf(side.id) !== undefined && (
            <BridgePanel
              key={side.id}
              t={t}
              locale={locale}
              now={now()}
              client={client}
              bridge={bridgeOf(side.id)!}
              mappings={data?.mappings.filter((mapping) => mapping.bridgeId === side.id) ?? []}
              onOpenMapping={(id) => setSide({ kind: "mapping", id })}
              onNewMapping={(connection) => setSide({ kind: "recipe", bridgeId: side.id, connection })}
              onNewPeople={() => setSide({ kind: "people", bridgeId: side.id })}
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

/** The documentation's Bridge page, in the reader's language. */
function guideOf(locale: Locale): string {
  return `https://github.com/civauva/Askwerk/blob/main/docs/user/lead-systems/bridge${locale === "de" ? ".de" : ""}.md`;
}

function ago(locale: Locale, then: Date, now: Date): string {
  const seconds = Math.round((then.getTime() - now.getTime()) / 1000);
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const size = Math.abs(seconds);

  return size < 60 ? format.format(seconds, "second") : size < 3600 ? format.format(Math.round(seconds / 60), "minute") : size < 86400 ? format.format(Math.round(seconds / 3600), "hour") : format.format(Math.round(seconds / 86400), "day");
}

function Status({ t, status }: { t: T; status: BridgeRunStatus | null }) {
  return status === null ? <span className="connection-muted">—</span> : <span className={`fd-pill fd-pill--${status}`}>{t(statusKey[status])}</span>;
}

/** The code the bridge shows, in three boxes (K7Q-4WX-9P), and a name (w48b-pair). */
function PairForm({ t, client, onPaired, onCancel }: { t: T; client: BridgesClient; onPaired: (bridge: BridgeItem) => void; onCancel: () => void }) {
  const id = useId();
  const { fail } = useFailure();
  const [parts, setParts] = useState(["", "", ""]);
  const [name, setName] = useState("");
  const [error, setError] = useState<BridgeMessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const sizes = [3, 3, 2];

  const typed = (index: number, value: string) => {
    const clean = value.toUpperCase().replace(/[^A-Z0-9]/g, "");

    // A whole code pasted into a box fills all three.
    if (clean.length > sizes[index]!) {
      const all = (parts.slice(0, index).join("") + clean).slice(0, 8);
      setParts([all.slice(0, 3), all.slice(3, 6), all.slice(6, 8)]);
      boxes.current[Math.min(2, Math.floor(all.length / 3))]?.focus();

      return;
    }

    setParts((old) => old.map((part, at) => (at === index ? clean : part)));

    if (clean.length === sizes[index] && index < 2) {
      boxes.current[index + 1]?.focus();
    }
  };

  const pair = async () => {
    const code = parts.join("");

    if (code.length !== 8) {
      setError("codeInvalid");

      return;
    }

    if (name.trim() === "") {
      setError("nameRequired");

      return;
    }

    setBusy(true);
    setError(null);

    try {
      onPaired(await client.pair(`${parts[0]}-${parts[1]}-${parts[2]}`, name.trim()));
    } catch (failure) {
      const fields = failure instanceof ApiError ? Object.keys(failure.problem.errors ?? {}) : [];
      // A wrong code or a missing name is said at the form; anything else in a toast (W71).
      if (fields.includes("code") || fields.includes("name")) {
        setError(fields.includes("code") ? "codeInvalid" : "nameRequired");
      } else {
        fail(t("notPaired"), failure, { reasons: { "bridges-too-many": t("tooManyBridges") } });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="fd-card fd-form"
      aria-label={t("pairTitle")}
      onSubmit={(event) => {
        event.preventDefault();
        void pair();
      }}
    >
      <div>
        <h2 className="fd-card__title">{t("pairTitle")}</h2>
        <p className="fd-card__meta">{t("pairText")}</p>
      </div>
      <fieldset className="fd-form__group">
        <legend className="fd-form__label">{t("code")}</legend>
        <div className="bridge-code">
          {parts.map((part, index) => (
            <span key={index} className="bridge-code__part">
              {index > 0 && (
                <span className="bridge-code__dash" aria-hidden="true">
                  -
                </span>
              )}
              <input
                ref={(element) => {
                  boxes.current[index] = element;
                }}
                className="designer-input bridge-code__box"
                aria-label={t("codePart", { part: String(index + 1) })}
                value={part}
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="characters"
                maxLength={index === 0 ? 10 : sizes[index]! + 8}
                aria-invalid={error === "codeInvalid"}
                onChange={(event) => typed(index, event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Backspace" && part === "" && index > 0) {
                    boxes.current[index - 1]?.focus();
                  }
                }}
              />
            </span>
          ))}
        </div>
      </fieldset>
      <label className="fd-field fd-form__group">
        <span className="fd-form__label">{t("name")}</span>
        <input id={`${id}-name`} className="designer-input" value={name} placeholder={t("namePlaceholder")} aria-invalid={error === "nameRequired"} onChange={(event) => setName(event.target.value)} />
      </label>
      {error !== null && (
        <p role="alert" className="designer-error">
          {t(error)}
        </p>
      )}
      <div className="fd-actions">
        <button type="submit" className="designer-button designer-button--primary" disabled={busy}>
          {busy ? t("pairing") : t("pair")}
        </button>
        <button type="button" className="designer-button" onClick={onCancel}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}

/** What the bridge reaches, as it reported (never data), with the chips from w48b-pair. */
function Sees({ t, bridge }: { t: T; bridge: BridgeItem }) {
  return (
    <div className="fd-form__group">
      <span className="fd-form__label">{t("sees")}</span>
      <div className="bridge-sees">
        {bridge.reportedAt === null ? (
          <p className="fd-card__meta">{t("waitingReport")}</p>
        ) : (
          bridge.connections.map((connection) => (
            <p key={connection.name} className="bridge-sees__line">
              <span className={connection.reachable ? "bridge-sees__ok" : "bridge-sees__no"} aria-hidden="true">
                {connection.reachable ? "✓" : "!"}
              </span>
              {connection.name} · {providers[connection.provider] ?? connection.provider}
              {connection.version === null ? "" : ` ${connection.version}`}
              {connection.reachable ? ` · ${t("tables", { count: String(connection.tables.length) })}` : ` · ${t("unreachable")}: ${connection.error ?? ""}`}
            </p>
          ))
        )}
        {bridge.folders.map((folder) => (
          <p key={folder.name} className="bridge-sees__line">
            <span className={folder.reachable ? "bridge-sees__ok" : "bridge-sees__no"} aria-hidden="true">
              {folder.reachable ? "✓" : "!"}
            </span>
            {folder.name} · {folder.kind === "sftp" ? "SFTP" : t("folderLocal")}
            {folder.reachable ? "" : ` · ${t("unreachable")}: ${folder.error ?? ""}`}
          </p>
        ))}
        <span className="bridge-chips">
          <span className="bridge-chip">{t("passwordKept")}</span>
          <span className="bridge-chip">{bridge.customSql ? t("customSqlOn") : t("customSqlOff")}</span>
        </span>
      </div>
    </div>
  );
}

/** One bridge: what it sees, what it writes, rename and remove. */
function BridgePanel({
  t,
  locale,
  now,
  client,
  bridge,
  mappings,
  onOpenMapping,
  onNewMapping,
  onNewPeople,
  onChanged,
  onClosed,
}: {
  t: T;
  locale: Locale;
  now: Date;
  client: BridgesClient;
  bridge: BridgeItem;
  mappings: BridgeMappingItem[];
  onOpenMapping: (id: string) => void;
  onNewMapping: (connection: string) => void;
  onNewPeople: () => void;
  onChanged: () => void;
  onClosed: (removed: boolean) => void;
}) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const { fail } = useFailure();
  const reachable = bridge.connections.filter((connection) => connection.reachable);
  const writes = mappings.filter((mapping) => mapping.settings.recipe !== "people");
  const fetches = mappings.filter((mapping) => mapping.settings.recipe === "people");
  const line = (mapping: BridgeMappingItem) => (
    <li key={mapping.id}>
      <span className="fd-runs__what">
        <b>{mapping.name}</b> · {mapping.surveys.map((survey) => survey.title).join(", ")}
      </span>
      {mapping.paused ? (
        <span className="fd-pill">{t("paused")}</span>
      ) : mapping.settings.recipe === "people" && mapping.lastStatus !== "warning" && mapping.lastStatus !== "failed" ? (
        <small className="connection-muted">{mapping.lastRunAt === null ? t("peopleNotRun") : t("peopleLastRun", { when: ago(locale, new Date(mapping.lastRunAt), now) })}</small>
      ) : (
        <Status t={t} status={mapping.lastStatus} />
      )}
      <button type="button" className="designer-button" aria-label={`${t("open")}: ${mapping.name}`} onClick={() => onOpenMapping(mapping.id)}>
        {t("open")}
      </button>
    </li>
  );

  const rename = async () => {
    try {
      await client.rename(bridge.id, renaming!.trim());
      setRenaming(null);
      onChanged();
    } catch (caught) {
      fail(t("notRenamed"), caught);
    }
  };

  return (
    <section className="fd-card" aria-label={bridge.name}>
      <div className="fd-card__head">
        {renaming === null ? (
          <h2 className="fd-card__title">{bridge.name}</h2>
        ) : (
          <form
            className="fd-row"
            onSubmit={(event) => {
              event.preventDefault();
              void rename();
            }}
          >
            <input className="designer-input" aria-label={t("name")} value={renaming} onChange={(event) => setRenaming(event.target.value)} />
            <button type="submit" className="designer-button designer-button--primary">
              {t("save")}
            </button>
          </form>
        )}
        <button type="button" className="designer-button" onClick={() => onClosed(false)}>
          {t("close")}
        </button>
      </div>
      <p className="fd-card__meta">
        <span className={`fd-pill ${bridge.running ? "fd-pill--ok" : "fd-pill--failed"}`}>{bridge.running ? t("running") : t("notSeen")}</span>{" "}
        {bridge.version === null ? "" : `v${bridge.version} · `}
        {bridge.lastSeenAt === null ? t("neverSeen") : t("seen", { when: ago(locale, new Date(bridge.lastSeenAt), now) })}
      </p>
      <Sees t={t} bridge={bridge} />

      <h3 className="fd-card__sub">{t("mappings")}</h3>
      {writes.length === 0 ? (
        <p className="connection-muted">{t("noMappings")}</p>
      ) : (
        <ul className="fd-runs" aria-label={t("mappings")}>
          {writes.map(line)}
        </ul>
      )}
      <h3 className="fd-card__sub">{t("people")}</h3>
      {fetches.length === 0 ? (
        <p className="connection-muted">{t("noPeople")}</p>
      ) : (
        <ul className="fd-runs" aria-label={t("people")}>
          {fetches.map(line)}
        </ul>
      )}
      <div className="fd-actions">
        <button type="button" className="designer-button designer-button--primary" disabled={reachable.length === 0 && bridge.folders.length === 0} onClick={() => onNewMapping(reachable[0]?.name ?? "")}>
          {t("newMapping")}
        </button>
        <button type="button" className="designer-button" disabled={reachable.length === 0} onClick={onNewPeople}>
          {t("newPeople")}
        </button>
        <button type="button" className="designer-button" onClick={() => setRenaming(bridge.name)}>
          {t("rename")}
        </button>
        <button type="button" className="designer-button" onClick={() => setRemoving(true)}>
          {t("remove")}
        </button>
      </div>
      {removing && (
        <ConfirmDialog
          title={t("removeBridgeTitle", { name: bridge.name })}
          text={t("removeBridgeText")}
          confirm={t("remove")}
          cancel={t("cancel")}
          onCancel={() => setRemoving(false)}
          onConfirm={() =>
            void client.remove(bridge.id).then(
              () => onClosed(true),
              (caught: unknown) => {
                setRemoving(false);
                fail(t("bridgeNotRemoved"), caught);
              },
            )
          }
        />
      )}
    </section>
  );
}

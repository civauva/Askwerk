// SPDX-License-Identifier: AGPL-3.0-only
import "../admin/admin.css";
import "./connections.css";
import type { BridgesClient, ConnectionItem, ConnectionsClient, FileDeliveriesClient, ParticipantsClient, SurveysClient } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { Tabs } from "@askwerk/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { bridgeMessages } from "./bridgeMessages";
import { BridgesTab } from "./Bridges";
import { ConnectionPanel } from "./ConnectionPanel";
import { deliveryMessages } from "./deliveryMessages";
import { FileDeliveriesTab } from "./FileDeliveries";
import { connectionsMessages } from "./messages";
import { Flow, goalKeys, Health, tileOf } from "./parts";
import { LoadFailed } from "../shell/failure";
import { PageBar } from "../shell/PageBar";

type ConnectionsPageProps = {
  client: ConnectionsClient;
  locale: Locale;
  onNavigate: (path: string) => void;
  writeClipboard: (text: string) => Promise<void>;
  /** This Askwerk's address, for the code samples. */
  baseUrl?: string;
  now?: () => Date;
  /** File deliveries (W49, AWK-105): a second tab when given. */
  fileDeliveries?: FileDeliveriesClient;
  surveys?: Pick<SurveysClient, "list">;
  /** A survey's participants, for the fields a personal-links CSV can show (AWK-111). */
  participants?: Pick<ParticipantsClient, "list"> & Partial<Pick<ParticipantsClient, "table">>;
  /** Bridges (W50, AWK-106): a tab between Systems and File deliveries when given. */
  bridges?: BridgesClient;
  /** Which tab opens: systems (default), bridges or files. */
  initialTab?: "systems" | "bridges" | "files";
  /** Saves an exported bridge recipe; the browser's download unless given. */
  saveFile?: (name: string, text: string) => void;
};

/**
 * Administration → Connections (W36, AWK-49): one row per system: what it does, how the two talk, and whether it
 * works, from deliveries and calls. Open shows the details, a test, new secrets, pause and remove.
 */
export function ConnectionsPage({ client, locale, onNavigate, writeClipboard, baseUrl = location.origin, now = () => new Date(), fileDeliveries, surveys, participants, bridges, initialTab = "systems", saveFile }: ConnectionsPageProps) {
  const t = useMemo(() => createTranslator(connectionsMessages, locale), [locale]);
  const d = useMemo(() => createTranslator(deliveryMessages, locale), [locale]);
  const b = useMemo(() => createTranslator(bridgeMessages, locale), [locale]);
  const [tab, setTab] = useState<"systems" | "bridges" | "files">(fileDeliveries === undefined && bridges === undefined ? "systems" : initialTab);
  const [pairRequests, setPairRequests] = useState(0);
  const [items, setItems] = useState<ConnectionItem[] | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [opened, setOpened] = useState<ConnectionItem | null>(null);

  const reload = useCallback(() => client.list().then(setItems, (caught: unknown) => setFailed(caught ?? new Error())), [client]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const closed = (changed: boolean) => {
    setOpened(null);
    changed && void reload();
  };

  return (
    <main className="admin admin--wide connections" lang={locale}>
      <PageBar
        path={[{ place: "administration" }]}
        title={t("title")}
        actions={
          tab === "systems" ? (
            <button type="button" className="designer-button designer-button--primary" data-help="connections-connect" onClick={() => onNavigate("/connections/new")}>
              {t("connect")}
            </button>
          ) : tab === "bridges" ? (
            <button type="button" className="designer-button designer-button--primary" onClick={() => setPairRequests((count) => count + 1)}>
              {b("pairBridge")}
            </button>
          ) : undefined
        }
      />
      <header className="connections__head">
        <div>
          <p className="connections__lead">{t("intro")}</p>
        </div>
      </header>
      {(fileDeliveries !== undefined || bridges !== undefined) && (
        <Tabs
          label={d("tabs")}
          tabs={[
            ["systems", d("tabSystems")],
            ...(bridges !== undefined ? [["bridges", b("tabBridges")] as ["bridges", string]] : []),
            ...(fileDeliveries !== undefined ? [["files", d("tabFiles")] as ["files", string]] : []),
          ]}
          value={tab}
          onChange={setTab}
        />
      )}
      {tab === "bridges" && bridges !== undefined && surveys !== undefined && <BridgesTab client={bridges} surveys={surveys} locale={locale} pairRequests={pairRequests} now={now} {...(saveFile === undefined ? {} : { saveFile })} />}
      {tab === "files" && fileDeliveries !== undefined && surveys !== undefined && <FileDeliveriesTab client={fileDeliveries} surveys={surveys} locale={locale} writeClipboard={writeClipboard} baseUrl={baseUrl} {...(participants === undefined ? {} : { participants })} />}
      {tab === "systems" && failed !== null && <LoadFailed title={t("notLoaded")} caught={failed} locale={locale} />}
      {tab === "systems" && items === null && failed === null && (
        <p role="status" aria-busy="true" className="connection-muted">
          …
        </p>
      )}
      {tab === "systems" && items !== null && items.length === 0 && <p className="connections__empty" data-help="connections-list">{t("empty")}</p>}
      {tab === "systems" && items !== null && items.length > 0 && (
        <ul className="connections__list" aria-label={t("list")} data-help="connections-list">
          {items.map((connection) => {
            const tile = tileOf(connection);

            return (
              <li key={connection.id} className="connection-row" data-health={connection.health}>
                <span className="connection-row__tile" style={{ background: tile.colour }} aria-hidden="true">
                  {tile.label}
                </span>
                <div className="connection-row__name">
                  <h2>{connection.name}</h2>
                  <span className="connection-chips">
                    {connection.goals.map((goal) => (
                      <span key={goal} className="connection-chip">
                        {goalKeys[goal].mark} {t(goalKeys[goal].chip)}
                      </span>
                    ))}
                  </span>
                </div>
                <Flow t={t} connection={connection} />
                <Health t={t} locale={locale} connection={connection} now={now()} bars />
                <button type="button" className="designer-button connection-row__open" data-help="connections-open" aria-label={`${t("open")}: ${connection.name}`} onClick={() => setOpened(connection)}>
                  {t("open")}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {tab === "systems" && (
      <p className="connections__note" data-help="connections-keys">
        {t("noteBefore")}{" "}
        <a
          href="/api-keys"
          onClick={(event) => {
            event.preventDefault();
            onNavigate("/api-keys");
          }}
        >
          {t("noteKeys")}
        </a>{" "}
        {t("noteAfter")}
      </p>
      )}

      {opened !== null && <ConnectionPanel t={t} client={client} connection={opened} locale={locale} baseUrl={baseUrl} writeClipboard={writeClipboard} onClose={closed} now={now()} />}
    </main>
  );
}

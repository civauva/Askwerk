// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type BridgeItem, type BridgeMappingItem, type BridgesClient, type PeopleSchedule, type PeopleSettings } from "@askwerk/app-client";
import type { Translate } from "@askwerk/schema";
import { ConfirmDialog } from "@askwerk/ui";
import { useState } from "react";
import type { BridgeMessageKey } from "./bridgeMessages";
import { useFailure } from "../shell/failure";

type T = Translate<BridgeMessageKey>;
type SurveyOption = { id: string; title: string };
type Condition = { column: string; values: string };
type Draft = {
  name: string;
  connection: string;
  surveyId: string;
  table: string;
  where: Condition[];
  externalId: string;
  firstName: string;
  lastName: string;
  email: string;
  language: string;
  token: string;
  /** The chosen columns and the names they travel under. */
  fields: Record<string, string>;
  send: boolean;
  schedule: PeopleSchedule;
  at: string;
};

const none = "";

function draftOf(bridge: BridgeItem, mapping: BridgeMappingItem | undefined): Draft {
  const people = mapping?.settings.people;
  const connection = mapping?.connection || bridge.connections.find((candidate) => candidate.reachable)?.name || "";

  return {
    name: mapping?.name ?? "",
    connection,
    surveyId: mapping?.surveys[0]?.id ?? "",
    table: people?.table ?? "",
    where: people?.where.map((condition) => ({ column: condition.column, values: condition.values.join(", ") })) ?? [],
    externalId: people?.externalId ?? none,
    firstName: people?.firstName ?? none,
    lastName: people?.lastName ?? none,
    email: people?.email ?? none,
    language: people?.language ?? none,
    token: people?.token ?? none,
    fields: Object.fromEntries((people?.fields ?? []).map((field) => [field.column, field.name])),
    send: people?.send ?? false,
    schedule: people?.schedule ?? "manual",
    at: people?.at ?? "06:00",
  };
}

function settingsOf(draft: Draft): PeopleSettings {
  const or = (column: string) => (column === none ? null : column);

  return {
    table: draft.table,
    where: draft.where
      .filter((condition) => condition.column !== "")
      .map((condition) => ({
        column: condition.column,
        values: condition.values
          .split(",")
          .map((value) => value.trim())
          .filter((value) => value !== ""),
      })),
    externalId: draft.externalId,
    firstName: or(draft.firstName),
    lastName: or(draft.lastName),
    email: or(draft.email),
    language: or(draft.language),
    token: or(draft.token),
    fields: Object.entries(draft.fields).map(([column, name]) => ({ column, name: name.trim() || column })),
    send: draft.send,
    schedule: draft.schedule,
    at: draft.schedule === "daily" ? draft.at : null,
  };
}

/**
 * Fetch people (W62, AWK-111): a bridge reads people from a table or view of the lead system and invites them into one
 * survey. Set up once; for the next mailing change the values and press Run now. Mockup:
 * design/AWK-111-people-in/w62.png (B).
 */
export function PeopleEditor({
  t,
  client,
  bridge,
  mapping,
  surveys,
  onSaved,
  onCancel,
}: {
  t: T;
  client: BridgesClient;
  bridge: BridgeItem;
  mapping?: BridgeMappingItem | undefined;
  surveys: SurveyOption[];
  onSaved: (mapping: BridgeMappingItem) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(bridge, mapping));
  const [error, setError] = useState<BridgeMessageKey | null>(null);
  const { fail } = useFailure();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<"save" | "test" | "run" | null>(null);
  const reachable = bridge.connections.filter((connection) => connection.reachable);
  const tables = reachable.find((connection) => connection.name === draft.connection)?.tables ?? [];
  const columns = tables.find((table) => table.name === draft.table)?.columns.map((column) => column.name) ?? [];
  const set = (change: Partial<Draft>) => setDraft((old) => ({ ...old, ...change }));
  const title = t("peopleTitle", { bridge: bridge.name });

  const save = async (then: "save" | "test" | "run", confirmed = false) => {
    if (draft.name.trim() === "" || draft.table === "" || draft.externalId === none || draft.surveyId === "") {
      setError("errPeople");
      return;
    }

    if (!confirmed && settingsOf(draft).where.length === 0) {
      setConfirming(then);
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const request = { bridgeId: bridge.id, name: draft.name.trim(), connection: draft.connection, surveyIds: [draft.surveyId], settings: { recipe: "people" as const, onChange: "replace" as const, steps: [], people: settingsOf(draft) } };
      const saved = mapping === undefined ? await client.createMapping(request) : await client.changeMapping(mapping.id, request);

      if (then === "test") {
        await client.testMapping(saved.id);
      } else if (then === "run") {
        await client.runMapping(saved.id);
      }

      onSaved(saved);
    } catch (failure) {
      const fields = failure instanceof ApiError ? Object.keys(failure.problem.errors ?? {}) : [];
      // What the server finds wrong with the form is said here; anything else in a toast (W71).
      if (fields.length > 0) {
        setError(fields.includes("surveyIds") ? "errPeopleSurvey" : "errPeopleColumns");
      } else {
        fail(t("mappingNotSaved"), failure, { reasons: { "mappings-too-many": t("tooManyMappings") } });
      }
    } finally {
      setBusy(false);
    }
  };

  const column = (label: string, value: string, change: (value: string) => void, optional: boolean, hint?: string) => (
    <div className="people-line">
      <label className="people-line">
        <span className="people-line__k">{label}</span>
        <select className="designer-input" value={value} onChange={(event) => change(event.target.value)}>
          <option value={none}>{optional ? t("peopleNone") : t("peopleChoose")}</option>
          {columns.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {hint !== undefined && <span className="people-hint">{hint}</span>}
    </div>
  );
  // Columns that say who someone is do not travel again as fields.
  const who = new Set([draft.externalId, draft.firstName, draft.lastName, draft.email, draft.language, draft.token].filter((name) => name !== none));

  return (
    <section className="fd-card people" aria-label={title}>
      <form
        aria-label={title}
        onSubmit={(event) => {
          event.preventDefault();
          void save("save");
        }}
      >
        <div className="fd-card__head">
          <h2 className="fd-card__title">{title}</h2>
        </div>
        <label className="people-line">
          <span className="people-line__k">{t("mappingName")}</span>
          <input className="designer-input people-name" value={draft.name} onChange={(event) => set({ name: event.target.value })} />
        </label>

        <fieldset className="people-step">
          <legend>{t("peopleFrom")}</legend>
          <div className="people-line">
            <label className="people-line">
              <span className="people-line__k">{t("peopleDatabase")}</span>
              <select className="designer-input" value={draft.connection} onChange={(event) => set({ connection: event.target.value, table: "", where: [], externalId: none, fields: {} })}>
                {reachable.map((connection) => (
                  <option key={connection.name} value={connection.name}>
                    {connection.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="people-line">
              <span className="people-line__k people-line__k--auto">{t("peopleTable")}</span>
              <select className="designer-input" value={draft.table} onChange={(event) => set({ table: event.target.value, where: [], externalId: none, firstName: none, lastName: none, email: none, language: none, token: none, fields: {} })}>
                <option value="">{t("peopleChoose")}</option>
                {tables.map((table) => (
                  <option key={table.name} value={table.name}>
                    {table.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="people-hint">{t("peopleTableHint")}</p>
        </fieldset>

        <fieldset className="people-step">
          <legend>{t("peopleWhich")}</legend>
          {draft.where.map((condition, index) => {
            const number = String(index + 1);
            const change = (next: Partial<Condition>) => set({ where: draft.where.map((old, at) => (at === index ? { ...old, ...next } : old)) });

            return (
              <div key={index} className="people-line people-condition">
                <select className="designer-input" aria-label={t("peopleConditionColumn", { number })} value={condition.column} onChange={(event) => change({ column: event.target.value })}>
                  <option value="">{t("peopleChoose")}</option>
                  {columns.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <span>{t("peopleIs")}</span>
                <input className="designer-input" aria-label={t("peopleConditionValues", { number })} value={condition.values} onChange={(event) => change({ values: event.target.value })} />
                <button type="button" className="designer-button people-remove" aria-label={t("peopleConditionRemove", { number })} onClick={() => set({ where: draft.where.filter((_, at) => at !== index) })}>
                  ×
                </button>
                {index === draft.where.length - 1 && <span className="people-hint">{t("peopleValuesHint")}</span>}
              </div>
            );
          })}
          <button type="button" className="designer-button" disabled={columns.length === 0} onClick={() => set({ where: [...draft.where, { column: "", values: "" }] })}>
            {t("peopleCondition")}
          </button>
          <p className="people-hint">{t("peopleWhichHint")}</p>
        </fieldset>

        <fieldset className="people-step">
          <legend>{t("peopleInto")}</legend>
          <select className="designer-input" aria-label={t("peopleSurvey")} value={draft.surveyId} onChange={(event) => set({ surveyId: event.target.value })}>
            <option value="">{t("peopleChoose")}</option>
            {surveys.map((survey) => (
              <option key={survey.id} value={survey.id}>
                {survey.title}
              </option>
            ))}
          </select>
        </fieldset>

        <fieldset className="people-step">
          <legend>{t("peopleWho")}</legend>
          {column(t("peopleExternalId"), draft.externalId, (value) => set({ externalId: value }), false, t("peopleExternalIdHint"))}
          <div className="people-line">
            {column(t("peopleFirstName"), draft.firstName, (value) => set({ firstName: value }), true)}
            {column(t("peopleLastName"), draft.lastName, (value) => set({ lastName: value }), true)}
          </div>
          {column(t("peopleEmail"), draft.email, (value) => set({ email: value }), true, t("peopleEmailHint"))}
          <details className="fd-more people-more">
            <summary>{t("peopleMore")}</summary>
            <div className="people-line">
              {column(t("peopleLanguage"), draft.language, (value) => set({ language: value }), true)}
              {column(t("peopleToken"), draft.token, (value) => set({ token: value }), true)}
            </div>
          </details>
        </fieldset>

        <fieldset className="people-step">
          <legend>{t("peopleFields")}</legend>
          <p className="people-hint">{t("peopleFieldsHint")}</p>
          <div className="people-fields">
            {columns
              .filter((name) => !who.has(name) || name in draft.fields)
              .map((name) => {
                const chosen = name in draft.fields;

                return (
                  <div key={name} className="people-fields__row">
                    <label>
                      <input
                        type="checkbox"
                        checked={chosen}
                        onChange={() =>
                          set({ fields: chosen ? Object.fromEntries(Object.entries(draft.fields).filter(([key]) => key !== name)) : { ...draft.fields, [name]: name } })
                        }
                      />{" "}
                      <code className="people-column">{name}</code>
                    </label>
                    {chosen && (
                      <>
                        <span aria-hidden="true">→</span>
                        <input className="designer-input" aria-label={t("peopleFieldName", { column: name })} value={draft.fields[name]} onChange={(event) => set({ fields: { ...draft.fields, [name]: event.target.value } })} />
                      </>
                    )}
                  </div>
                );
              })}
          </div>
        </fieldset>

        <fieldset className="people-step">
          <legend>{t("peopleInvitations")}</legend>
          <span className="fd-seg" role="group" aria-label={t("peopleInvitations")}>
            <button type="button" aria-pressed={!draft.send} onClick={() => set({ send: false })}>
              {t("peopleLinksOnly")}
            </button>
            <button type="button" aria-pressed={draft.send} onClick={() => set({ send: true })}>
              {t("peopleSendEmails")}
            </button>
          </span>
        </fieldset>

        <fieldset className="people-step">
          <legend>{t("peopleWhen")}</legend>
          <div className="people-line">
            <span className="fd-seg" role="group" aria-label={t("peopleWhen")}>
              {(
                [
                  ["manual", t("peopleManual")],
                  ["hourly", t("peopleHourly")],
                  ["daily", t("peopleDaily")],
                ] as const
              ).map(([schedule, text]) => (
                <button key={schedule} type="button" aria-pressed={draft.schedule === schedule} onClick={() => set({ schedule })}>
                  {text}
                </button>
              ))}
            </span>
            {draft.schedule === "daily" && <input type="time" className="designer-input people-time" aria-label={t("peopleAt")} value={draft.at} onChange={(event) => set({ at: event.target.value })} />}
          </div>
        </fieldset>

        {error !== null && (
          <p role="alert" className="designer-error">
            {t(error)}
          </p>
        )}
        <div className="fd-actions">
          <button type="submit" className="designer-button designer-button--primary" disabled={busy}>
            {t("save")}
          </button>
          <button type="button" className="designer-button" disabled={busy} onClick={() => void save("test")}>
            {t("peopleTest")}
          </button>
          <button type="button" className="designer-button" disabled={busy} onClick={() => void save("run")}>
            {t("peopleRunNow")}
          </button>
          <button type="button" className="designer-button" onClick={onCancel}>
            {t("cancel")}
          </button>
        </div>
        <p className="people-callout">{t("peopleLinksNote")}</p>
      </form>
      {confirming !== null && (
        <ConfirmDialog
          title={t("peopleEveryRowTitle")}
          text={t("peopleEveryRowText", { table: draft.table })}
          confirm={t("peopleEveryRow")}
          cancel={t("cancel")}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            const then = confirming;
            setConfirming(null);
            void save(then, true);
          }}
        />
      )}
    </section>
  );
}

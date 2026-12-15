// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type BridgeColumnMap, type BridgeItem, type BridgeMappingItem, type BridgePreview, type BridgeSettings, type BridgesClient, type BridgeStep, type BridgeStepKind, type BridgeTable } from "@askwerk/app-client";
import type { Locale, Translate } from "@askwerk/schema";
import { ComboBox } from "@askwerk/ui";
import { useEffect, useId, useMemo, useState } from "react";
import type { BridgeMessageKey } from "./bridgeMessages";
import { useFailure } from "../shell/failure";
import { answerSources, columnsFor, databaseKinds, generatedKey, newStep, responseSources, sourceOptions, stepKinds, type SourceOption } from "./bridgeSteps";

type T = Translate<BridgeMessageKey>;
type SurveyOption = { id: string; title: string };
type Draft = { name: string; connection: string; surveyIds: string[]; settings: BridgeSettings };

const kindTitle: Record<BridgeStepKind, BridgeMessageKey> = {
  find: "kind.find",
  create: "kind.create",
  update: "kind.update",
  "each-answer": "kind.each-answer",
  translate: "kind.translate",
  copy: "kind.copy",
  file: "kind.file",
  sql: "kind.sql",
};

/** A step's heading: its own title, or its kind with its name, e.g. "Find: person". */
export function stepTitle(t: T, step: BridgeStep): string {
  return step.title?.trim() || t("stepTitle", { kind: t(kindTitle[step.kind]), name: step.name });
}

/**
 * The mapping editor (w48b-builder, W51 AWK-107): steps on the left, what a real response would write on the right.
 * Each change shows at once; columns come from the bridge's report, so only fitting ones are offered, and a required
 * column left empty is flagged before anything runs.
 */
export function MappingEditor({
  t,
  locale,
  client,
  bridge,
  connection,
  start,
  mapping,
  surveys,
  onSaved,
  onCancel,
}: {
  t: T;
  locale: Locale;
  client: BridgesClient;
  bridge: BridgeItem;
  connection: string;
  /** A new mapping's start: its steps and what version 1 says about itself. */
  start?: { settings: BridgeSettings; note: string } | undefined;
  mapping?: BridgeMappingItem | undefined;
  surveys: SurveyOption[];
  onSaved: (mapping: BridgeMappingItem) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<Draft>(() => ({
    name: mapping?.name ?? "",
    connection: mapping?.connection || connection,
    surveyIds: mapping?.surveys.map((survey) => survey.id) ?? [],
    settings: mapping?.settings ?? start?.settings ?? { recipe: "own", steps: [], onChange: "replace" },
  }));
  const [open, setOpen] = useState<number | null>(mapping === undefined ? 0 : null);
  const [settingsOpen, setSettingsOpen] = useState(mapping === undefined);
  const [adding, setAdding] = useState(false);
  const [preview, setPreview] = useState<BridgePreview | null>(null);
  const [skip, setSkip] = useState(0);
  const [errors, setErrors] = useState<BridgeMessageKey[]>([]);
  const { fail } = useFailure();
  const [busy, setBusy] = useState(false);
  const [testNote, setTestNote] = useState(false);
  const dates = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }), [locale]);
  const tables = useMemo(() => bridge.connections.find((candidate) => candidate.name === draft.connection)?.tables ?? [], [bridge, draft.connection]);
  const previewSurvey = draft.surveyIds[0] ?? null;
  const steps = draft.settings.steps;
  const usesDatabase = steps.some((step) => databaseKinds.includes(step.kind));

  useEffect(() => {
    if (previewSurvey === null) {
      setPreview(null);

      return undefined;
    }

    const timer = setTimeout(() => {
      client.preview({ bridgeId: bridge.id, connection: draft.connection, settings: draft.settings, surveyId: previewSurvey, skip }).then(setPreview, () => setPreview(null));
    }, 250);

    return () => clearTimeout(timer);
  }, [client, bridge.id, draft.connection, draft.settings, previewSurvey, skip]);

  const setSteps = (next: BridgeStep[]) => setDraft((old) => ({ ...old, settings: { ...old.settings, steps: next } }));
  const setStep = (index: number, step: BridgeStep) => setSteps(steps.map((old, at) => (at === index ? step : old)));

  const save = async (): Promise<BridgeMappingItem | null> => {
    const name = draft.name.trim() || t("mappingNamePlaceholder");

    if (draft.surveyIds.length === 0) {
      setErrors(["errSurveys"]);
      setSettingsOpen(true);

      return null;
    }

    setErrors([]);
    setBusy(true);

    try {
      const request = { bridgeId: bridge.id, name, connection: usesDatabase ? draft.connection : draft.connection || "", settings: draft.settings, surveyIds: draft.surveyIds, note: mapping === undefined ? (start?.note ?? null) : null };

      return mapping === undefined ? await client.createMapping(request) : await client.changeMapping(mapping.id, request);
    } catch (failure) {
      const fields = failure instanceof ApiError ? Object.keys(failure.problem.errors ?? {}) : [];
      // What the server finds wrong with the settings is said here; anything else in a toast (W71).
      if (fields.length > 0) {
        setErrors([fields.includes("surveyIds") ? "errSurveys" : fields.includes("connection") ? "errConnection" : fields.includes("name") ? "errName" : "errSteps"]);
      } else {
        fail(t("mappingNotSaved"), failure, { reasons: { "mappings-too-many": t("tooManyMappings") } });
      }

      return null;
    } finally {
      setBusy(false);
    }
  };

  const problems = preview?.problems ?? [];
  const title = mapping?.name ?? (draft.name.trim() || t("mappingNamePlaceholder"));
  const surveyTitle = (surveyId: string) => surveys.find((candidate) => candidate.id === surveyId)?.title ?? mapping?.surveys.find((candidate) => candidate.id === surveyId)?.title ?? surveyId;

  return (
    <div className="bridge-editor">
      <div className="bridge-editor__bar">
        <p className="bridge-editor__path">
          {t("crumbConnections")} › {bridge.name} › <b>{title}</b> <span className={`fd-pill ${bridge.running ? "fd-pill--ok" : "fd-pill--failed"}`}>{bridge.running ? t("running") : t("notSeen")}</span>
        </p>
        <div className="fd-actions">
          {mapping !== undefined && (
            <button
              type="button"
              className="designer-button"
              disabled={busy}
              onClick={() =>
                void client.testMapping(mapping.id).then(
                  () => setTestNote(true),
                  (caught: unknown) => fail(t("testNotStarted"), caught),
                )
              }
            >
              {t("testLast")}
            </button>
          )}
          <button type="button" className="designer-button" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button
            type="button"
            className="designer-button designer-button--primary"
            disabled={busy}
            onClick={() =>
              void save().then((saved) => {
                saved !== null && onSaved(saved);
              })
            }
          >
            {busy ? t("saving") : t("saveVersion", { version: String((mapping?.version ?? 0) + 1) })}
          </button>
        </div>
      </div>
      {testNote && <p className="fd-form__note">{t("testWaiting")}</p>}
      {errors.map((error) => (
        <p key={error} role="alert" className="designer-error">
          {t(error)}
        </p>
      ))}
      <div className="bridge-editor__split">
        <div className="bridge-editor__steps">
          <section className="bridge-editor__settings" aria-label={t("mappingSettings")}>
            <div className="fd-card__head">
              <p className="bridge-editor__surveys">
                <b>
                  {t("surveys")}: {draft.surveyIds.length === 0 ? "—" : draft.surveyIds.map(surveyTitle).join(", ")}
                </b>
              </p>
              <button type="button" className="designer-button" aria-expanded={settingsOpen} onClick={() => setSettingsOpen((old) => !old)}>
                {t("change")}
              </button>
            </div>
            {settingsOpen && (
              <div className="fd-card bridge-editor__fields">
                <label className="fd-field">
                  <span className="fd-form__label">{t("mappingName")}</span>
                  <input className="designer-input" value={draft.name} placeholder={t("mappingNamePlaceholder")} onChange={(event) => setDraft((old) => ({ ...old, name: event.target.value }))} />
                </label>
                <div className="fd-form__group">
                  <span className="fd-form__label" id={`${id}-surveys`}>
                    {t("surveys")}
                  </span>
                  <span className="bridge-chips">
                    {draft.surveyIds.map((surveyId) => (
                      <span key={surveyId} className="bridge-chip bridge-chip--survey">
                        {surveyTitle(surveyId)}
                        <button type="button" aria-label={t("removeSurvey", { survey: surveyTitle(surveyId) })} onClick={() => setDraft((old) => ({ ...old, surveyIds: old.surveyIds.filter((other) => other !== surveyId) }))}>
                          ×
                        </button>
                      </span>
                    ))}
                  </span>
                  <ComboBox
                    labelledBy={`${id}-surveys`}
                    options={surveys.filter((survey) => !draft.surveyIds.includes(survey.id)).map((survey) => ({ value: survey.id, label: survey.title }))}
                    value={null}
                    onChange={(value) => value !== null && setDraft((old) => ({ ...old, surveyIds: [...old.surveyIds, value] }))}
                    invalid={errors.includes("errSurveys")}
                    texts={{ choose: t("addSurvey"), search: t("surveys"), results: (shown) => String(shown), noResults: "" }}
                  />
                </div>
                {bridge.connections.length > 1 && (
                  <label className="fd-field">
                    <span className="fd-form__label">{t("connection")}</span>
                    <select className="designer-input" value={draft.connection} onChange={(event) => setDraft((old) => ({ ...old, connection: event.target.value }))}>
                      {bridge.connections.map((candidate) => (
                        <option key={candidate.name} value={candidate.name}>
                          {candidate.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="fd-field">
                  <span className="fd-form__label">{t("onChange")}</span>
                  <select className="designer-input" value={draft.settings.onChange} onChange={(event) => setDraft((old) => ({ ...old, settings: { ...old.settings, onChange: event.target.value as "replace" | "once" } }))}>
                    <option value="replace">{t("onChangeReplace")}</option>
                    <option value="once">{t("onChangeOnce")}</option>
                  </select>
                </label>
              </div>
            )}
          </section>

          {steps.map((step, index) => (
            <StepCard
              key={index}
              t={t}
              step={step}
              index={index}
              steps={steps}
              tables={tables}
              bridge={bridge}
              questions={preview?.questions ?? []}
              fields={preview?.fields ?? []}
              problems={problems.filter((problem) => problem.field === step.name || problem.field.startsWith(`${step.name}.`))}
              unmapped={preview?.unmapped[step.name] ?? []}
              open={open === index}
              onOpen={() => setOpen(open === index ? null : index)}
              onChange={(next) => setStep(index, next)}
              onRemove={() => {
                setSteps(steps.filter((_, at) => at !== index));
                setOpen(null);
              }}
              onMove={(by) => {
                const next = [...steps];
                const [moved] = next.splice(index, 1);
                next.splice(index + by, 0, moved!);
                setSteps(next);
                setOpen(index + by);
              }}
            />
          ))}

          <div className="bridge-add">
            <button type="button" className="designer-button" aria-expanded={adding} onClick={() => setAdding((old) => !old)}>
              {t("addStep")}
            </button>
            {adding && (
              <ul className="bridge-add__menu" aria-label={t("addStep")}>
                {stepKinds.map((kind) => (
                  <li key={kind}>
                    <button
                      type="button"
                      className={kind === "sql" ? "bridge-add__kind bridge-add__kind--local" : "bridge-add__kind"}
                      onClick={() => {
                        setSteps([...steps, newStep(kind, steps, bridge.folders)]);
                        setOpen(steps.length);
                        setAdding(false);
                      }}
                    >
                      <b>{t(kindTitle[kind])}</b>
                      <span>{t(`kindHint.${kind}` as BridgeMessageKey)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <PreviewCard t={t} preview={preview} steps={steps} dates={dates} skip={skip} onSkip={setSkip} chosen={previewSurvey !== null} onMap={(index) => setOpen(index)} />
      </div>
    </div>
  );
}

/** One step: its heading and a one-line summary; open, everything it does. */
function StepCard({
  t,
  step,
  index,
  steps,
  tables,
  bridge,
  questions,
  fields,
  problems,
  unmapped,
  open,
  onOpen,
  onChange,
  onRemove,
  onMove,
}: {
  t: T;
  step: BridgeStep;
  index: number;
  steps: readonly BridgeStep[];
  tables: readonly BridgeTable[];
  bridge: BridgeItem;
  questions: readonly string[];
  fields: readonly string[];
  problems: BridgePreview["problems"];
  unmapped: readonly string[];
  open: boolean;
  onOpen: () => void;
  onChange: (step: BridgeStep) => void;
  onRemove: () => void;
  onMove: (by: number) => void;
}) {
  const title = stepTitle(t, step);
  const sources = sourceOptions(steps, index, tables, questions, fields);
  const label = (from: string) => sourceLabel(t, sources, from);
  const pill = problems.length > 0 ? { css: "fd-pill--warning", text: t("toFix", { count: String(problems.length) }) } : unmapped.length > 0 ? { css: "fd-pill--warning", text: t("notMapped", { count: String(unmapped.length) }) } : { css: "fd-pill--ok", text: t("ready") };

  return (
    <section className={open ? "fd-card bridge-step bridge-step--open" : "fd-card bridge-step"} aria-label={`${index + 1} ${title}`}>
      <div className="fd-card__head">
        <h3 className="bridge-step__title">
          <button type="button" className="bridge-step__toggle" aria-expanded={open} onClick={onOpen}>
            <span className="bridge-step__n">{index + 1}</span> {title}
          </button>
        </h3>
        <span className={`fd-pill ${pill.css}`}>{pill.text}</span>
      </div>
      <p className="bridge-step__summary">{summary(t, step, label)}</p>
      {open && (
        <div className="bridge-step__body">
          <StepFields t={t} step={step} index={index} steps={steps} tables={tables} bridge={bridge} questions={questions} sources={sources} onChange={onChange} />
          {problems.map((problem) => (
            <p key={problem.field + problem.code} className="designer-error">
              {t(`problem.${problem.code}` as BridgeMessageKey, { field: problem.field.startsWith(`${step.name}.`) ? problem.field.slice(step.name.length + 1) : problem.field })}
            </p>
          ))}
          <div className="fd-actions">
            <button type="button" className="designer-button" disabled={index === 0} onClick={() => onMove(-1)}>
              {t("moveUp")}
            </button>
            <button type="button" className="designer-button" disabled={index === steps.length - 1} onClick={() => onMove(1)}>
              {t("moveDown")}
            </button>
            <button type="button" className="designer-button" onClick={onRemove}>
              {t("removeStep")}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function sourceLabel(t: T, sources: readonly SourceOption[], from: string, text?: string | null): string {
  if (from === "fixed") return text === undefined ? t("source.fixed") : `"${text ?? ""}"`;
  if (from.startsWith("question:")) return t("questionSource", { code: from.slice("question:".length) });
  if (from.startsWith("field:")) return t("fieldSource", { name: from.slice("field:".length) });

  const option = sources.find((candidate) => candidate.value === from);

  if (option?.group === "steps") return option.column === undefined ? t("stepValue", { n: String(option.step) }) : t("stepColumn", { n: String(option.step), column: option.column });
  if (from.startsWith("step:")) return from.slice("step:".length);

  return t(`source.${from}` as BridgeMessageKey);
}

/** The one line a closed step shows: where it writes, by what, and what it does when something is missing. */
function summary(t: T, step: BridgeStep, label: (from: string) => string): string {
  const columns = (list: readonly BridgeColumnMap[] | null | undefined) => (list ?? []).map((column) => `${column.column} = ${column.from === "fixed" ? `"${column.text ?? ""}"` : label(column.from)}`).join(", ");

  switch (step.kind) {
    case "find":
      return t("summaryFind", { table: step.table || "…", where: columns(step.where) || "…", missing: t(`missing.${step.missing ?? "skip"}` as BridgeMessageKey) });
    case "create":
    case "copy":
      return t("summaryCreate", { table: step.table || "…", count: String(step.columns?.length ?? 0) });
    case "update":
      return t("summaryUpdate", { of: step.of || "…", count: String(step.columns?.length ?? 0) });
    case "each-answer":
      return t("summaryEach", { table: step.table || "…", per: t(step.per === "question" ? "perQuestion" : "perVariable") }) + (step.questions?.length ? ` · ${t(`others.${step.others ?? "write"}` as BridgeMessageKey)}` : "");
    case "translate":
      return `${label(step.of ?? "")}: ${(step.values ?? []).map((pair) => `${pair.from} → ${pair.to}`).join(", ")}`;
    case "file":
      return `${step.fileName ?? ""} · ${(step.format ?? "csv").toUpperCase()} · ${step.folder || "…"}`;
    case "sql":
      return (step.sql ?? "").slice(0, 80) || "…";
  }
}

/** The fields of a step, by its kind. */
function StepFields({ t, step, index, steps, tables, bridge, questions, sources, onChange }: { t: T; step: BridgeStep; index: number; steps: readonly BridgeStep[]; tables: readonly BridgeTable[]; bridge: BridgeItem; questions: readonly string[]; sources: readonly SourceOption[]; onChange: (step: BridgeStep) => void }) {
  const earlier = steps.slice(0, index);
  const table = tables.find((candidate) => candidate.name === step.table);
  const set = (patch: Partial<BridgeStep>) => onChange({ ...step, ...patch });
  const chooseTable = (name: string) => {
    const chosen = tables.find((candidate) => candidate.name === name);
    set({ table: name, columns: step.kind === "find" ? [] : columnsFor(step, chosen, earlier, questions), key: step.kind === "find" ? (generatedKey(chosen) ?? chosen?.columns[0]?.name ?? null) : step.kind === "each-answer" ? null : generatedKey(chosen), ...(step.kind === "find" ? { where: [] } : {}) });
  };

  const nameField = (
    <label className="fd-field">
      <span className="fd-form__label">{t("stepName")}</span>
      <input className="designer-input" value={step.name} spellCheck={false} onChange={(event) => set({ name: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_") })} />
    </label>
  );

  const tableField = (
    <label className="fd-field">
      <span className="fd-form__label">{t("table")}</span>
      <select className="designer-input" value={step.table ?? ""} onChange={(event) => chooseTable(event.target.value)}>
        <option value="">{t("chooseTable")}</option>
        {tables.map((candidate) => (
          <option key={candidate.name} value={candidate.name}>
            {candidate.name}
          </option>
        ))}
      </select>
    </label>
  );

  const keyField = (generatedOnly: boolean, labelKey: BridgeMessageKey) =>
    table !== undefined && (
      <label className="fd-field">
        <span className="fd-form__label">{t(labelKey)}</span>
        <select className="designer-input" value={step.key ?? ""} onChange={(event) => set({ key: event.target.value === "" ? null : event.target.value })}>
          <option value="">—</option>
          {table.columns
            .filter((column) => !generatedOnly || column.generated)
            .map((column) => (
              <option key={column.name} value={column.name}>
                {column.name}
              </option>
            ))}
        </select>
      </label>
    );

  switch (step.kind) {
    case "find":
      return (
        <div className="bridge-fields">
          {nameField}
          {tableField}
          {table !== undefined && (
            <>
              <FreeColumns t={t} legend={t("lookUpBy")} columns={step.where ?? []} names={table.columns.map((column) => column.name)} sources={sources} onChange={(where) => set({ where })} />
              {keyField(false, "findKey")}
              <label className="fd-field">
                <span className="fd-form__label">{t("missingLabel")}</span>
                <select className="designer-input" value={step.missing ?? "skip"} onChange={(event) => set({ missing: event.target.value as NonNullable<BridgeStep["missing"]> })}>
                  {(["skip", "stop", "continue", "create"] as const).map((missing) => (
                    <option key={missing} value={missing}>
                      {t(`missing.${missing}` as BridgeMessageKey)}
                    </option>
                  ))}
                </select>
              </label>
              {step.missing === "create" && <ColumnMapper t={t} title={t("createdWith")} table={table} columns={step.columns ?? []} sources={sources} skip={(step.where ?? []).map((column) => column.column)} onChange={(columns) => set({ columns })} />}
            </>
          )}
        </div>
      );

    case "create":
    case "copy": {
      const of = earlier.find((candidate) => candidate.name === step.of);

      return (
        <div className="bridge-fields">
          {nameField}
          {step.kind === "copy" && (
            <label className="fd-field">
              <span className="fd-form__label">{t("copyFrom")}</span>
              <select
                className="designer-input"
                value={step.of ?? ""}
                onChange={(event) => {
                  const source = earlier.find((candidate) => candidate.name === event.target.value);
                  const fromTable = tables.find((candidate) => candidate.name === source?.table);
                  // Columns of the same name come over from the earlier step's row.
                  const same = (table?.columns ?? []).filter((column) => !column.generated && (fromTable?.columns ?? []).some((other) => other.name.toLowerCase() === column.name.toLowerCase()));
                  set({ of: event.target.value, columns: source === undefined ? (step.columns ?? null) : same.map((column) => ({ column: column.name, from: `step:${source.name}.${column.name}` })) });
                }}
              >
                <option value="">—</option>
                {earlier
                  .filter((candidate) => candidate.kind === "find" || candidate.kind === "create" || candidate.kind === "copy")
                  .map((candidate) => (
                    <option key={candidate.name} value={candidate.name}>
                      {stepTitle(t, candidate)}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {tableField}
          {keyField(true, "newKey_label")}
          {table !== undefined && <ColumnMapper t={t} title={t("columnsTitle", { table: table.name })} table={table} columns={step.columns ?? []} sources={sources} onChange={(columns) => set({ columns })} note={of === undefined ? undefined : t("copyNote", { step: stepTitle(t, of) })} />}
        </div>
      );
    }

    case "update": {
      const found = earlier.find((candidate) => candidate.name === step.of);
      const foundTable = tables.find((candidate) => candidate.name === found?.table);

      return (
        <div className="bridge-fields">
          {nameField}
          <label className="fd-field">
            <span className="fd-form__label">{t("updateOf")}</span>
            <select className="designer-input" value={step.of ?? ""} onChange={(event) => set({ of: event.target.value, columns: [] })}>
              <option value="">—</option>
              {earlier
                .filter((candidate) => candidate.kind === "find")
                .map((candidate) => (
                  <option key={candidate.name} value={candidate.name}>
                    {stepTitle(t, candidate)}
                  </option>
                ))}
            </select>
          </label>
          {foundTable !== undefined && <ColumnMapper t={t} title={t("updateColumns")} table={foundTable} columns={step.columns ?? []} sources={sources} optional onChange={(columns) => set({ columns })} />}
        </div>
      );
    }

    case "each-answer": {
      const mapped = step.questions ?? [];

      return (
        <div className="bridge-fields">
          {nameField}
          {tableField}
          <label className="fd-field">
            <span className="fd-form__label">{t("perLabel")}</span>
            <select className="designer-input" value={step.per ?? "variable"} onChange={(event) => set({ per: event.target.value })}>
              <option value="variable">{t("perVariable")}</option>
              <option value="question">{t("perQuestion")}</option>
            </select>
          </label>
          {table !== undefined && <ColumnMapper t={t} title={t("columnsTitle", { table: table.name })} table={table} columns={step.columns ?? []} sources={sources} onChange={(columns) => set({ columns })} />}
          <fieldset className="fd-form__group bridge-questions">
            <legend className="fd-form__label">{t("questionsLabel")}</legend>
            <label className="fd-check">
              <input type="checkbox" checked={mapped.length > 0} onChange={(event) => set({ questions: event.target.checked ? questions.map((question) => ({ question, code: "" })) : [], others: event.target.checked ? (step.others ?? "text") : null })} />
              {t("questionsMap")}
            </label>
            {mapped.length > 0 && (
              <>
                {questions.map((question) => {
                  const line = mapped.find((candidate) => candidate.question === question);

                  return (
                    <div key={question} className="bridge-question">
                      <label className="fd-check">
                        <input type="checkbox" checked={line !== undefined} onChange={(event) => set({ questions: event.target.checked ? [...mapped, { question, code: "" }] : mapped.filter((candidate) => candidate.question !== question) })} />
                        <code>{question}</code>
                      </label>
                      {line !== undefined && (
                        <input
                          className="designer-input"
                          aria-label={t("questionCode", { question })}
                          placeholder={question}
                          value={line.code}
                          onChange={(event) => set({ questions: mapped.map((candidate) => (candidate.question === question ? { question, code: event.target.value } : candidate)) })}
                        />
                      )}
                    </div>
                  );
                })}
                <label className="fd-field">
                  <span className="fd-form__label">{t("othersLabel")}</span>
                  <select className="designer-input" value={step.others ?? "text"} onChange={(event) => set({ others: event.target.value as NonNullable<BridgeStep["others"]> })}>
                    {(["text", "write", "skip"] as const).map((others) => (
                      <option key={others} value={others}>
                        {t(`others.${others}` as BridgeMessageKey)}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </fieldset>
        </div>
      );
    }

    case "translate":
      return (
        <div className="bridge-fields">
          {nameField}
          <label className="fd-field">
            <span className="fd-form__label">{t("translateOf")}</span>
            <select className="designer-input" value={step.of ?? ""} onChange={(event) => set({ of: event.target.value })}>
              {[...responseSources, ...answerSources].map((source) => (
                <option key={source} value={source}>
                  {t(`source.${source}` as BridgeMessageKey)}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="fd-form__group">
            <legend className="fd-form__label">{t("valueTable")}</legend>
            {(step.values ?? []).map((pair, at) => (
              <div key={at} className="bridge-pair">
                <input className="designer-input" aria-label={t("translateFrom", { n: String(at + 1) })} value={pair.from} onChange={(event) => set({ values: (step.values ?? []).map((old, i) => (i === at ? { ...old, from: event.target.value } : old)) })} />
                <span aria-hidden="true">→</span>
                <input className="designer-input" aria-label={t("translateTo", { n: String(at + 1) })} value={pair.to} onChange={(event) => set({ values: (step.values ?? []).map((old, i) => (i === at ? { ...old, to: event.target.value } : old)) })} />
                <button type="button" className="designer-button" aria-label={t("removeLine", { n: String(at + 1) })} onClick={() => set({ values: (step.values ?? []).filter((_, i) => i !== at) })}>
                  ×
                </button>
              </div>
            ))}
            <button type="button" className="designer-button" onClick={() => set({ values: [...(step.values ?? []), { from: "", to: "" }] })}>
              {t("addLine")}
            </button>
          </fieldset>
          <label className="fd-field">
            <span className="fd-form__label">{t("otherwiseLabel")}</span>
            <select className="designer-input" value={step.otherwise ?? "keep"} onChange={(event) => set({ otherwise: event.target.value as "keep" | "empty" })}>
              <option value="keep">{t("otherwiseKeep")}</option>
              <option value="empty">{t("otherwiseEmpty")}</option>
            </select>
          </label>
          <p className="fd-form__note">{t("translateNote", { name: step.name })}</p>
        </div>
      );

    case "file":
      return (
        <div className="bridge-fields">
          {nameField}
          <label className="fd-field">
            <span className="fd-form__label">{t("folder")}</span>
            <select className="designer-input" value={step.folder ?? ""} onChange={(event) => set({ folder: event.target.value })}>
              <option value="">—</option>
              {bridge.folders.map((folder) => (
                <option key={folder.name} value={folder.name}>
                  {folder.name} · {folder.kind === "sftp" ? "SFTP" : t("folderLocal")}
                </option>
              ))}
            </select>
          </label>
          {bridge.folders.length === 0 && <p className="fd-form__note">{t("noFolders")}</p>}
          <label className="fd-field">
            <span className="fd-form__label">{t("format")}</span>
            <select className="designer-input" value={step.format ?? "csv"} onChange={(event) => set({ format: event.target.value as "csv" | "xlsx", fileName: (step.fileName ?? "answers-{date}.csv").replace(/\.(csv|xlsx)$/i, `.${event.target.value}`) })}>
              <option value="csv">CSV</option>
              <option value="xlsx">Excel</option>
            </select>
          </label>
          <label className="fd-field">
            <span className="fd-form__label">{t("fileRows")}</span>
            <select className="designer-input" value={step.rows ?? "response"} onChange={(event) => set({ rows: event.target.value as "response" | "answer" })}>
              <option value="response">{t("fileRowsResponse")}</option>
              <option value="answer">{t("fileRowsAnswer")}</option>
            </select>
          </label>
          <label className="fd-field">
            <span className="fd-form__label">{t("filePer")}</span>
            <select
              className="designer-input"
              value={step.per ?? "day"}
              onChange={(event) => {
                const ending = `.${step.format ?? "csv"}`;
                const names: Record<string, string> = { response: `answer-{response.id}${ending}`, round: `answers-{date}-{time}${ending}`, day: `answers-{date}${ending}` };
                set({ per: event.target.value, fileName: names[event.target.value] ?? step.fileName ?? null });
              }}
            >
              <option value="response">{t("filePerResponse")}</option>
              <option value="round">{t("filePerRound")}</option>
              <option value="day">{t("filePerDay")}</option>
            </select>
          </label>
          <label className="fd-field">
            <span className="fd-form__label">{t("fileName")}</span>
            <input className="designer-input" value={step.fileName ?? ""} spellCheck={false} onChange={(event) => set({ fileName: event.target.value })} />
          </label>
          <FreeColumns t={t} legend={t("fileColumns")} columns={step.columns ?? []} sources={sources} onChange={(columns) => set({ columns })} />
        </div>
      );

    case "sql":
      return (
        <div className="bridge-fields">
          {nameField}
          {!bridge.customSql && <p className="fd-form__note bridge-locked">{t("sqlOff")}</p>}
          <label className="fd-field">
            <span className="fd-form__label">{t("sqlLabel")}</span>
            <textarea className="designer-input bridge-sql" rows={5} spellCheck={false} value={step.sql ?? ""} onChange={(event) => set({ sql: event.target.value })} />
          </label>
          <p className="fd-form__note">{t("sqlHelp")}</p>
          <label className="fd-field">
            <span className="fd-form__label">{t("sqlPer")}</span>
            <select className="designer-input" value={step.per ?? "response"} onChange={(event) => set({ per: event.target.value })}>
              <option value="response">{t("sqlPerResponse")}</option>
              <option value="answer">{t("sqlPerAnswer")}</option>
            </select>
          </label>
        </div>
      );
  }
}

/** A select of where a value comes from, grouped: the response, the answer, earlier steps, single questions. */
function SourceSelect({ t, value, sources, label, invalid = false, id, onChange }: { t: T; value: string; sources: readonly SourceOption[]; label?: string; invalid?: boolean; id?: string; onChange?: (value: string) => void }) {
  const groups: [SourceOption["group"], BridgeMessageKey][] = [
    ["response", "groupResponse"],
    ["fields", "groupFields"],
    ["answer", "groupAnswer"],
    ["steps", "groupSteps"],
    ["questions", "groupQuestions"],
  ];

  return (
    <select id={id} className="designer-input" value={value} aria-label={label} aria-invalid={invalid} onChange={(event) => onChange?.(event.target.value)}>
      <option value="">{t("notWritten")}</option>
      {groups.map(([group, title]) => {
        const options = sources.filter((source) => source.group === group);

        return (
          options.length > 0 && (
            <optgroup key={group} label={t(title)}>
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {sourceLabel(t, sources, option.value)}
                </option>
              ))}
            </optgroup>
          )
        );
      })}
      <option value="fixed">{t("source.fixed")}</option>
    </select>
  );
}

/** A table's columns ← where each value comes from; required ones flagged, the rest behind "Show". */
function ColumnMapper({ t, title, table, columns, sources, skip = [], optional = false, note, onChange }: { t: T; title: string; table: BridgeTable; columns: readonly BridgeColumnMap[]; sources: readonly SourceOption[]; skip?: readonly string[]; optional?: boolean; note?: string | undefined; onChange: (columns: BridgeColumnMap[]) => void }) {
  const id = useId();
  const [all, setAll] = useState(false);
  const writable = table.columns.filter((column) => !column.generated && !skip.includes(column.name));
  const shown = writable.filter((column) => all || (column.required && !optional) || columns.some((candidate) => candidate.column === column.name));
  const hidden = writable.length - shown.length;
  const required = writable.filter((column) => column.required && !optional);

  const setColumn = (column: string, from: string, text?: string | null) => {
    const others = columns.filter((candidate) => candidate.column !== column);
    const next: BridgeColumnMap[] = from === "" ? others : [...others, { column, from, ...(from === "fixed" ? { text: text ?? "" } : {}) }];
    const order = writable.map((candidate) => candidate.name);
    onChange(next.sort((a, b) => order.indexOf(a.column) - order.indexOf(b.column)));
  };

  return (
    <div className="fd-form__group">
      <span className="fd-form__label">{title}</span>
      <p className="fd-form__note">
        {required.length === 0 ? t("columnsNone") : required.every((column) => columns.some((candidate) => candidate.column === column.name)) ? t("columnsAllSet", { count: String(required.length) }) : t("columnsRequired", { count: String(required.length) })}
        {note === undefined ? "" : ` ${note}`}
      </p>
      <div className="bridge-columns" role="group" aria-label={title}>
        {shown.map((column) => {
          const mapped = columns.find((candidate) => candidate.column === column.name);
          const flagged = column.required && !optional && mapped === undefined;

          return (
            <div key={column.name} className={flagged ? "bridge-column bridge-column--flagged" : "bridge-column"}>
              <label className="bridge-column__name" htmlFor={`${id}-${column.name}`}>
                <code>{column.name}</code>
                {column.required && !optional && <small>{t("required")}</small>}
              </label>
              <span className="bridge-column__arrow" aria-hidden="true">
                ←
              </span>
              <span className="bridge-column__from">
                <SourceSelect t={t} id={`${id}-${column.name}`} value={mapped?.from ?? ""} sources={sources} invalid={flagged} onChange={(from) => setColumn(column.name, from, mapped?.text ?? "")} />
                {mapped?.from === "fixed" && <input className="designer-input" aria-label={`${column.name}: ${t("fixedText")}`} value={mapped.text ?? ""} onChange={(event) => setColumn(column.name, "fixed", event.target.value)} />}
              </span>
            </div>
          );
        })}
      </div>
      {hidden > 0 && (
        <button type="button" className="bridge-more" onClick={() => setAll(true)}>
          {t("moreColumns", { count: String(hidden) })}
        </button>
      )}
    </div>
  );
}

/** Columns named freely (a file's, a look-up's): name ← source, add and remove. */
function FreeColumns({ t, legend, columns, names, sources, onChange }: { t: T; legend: string; columns: readonly BridgeColumnMap[]; names?: readonly string[]; sources: readonly SourceOption[]; onChange: (columns: BridgeColumnMap[]) => void }) {
  const replace = (at: number, column: BridgeColumnMap) => onChange(columns.map((old, i) => (i === at ? column : old)));

  return (
    <fieldset className="fd-form__group">
      <legend className="fd-form__label">{legend}</legend>
      <div className="bridge-columns">
        {columns.map((column, at) => (
          <div key={at} className="bridge-column">
            {names === undefined ? (
              <input className="designer-input" aria-label={t("columnName", { n: String(at + 1) })} value={column.column} spellCheck={false} onChange={(event) => replace(at, { ...column, column: event.target.value })} />
            ) : (
              <select className="designer-input" aria-label={t("columnName", { n: String(at + 1) })} value={column.column} onChange={(event) => replace(at, { ...column, column: event.target.value })}>
                <option value="">—</option>
                {names.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            <span className="bridge-column__arrow" aria-hidden="true">
              {names === undefined ? "←" : "="}
            </span>
            <span className="bridge-column__from">
              <SourceSelect t={t} label={t("columnSource", { n: String(at + 1) })} value={column.from} sources={sources} onChange={(from) => replace(at, { column: column.column, from, ...(from === "fixed" ? { text: column.text ?? "" } : {}) })} />
              {column.from === "fixed" && <input className="designer-input" aria-label={`${column.column || at + 1}: ${t("fixedText")}`} value={column.text ?? ""} onChange={(event) => replace(at, { ...column, text: event.target.value })} />}
              <button type="button" className="designer-button" aria-label={t("removeLine", { n: String(at + 1) })} onClick={() => onChange(columns.filter((_, i) => i !== at))}>
                ×
              </button>
            </span>
          </div>
        ))}
      </div>
      <button type="button" className="designer-button" onClick={() => onChange([...columns, { column: names?.[0] ?? "", from: "response.id" }])}>
        {t("addColumn")}
      </button>
    </fieldset>
  );
}

/** What a real response would do, step by step; nothing is written (w48b-builder, right). */
function PreviewCard({ t, preview, steps, dates, skip, onSkip, chosen, onMap }: { t: T; preview: BridgePreview | null; steps: readonly BridgeStep[]; dates: Intl.DateTimeFormat; skip: number; onSkip: (skip: number) => void; chosen: boolean; onMap: (index: number) => void }) {
  const response = preview?.response ?? null;
  const person = response === null ? null : (response.externalId ?? response.email ?? response.id.slice(0, 8));
  const unmapped = Object.entries(preview?.unmapped ?? {}).filter(([, questions]) => questions.length > 0);

  return (
    <section className="fd-card bridge-preview" aria-label={person === null ? t("previewNone") : t("preview", { person })} aria-live="polite">
      <div className="fd-card__head">
        <div>
          <h2 className="fd-card__title">{person === null ? t("previewNone") : t("preview", { person })}</h2>
          {response !== null && <p className="fd-card__meta">{t("previewMeta", { id: `${response.id.slice(0, 8)}…`, when: response.completedAt === null ? "—" : dates.format(new Date(response.completedAt)) })}</p>}
        </div>
        {preview !== null && preview.completed > 1 && (
          <span className="fd-row">
            <button type="button" className="designer-button" aria-label={t("older")} disabled={skip + 1 >= preview.completed} onClick={() => onSkip(skip + 1)}>
              ‹
            </button>
            <button type="button" className="designer-button" aria-label={t("newer")} disabled={skip === 0} onClick={() => onSkip(skip - 1)}>
              ›
            </button>
          </span>
        )}
      </div>
      {!chosen && <p className="fd-form__note">{t("previewChoose")}</p>}
      {chosen && preview !== null && preview.response === null && <p className="fd-form__note">{t("previewEmpty")}</p>}
      {preview?.tables.map((table) => (
        <div key={`${table.step}-${table.kind}-${table.table}`} className="bridge-preview__table">
          <h3 className="bridge-preview__name">
            {table.kind === "find"
              ? t("previewFind", { table: table.table })
              : table.kind === "update"
                ? t("previewUpdate", { table: table.table })
                : table.kind === "sql"
                  ? t("previewSql", { step: table.step })
                  : table.kind === "file"
                    ? t("previewFile", { file: table.table, count: String(table.rows.length) })
                    : `${table.table} · ${table.rows.length === 1 ? t("newRow") : t("newRows", { count: String(table.rows.length) })}`}
          </h3>
          <div className="bridge-preview__scroll">
            <table className="fd__table">
              <thead>
                <tr>
                  {table.columns.map((column) => (
                    <th key={column} scope="col">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, at) => (
                  <tr key={at}>
                    {row.map((value, column) => (
                      <td key={column} className={value === "new" ? "bridge-preview__new" : value?.startsWith("→ ") ? "bridge-preview__ref" : undefined}>
                        {value === "new" ? t("newKey") : (value ?? "")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {unmapped.map(([name, questions]) => {
        const index = steps.findIndex((step) => step.name === name);
        const step = steps[index];

        return (
          <p key={name} className="bridge-preview__note">
            {t(step?.kind === "each-answer" ? `unmapped.${step.others ?? "write"}` : "unmapped.wide", { count: String(questions.length), questions: questions.join(", ") })}{" "}
            {index >= 0 && (
              <button type="button" className="bridge-more" onClick={() => onMap(index)}>
                {t("mapNow")}
              </button>
            )}
          </p>
        );
      })}
    </section>
  );
}


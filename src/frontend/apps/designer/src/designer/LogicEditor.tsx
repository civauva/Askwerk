// SPDX-License-Identifier: AGPL-3.0-only
// The logic editor (AWK-31, W19): conditions built from earlier questions and read back as sentences.
import type { PersonField } from "@askwerk/app-client";
import { isPersonField, personKey, personPrefix, type LogicCondition, type LogicGroup, type LogicOperator, type Page, type PageAfter, type Question, type SurveyDefinition } from "@askwerk/schema";
import { ComboBox } from "@askwerk/ui";
import { useId, useRef, useState } from "react";
import { FieldList, fieldItems, fieldName, PersonIcon, Popup, usePersonFields } from "./personFields";
import { allQuestionsOf, defaultCondition, pageCandidates, questionCandidates } from "./logicModel";
import { afterText, choicesOf, conditionsText, fieldOperatorKey, fieldOperators, isNumeric, operatorKey, operatorsFor } from "./logicText";
import { pageName } from "./Outline";
import type { RegionProps } from "./text";

type T = RegionProps["t"];

const comboTexts = (t: T, choose: string) => ({ choose, search: t("comboSearch"), results: (shown: number, total: number) => t("comboResults", { shown, total }), noResults: t("comboNoResults") });

/** Conditions joined by all or any, each built from a question, a condition and its answer (W19 A). */
function LogicBuilder({ t, state, group, candidates, onChange }: Pick<RegionProps, "t" | "state"> & { group: LogicGroup; candidates: readonly Question[]; onChange: (group: LogicGroup | null) => void }) {
  const id = useId();
  const { definition, language } = state;
  const update = (index: number, condition: LogicCondition) => onChange({ ...group, conditions: group.conditions.map((each, at) => (at === index ? condition : each)) });
  const fields = usePersonFields().fields;

  return (
    <div className="designer-logic">
      <span id={`${id}-match`} className="designer-visually-hidden">
        {t("logicMatch")}
      </span>
      <ComboBox
        labelledBy={`${id}-match`}
        options={[
          { value: "all", label: t("logicAll") },
          { value: "any", label: t("logicAny") },
        ]}
        value={group.match}
        onChange={(match) => onChange({ ...group, match: match as LogicGroup["match"] })}
        texts={comboTexts(t, t("logicMatch"))}
      />
      {group.conditions.map((condition, index) => (
        <ConditionRow
          key={index}
          t={t}
          definition={definition}
          language={language}
          number={index + 1}
          condition={condition}
          candidates={candidates}
          fields={fields}
          onChange={(next) => update(index, next)}
          onRemove={() => onChange(group.conditions.length === 1 ? null : { ...group, conditions: group.conditions.filter((_, at) => at !== index) })}
        />
      ))}
      <button type="button" className="designer-link-button" onClick={() => onChange({ ...group, conditions: [...group.conditions, firstCondition(candidates, fields)] })}>
        {t("logicAdd")}
      </button>
    </div>
  );
}

function ConditionRow({
  t,
  definition,
  language,
  number,
  condition,
  candidates,
  fields,
  onChange,
  onRemove,
}: {
  t: T;
  definition: SurveyDefinition;
  language: string;
  number: number;
  condition: LogicCondition;
  candidates: readonly Question[];
  fields: readonly PersonField[];
  onChange: (condition: LogicCondition) => void;
  onRemove: () => void;
}) {
  const id = useId();

  if (isPersonField(condition.question) || candidates.length === 0) {
    return <FieldConditionRow t={t} definition={definition} language={language} number={number} condition={condition} candidates={candidates} fields={fields} onChange={onChange} onRemove={onRemove} />;
  }

  const question = allQuestionsOf(definition).find((each) => each.id === condition.question) ?? candidates[0]!;
  const choices = choicesOf(t, question, language, definition);
  const multi = condition.op === "is-one-of" || condition.op === "includes-any" || condition.op === "includes-none";
  const single = !isNumeric(question) && (condition.op === "is" || condition.op === "is-not" || condition.op === "includes");
  const numbered = isNumeric(question) && condition.op !== "answered" && condition.op !== "not-answered";

  const setOp = (op: LogicOperator) => {
    const base = { question: question.id, op };

    if (op === "answered" || op === "not-answered") {
      onChange(base);
    } else if (isNumeric(question)) {
      const number = condition.number ?? defaultCondition(question).number ?? 0;
      onChange(op === "between" ? { ...base, number, to: condition.to ?? number } : { ...base, number });
    } else if (op === "is-one-of" || op === "includes-any" || op === "includes-none") {
      onChange({ ...base, values: condition.values ?? (condition.value !== undefined ? [condition.value] : []) });
    } else {
      onChange({ ...base, value: condition.value ?? choices[0]?.code ?? "" });
    }
  };

  return (
    <div className="designer-logic__row">
      <span id={`${id}-question`} className="designer-visually-hidden">
        {t("logicConditionQuestion", { number })}
      </span>
      {fields.length > 0 ? (
        <SubjectPicker t={t} labelledBy={`${id}-question`} value={question.id} label={question.variable} candidates={candidates} fields={fields} onPick={(subject) => onChange(subjectCondition(subject, candidates, fields))} />
      ) : (
        <ComboBox
          labelledBy={`${id}-question`}
          options={candidates.map((each) => ({ value: each.id, label: each.variable }))}
          value={question.id}
          onChange={(questionId) => onChange(defaultCondition(candidates.find((each) => each.id === questionId)!))}
          texts={comboTexts(t, t("logicConditionQuestion", { number }))}
        />
      )}
      <span id={`${id}-op`} className="designer-visually-hidden">
        {t("logicConditionOp", { number })}
      </span>
      <ComboBox
        labelledBy={`${id}-op`}
        options={operatorsFor(question.type).map((op) => ({ value: op, label: t(operatorKey[op]) }))}
        value={condition.op}
        onChange={(op) => setOp(op as LogicOperator)}
        texts={comboTexts(t, t("logicConditionOp", { number }))}
      />
      {single && (
        <>
          <span id={`${id}-value`} className="designer-visually-hidden">
            {t("logicConditionValue", { number })}
          </span>
          <ComboBox
            labelledBy={`${id}-value`}
            options={choices.map((choice) => ({ value: choice.code, label: choice.label }))}
            value={condition.value ?? ""}
            onChange={(value) => onChange({ ...condition, value })}
            texts={comboTexts(t, t("logicConditionValue", { number }))}
          />
        </>
      )}
      {multi && (
        <fieldset className="designer-logic__values">
          <legend className="designer-visually-hidden">{t("logicConditionValue", { number })}</legend>
          {choices.map((choice) => (
            <label key={choice.code} className="designer-check">
              <input
                type="checkbox"
                checked={(condition.values ?? []).includes(choice.code)}
                onChange={(event) =>
                  onChange({ ...condition, values: event.target.checked ? [...(condition.values ?? []), choice.code] : (condition.values ?? []).filter((code) => code !== choice.code) })
                }
              />
              {choice.label}
            </label>
          ))}
        </fieldset>
      )}
      {numbered && (
        <input
          type="number"
          className="designer-input designer-logic__number"
          aria-label={t("logicConditionNumber", { number })}
          value={condition.number ?? ""}
          onChange={(event) => event.target.value !== "" && onChange({ ...condition, number: Number(event.target.value) })}
        />
      )}
      {numbered && condition.op === "between" && (
        <input
          type="number"
          className="designer-input designer-logic__number"
          aria-label={t("logicConditionTo", { number })}
          value={condition.to ?? ""}
          onChange={(event) => event.target.value !== "" && onChange({ ...condition, to: Number(event.target.value) })}
        />
      )}
      <button type="button" className="designer-icon-button" aria-label={t("logicRemove", { number })} onClick={onRemove}>
        ✕
      </button>
    </div>
  );
}

/** A first condition: on the last earlier question, else on the first field (AWK-132). */
export function firstCondition(candidates: readonly Question[], fields: readonly PersonField[]): LogicCondition {
  const last = candidates[candidates.length - 1];
  return last !== undefined ? defaultCondition(last) : fieldCondition(fields[0]!);
}

/** A first condition on a field: is its most common value, or is not empty when it has none yet. */
function fieldCondition(field: PersonField): LogicCondition {
  const top = field.values[0]?.value;
  return top === undefined ? { question: personPrefix + field.key, op: "answered" } : { question: personPrefix + field.key, op: "is", value: top };
}

function subjectCondition(subject: string, candidates: readonly Question[], fields: readonly PersonField[]): LogicCondition {
  const field = isPersonField(subject) ? fields.find((each) => each.key === personKey(subject)) : undefined;

  if (field !== undefined) {
    return fieldCondition(field);
  }

  const question = candidates.find((each) => each.id === subject);
  return question === undefined ? { question: subject, op: "answered" } : defaultCondition(question);
}

/** The first part of a condition when the survey has fields (W73 B): one list with the questions, then the fields. */
function SubjectPicker({ t, labelledBy, value, label, candidates, fields, onPick }: { t: T; labelledBy: string; value: string; label: string; candidates: readonly Question[]; fields: readonly PersonField[]; onPick: (subject: string) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const items = [
    ...candidates.map((question) => ({ value: question.id, label: question.variable, group: "questions" as const })),
    ...fieldItems(t, fields).map((item) => ({ ...item, value: personPrefix + item.value, note: undefined })),
  ];

  return (
    <span className="designer-subject">
      <button ref={button} type="button" className="designer-subject__button" aria-labelledby={`${labelledBy} ${labelledBy}-shown`} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((was) => !was)}>
        {isPersonField(value) && <PersonIcon />}
        <span id={`${labelledBy}-shown`}>{label}</span>
        <span aria-hidden="true">▾</span>
      </button>
      <Popup
        open={open}
        onClose={(refocus) => {
          setOpen(false);
          refocus && button.current?.focus();
        }}
      >
        <FieldList
          t={t}
          items={items}
          current={value}
          searchLabel={t("fieldsSearchAll")}
          onPick={(subject) => {
            setOpen(false);
            onPick(subject);
            button.current?.focus();
          }}
        />
      </Popup>
    </span>
  );
}

/** A condition on a person's field (W73 B): the field, a test, and a value from the values the people have. */
function FieldConditionRow({ t, number, condition, candidates, fields, onChange, onRemove }: { t: T; definition: SurveyDefinition; language: string; number: number; condition: LogicCondition; candidates: readonly Question[]; fields: readonly PersonField[]; onChange: (condition: LogicCondition) => void; onRemove: () => void }) {
  const id = useId();
  const key = personKey(condition.question);
  const field = fields.find((each) => each.key === key);
  const numeric = field?.numeric === true;
  const ops = fieldOperators(numeric);
  const base = { question: condition.question };
  const values = field?.values ?? [];

  const setOp = (op: LogicOperator) => {
    if (op === "answered" || op === "not-answered") {
      onChange({ ...base, op });
    } else if (op === "at-least" || op === "at-most" || op === "between") {
      const start = condition.number ?? Number(values[0]?.value.replace(",", ".") ?? 0);
      onChange(op === "between" ? { ...base, op, number: start, to: condition.to ?? start } : { ...base, op, number: start });
    } else if (op === "is-one-of") {
      onChange({ ...base, op, values: condition.values ?? (condition.value !== undefined ? [condition.value] : []) });
    } else {
      onChange({ ...base, op, value: condition.value ?? values[0]?.value ?? "" });
    }
  };

  return (
    <div className="designer-logic__row">
      <span id={`${id}-question`} className="designer-visually-hidden">
        {t("logicConditionQuestion", { number })}
      </span>
      <SubjectPicker t={t} labelledBy={`${id}-question`} value={condition.question} label={fieldName(t, key)} candidates={candidates} fields={fields} onPick={(subject) => onChange(subjectCondition(subject, candidates, fields))} />
      <span id={`${id}-op`} className="designer-visually-hidden">
        {t("logicConditionOp", { number })}
      </span>
      <ComboBox labelledBy={`${id}-op`} options={ops.map((op) => ({ value: op, label: t(fieldOperatorKey(op)) }))} value={condition.op} onChange={(op) => setOp(op as LogicOperator)} texts={comboTexts(t, t("logicConditionOp", { number }))} />
      {(condition.op === "is" || condition.op === "is-not") && <FieldValue t={t} number={number} field={field} value={condition.value ?? ""} onChange={(value) => onChange({ ...base, op: condition.op, value })} />}
      {condition.op === "is-one-of" && (
        <fieldset className="designer-logic__values">
          <legend className="designer-visually-hidden">{t("logicConditionValue", { number })}</legend>
          {[...new Set([...values.map((each) => each.value), ...(condition.values ?? [])])].map((value) => (
            <label key={value} className="designer-check">
              <input
                type="checkbox"
                checked={(condition.values ?? []).includes(value)}
                onChange={(event) => onChange({ ...base, op: "is-one-of", values: event.target.checked ? [...(condition.values ?? []), value] : (condition.values ?? []).filter((each) => each !== value) })}
              />
              {value}
            </label>
          ))}
        </fieldset>
      )}
      {(condition.op === "at-least" || condition.op === "at-most" || condition.op === "between") && (
        <input
          type="number"
          className="designer-input designer-logic__number"
          aria-label={t("logicConditionNumber", { number })}
          value={condition.number ?? ""}
          onChange={(event) => event.target.value !== "" && onChange({ ...condition, number: Number(event.target.value) })}
        />
      )}
      {condition.op === "between" && (
        <input
          type="number"
          className="designer-input designer-logic__number"
          aria-label={t("logicConditionTo", { number })}
          value={condition.to ?? ""}
          onChange={(event) => event.target.value !== "" && onChange({ ...condition, to: Number(event.target.value) })}
        />
      )}
      <button type="button" className="designer-icon-button" aria-label={t("logicRemove", { number })} onClick={onRemove}>
        ✕
      </button>
    </div>
  );
}

/** A field's value: typed, or picked from the values the people have, most common first, with how many have each. */
function FieldValue({ t, number, field, value, onChange }: { t: T; number: number; field: PersonField | undefined; value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const values = field?.values ?? [];
  const shown = values.filter((each) => each.value.toLowerCase().includes(value.trim().toLowerCase()) || value === values.find((one) => one.value === value)?.value);

  return (
    <span ref={box} className="designer-fieldvalue">
      <input
        className="designer-input designer-fieldvalue__input"
        aria-label={t("logicConditionValue", { number })}
        aria-expanded={open && values.length > 0}
        aria-haspopup="listbox"
        value={value}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
        }}
        onKeyDown={(event) => event.key === "Escape" && setOpen(false)}
      />
      <Popup open={open && values.length > 0} onClose={() => setOpen(false)} className="designer-popup--values">
        <div className="designer-fields">
          <p className="designer-fields__group">{t("fieldValues")}</p>
          <div className="designer-fields__list" role="listbox" aria-label={t("fieldValues")}>
            {(shown.length > 0 ? shown : values).map((each) => (
              <button
                key={each.value}
                type="button"
                role="option"
                aria-selected={each.value === value}
                className={`designer-fields__item${each.value === value ? " designer-fields__item--current" : ""}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onChange(each.value);
                  setOpen(false);
                }}
              >
                <b>{each.value}</b>
                <span>{t("fieldValuesCount", { count: each.count.toLocaleString() })}</span>
              </button>
            ))}
          </div>
          <p className="designer-fields__foot">{t("fieldValuesMore", { count: String(field?.distinct ?? values.length) })}</p>
        </div>
      </Popup>
    </span>
  );
}

/** "Show this question: Always / Only when …" in the question's settings (W19 A). */
export function QuestionLogic({ t, state, dispatch, question }: RegionProps & { question: Question }) {
  const id = useId();
  const candidates = questionCandidates(state.definition, question.id);
  const fields = usePersonFields().fields;
  const usable = candidates.length > 0 || fields.length > 0;
  const group = question.showWhen;
  const set = (next: LogicGroup | null) =>
    dispatch(next === null ? { type: "patch", questionId: question.id, patch: {}, remove: ["showWhen"] } : { type: "patch", questionId: question.id, patch: { showWhen: next } });

  return (
    <fieldset className="designer-radios designer-logic__section">
      <legend className="designer-label">{t("logicShowQuestion")}</legend>
      <label className="designer-radio">
        <input type="radio" name={`${id}-show`} checked={group === undefined} onChange={() => set(null)} />
        {t("logicAlways")}
      </label>
      <label className="designer-radio">
        <input type="radio" name={`${id}-show`} checked={group !== undefined} disabled={!usable} onChange={() => set({ match: "all", conditions: [firstCondition(candidates, fields)] })} />
        {t("logicOnlyWhen")}
      </label>
      {!usable && <p className="designer-note">{t("logicNone")}</p>}
      {group !== undefined && usable && (
        <>
          <LogicBuilder t={t} state={state} group={group} candidates={candidates} onChange={set} />
          <p className="designer-logic__reads">{t("logicReads", { sentence: t("logicShownWhen", { conditions: conditionsText(t, group, state.definition, state.language) }) })}</p>
        </>
      )}
    </fieldset>
  );
}

/** A page's logic in its settings (W19 B): shown under conditions, and after it go on, jump forward or end. */
export function PageLogic({ t, state, dispatch, page, pageIndex }: RegionProps & { page: Page; pageIndex: number }) {
  const id = useId();
  const { definition, language } = state;
  const earlier = pageCandidates(definition, pageIndex, false);
  const ownAndEarlier = pageCandidates(definition, pageIndex, true);
  const fields = usePersonFields().fields;
  const later = definition.pages.slice(pageIndex + 1);
  const after = page.after;
  const mode = after === undefined ? "next" : after.when === undefined && after.end === true ? "end" : "jump";
  const setShow = (showWhen: LogicGroup | null) => dispatch({ type: "setPageLogic", pageId: page.id, showWhen });
  const setAfter = (next: PageAfter | null) => dispatch({ type: "setPageLogic", pageId: page.id, after: next });
  const nameOf = (pageId: string) => {
    const index = definition.pages.findIndex((each) => each.id === pageId);
    return index < 0 ? pageId : `${String(index + 1).padStart(2, "0")} · ${pageName(t, definition.pages[index]!, index, language, definition)}`;
  };
  const sentence = after === undefined ? null : afterText(t, after, definition, language, nameOf);

  return (
    <>
      <fieldset className="designer-radios designer-logic__section">
        <legend className="designer-label">{t("logicShowPage")}</legend>
        <label className="designer-radio">
          <input type="radio" name={`${id}-show`} checked={page.showWhen === undefined} onChange={() => setShow(null)} />
          {t("logicAlways")}
        </label>
        <label className="designer-radio">
          <input type="radio" name={`${id}-show`} checked={page.showWhen !== undefined} disabled={earlier.length === 0 && fields.length === 0} onChange={() => setShow({ match: "all", conditions: [firstCondition(earlier, fields)] })} />
          {t("logicOnlyWhen")}
        </label>
        {earlier.length === 0 && fields.length === 0 && <p className="designer-note">{t("logicNonePage")}</p>}
        {page.showWhen !== undefined && (earlier.length > 0 || fields.length > 0) && (
          <>
            <LogicBuilder t={t} state={state} group={page.showWhen} candidates={earlier} onChange={setShow} />
            <p className="designer-logic__reads">{t("logicReads", { sentence: t("logicShownWhen", { conditions: conditionsText(t, page.showWhen, definition, language) }) })}</p>
          </>
        )}
      </fieldset>
      <fieldset className="designer-radios designer-logic__section">
        <legend className="designer-label">{t("afterPage")}</legend>
        <label className="designer-radio">
          <input type="radio" name={`${id}-after`} checked={mode === "next"} onChange={() => setAfter(null)} />
          {t("afterNext")}
        </label>
        <label className="designer-radio">
          <input
            type="radio"
            name={`${id}-after`}
            checked={mode === "jump"}
            disabled={ownAndEarlier.length === 0 && fields.length === 0}
            onChange={() => setAfter({ when: { match: "all", conditions: [ownAndEarlier[0] === undefined ? firstCondition([], fields) : defaultCondition(ownAndEarlier[0])] }, ...(later[0] === undefined ? { end: true } : { goTo: later[later.length - 1]!.id }) })}
          />
          {t("afterJump")}
        </label>
        {mode === "jump" && after !== undefined && (
          <>
            <LogicBuilder
              t={t}
              state={state}
              group={after.when ?? { match: "all", conditions: [ownAndEarlier[0] === undefined ? firstCondition([], fields) : defaultCondition(ownAndEarlier[0])] }}
              candidates={ownAndEarlier}
              onChange={(when) => (when === null ? setAfter(null) : setAfter({ ...after, when }))}
            />
            <JumpTarget t={t} after={after} later={later} nameOf={nameOf} onChange={setAfter} />
          </>
        )}
        <label className="designer-radio">
          <input type="radio" name={`${id}-after`} checked={mode === "end"} onChange={() => setAfter({ end: true })} />
          {t("afterEnd")}
        </label>
        {sentence !== null && <p className="designer-logic__reads">{t("logicReads", { sentence })}</p>}
      </fieldset>
    </>
  );
}

function JumpTarget({ t, after, later, nameOf, onChange }: { t: T; after: PageAfter; later: readonly Page[]; nameOf: (pageId: string) => string; onChange: (after: PageAfter) => void }) {
  const id = useId();
  const { goTo: _goTo, end: _end, ...rest } = after;

  return (
    <div className="designer-logic__row">
      <span id={`${id}-then`} className="designer-label">
        {t("afterThen")}
      </span>
      <ComboBox
        labelledBy={`${id}-then`}
        options={[{ value: "", label: t("afterEnd") }, ...later.map((page) => ({ value: page.id, label: nameOf(page.id) }))]}
        value={after.end === true ? "" : (after.goTo ?? "")}
        onChange={(value) => onChange(value === "" ? { ...rest, end: true } : { ...rest, goTo: value })}
        texts={comboTexts(t, t("afterThen"))}
      />
    </div>
  );
}

/** Settings → Logic (W19 C): every rule as a sentence; Edit opens it where it lives. */
export function LogicOverview({ t, state, dispatch }: RegionProps) {
  const id = useId();
  const { definition, language } = state;
  const rules = definition.pages.flatMap((page, pageIndex) => {
    const pageLabel = `${String(pageIndex + 1).padStart(2, "0")} · ${pageName(t, page, pageIndex, language, definition)}`;
    const nameOf = (pageId: string) => {
      const index = definition.pages.findIndex((each) => each.id === pageId);
      return index < 0 ? pageId : `${String(index + 1).padStart(2, "0")} · ${pageName(t, definition.pages[index]!, index, language, definition)}`;
    };

    return [
      ...(page.showWhen === undefined ? [] : [{ key: `${page.id}-show`, target: pageLabel, text: t("logicShownWhen", { conditions: conditionsText(t, page.showWhen, definition, language) }), open: () => dispatch({ type: "selectPage", pageId: page.id }) }]),
      ...page.questions.flatMap((question) =>
        question.showWhen === undefined
          ? []
          : [{ key: question.id, target: question.variable, text: t("logicShownWhen", { conditions: conditionsText(t, question.showWhen, definition, language) }), open: () => dispatch({ type: "select", questionId: question.id }) }],
      ),
      ...(page.after === undefined
        ? []
        : [{ key: `${page.id}-after`, target: t("logicAfterTarget", { page: pageLabel }), text: afterText(t, page.after, definition, language, nameOf) ?? "", open: () => dispatch({ type: "selectPage", pageId: page.id }) }]),
    ];
  });

  return (
    <section className="designer-logic__overview" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="designer-label">
        {rules.length === 1 ? t("logicOverviewOne") : t("logicOverview", { count: rules.length })}
      </h3>
      {rules.length === 0 ? (
        <p className="designer-note">{t("logicOverviewNone")}</p>
      ) : (
        <ul>
          {rules.map((rule) => (
            <li key={rule.key}>
              <span className="designer-mono">{rule.target}</span>
              <span>{rule.text}</span>
              <button type="button" className="designer-link-button" aria-label={t("logicEdit", { target: rule.target })} onClick={rule.open}>
                {t("logicEditShort")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

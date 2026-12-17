// SPDX-License-Identifier: AGPL-3.0-only
// A question's starting answer from a person's field (AWK-132, W73 C): Starts with offers the fields that suit the
// question; the person then can change it, or does not see the question when they have the field.
import type { PersonField } from "@askwerk/app-client";
import { startingAnswerTypes, type Question } from "@askwerk/schema";
import { useId, useRef, useState } from "react";
import { FieldList, fieldItems, fieldName, FieldsFooter, PersonIcon, Popup, usePersonFields } from "./personFields";
import type { RegionProps } from "./text";

const takes: readonly string[] = startingAnswerTypes;
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

/** Whether a field's values can start the question: any for texts, numbers for numbers, matching choices for choices. */
export function suits(question: Question, field: PersonField): boolean {
  const values = field.values.map((each) => each.value);

  switch (question.type) {
    case "short-text":
    case "long-text":
      return true;
    case "number":
    case "rating":
    case "nps":
    case "slider":
      return field.numeric || field.filled === 0;
    case "date":
      return field.key === "birthdate" || (values.length > 0 && values.every((value) => isoDate.test(value)));
    case "yes-no": {
      const codes = [question.yes?.code ?? "1", question.no?.code ?? "0"];
      return values.length > 0 && values.every((value) => codes.includes(value));
    }
    case "single":
    case "dropdown": {
      const options = question.options ?? [];
      const matches = (value: string) => options.some((option) => option.code === value || Object.values(option.label).some((label) => label.trim().toLowerCase() === value.toLowerCase()));
      return values.length > 0 && values.some(matches);
    }
    default:
      return false;
  }
}

export function StartingAnswer({ t, state, dispatch, question }: RegionProps & { question: Question }) {
  const fields = usePersonFields();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  if (!takes.includes(question.type)) {
    return null;
  }

  const start = question.startsWith;
  const items = [{ value: "", label: t("startsWithNothing"), group: "none" as const }, ...fieldItems(t, fields.fields, (field) => suits(question, field))];
  const set = (field: string) => dispatch(field === "" ? { type: "patch", questionId: question.id, patch: {}, remove: ["startsWith"] } : { type: "patch", questionId: question.id, patch: { startsWith: { field, ...(start?.hidden === true && { hidden: true }) } } });

  return (
    <div className="designer-start">
      <span className="designer-field__label" id={`${id}-label`}>
        {t("startsWith")}
      </span>
      <span className="designer-start__pick">
        <button ref={button} type="button" className="designer-start__button" data-help="starts-with" aria-labelledby={`${id}-label`} aria-describedby={`${id}-value`} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((was) => !was)}>
          {start !== undefined && <PersonIcon />}
          <span id={`${id}-value`}>{start === undefined ? t("startsWithNothing") : fieldName(t, start.field)}</span>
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
            current={start?.field ?? ""}
            onPick={(field) => {
              setOpen(false);
              set(field);
              button.current?.focus();
            }}
            footer={
              <>
                {t("startsWithHint")} · <FieldsFooter t={t} state={fields} language={state.language} />
              </>
            }
          />
        </Popup>
      </span>
      {start !== undefined && (
        <fieldset className="designer-start__who">
          <legend>{t("startsPerson")}</legend>
          {(["change", "hidden"] as const).map((choice) => (
            <label key={choice} className="designer-start__choice">
              <input
                type="radio"
                name={`${id}-who`}
                checked={(choice === "hidden") === (start.hidden === true)}
                onChange={() => dispatch({ type: "patch", questionId: question.id, patch: { startsWith: choice === "hidden" ? { field: start.field, hidden: true } : { field: start.field } } })}
              />
              <span>
                {choice === "hidden" ? t("startsHidden") : t("startsCanChange")}
                <small>{choice === "hidden" ? t("startsHiddenHint") : t("startsCanChangeHint")}</small>
              </span>
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}

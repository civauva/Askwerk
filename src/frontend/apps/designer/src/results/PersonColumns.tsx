// SPDX-License-Identifier: AGPL-3.0-only
import type { PersonField } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { useMemo, useState } from "react";
import { designerMessages } from "../designer/messages";
import {
  FieldList,
  fieldItems,
  fieldName,
  Popup,
  type FieldsState,
} from "../designer/personFields";
import type { ResultsMessageKey } from "./messages";

type T = (
  key: ResultsMessageKey,
  values?: Record<string, string | number>,
) => string;

/** A filter on a person's field (AWK-132, W73 D): the responses of the people whose field has the value. */
export interface PersonFilter {
  readonly field: string;
  readonly value: string;
}

/** The designer's words for fields: the same names everywhere a field shows. */
export function useFieldWords(locale: Locale) {
  return useMemo(() => createTranslator(designerMessages, locale), [locale]);
}

/**
 * Filter (W73 D, 2): pick a field, then one of the values the people have, with how many have it, or type one.
 */
export function FieldFilter({
  t,
  locale,
  state,
  current,
  onChange,
}: {
  t: T;
  locale: Locale;
  state: FieldsState;
  current: PersonFilter | null;
  onChange: (filter: PersonFilter | null) => void;
}) {
  const words = useFieldWords(locale);
  const [open, setOpen] = useState(false);
  const [field, setField] = useState<PersonField | null>(null);
  const [typed, setTyped] = useState("");
  const close = () => {
    setOpen(false);
    setField(null);
    setTyped("");
  };
  const pick = (value: string) => {
    if (field !== null) {
      onChange({ field: field.key, value });
    }

    close();
  };
  const shown =
    field === null
      ? []
      : field.values.filter((each) =>
          each.value.toLowerCase().includes(typed.trim().toLowerCase()),
        );

  return (
    <span className="results-personbar__item">
      <button
        type="button"
        className="designer-button designer-button--quiet results-personbar__button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => (open ? close() : setOpen(true))}
      >
        {t("fieldFilter")}
        <span aria-hidden="true"> ▾</span>
      </button>
      <Popup open={open} onClose={close} className="results-popup">
        {field === null ? (
          <FieldList
            t={words}
            items={fieldItems(words, state.fields)}
            onPick={(key) =>
              setField(state.fields.find((each) => each.key === key) ?? null)
            }
            searchLabel={t("fieldFilterSearch")}
          />
        ) : (
          <div className="designer-fields">
            <p className="designer-fields__group">
              {t("fieldFilterValue", { field: fieldName(words, field.key) })}
            </p>
            <input
              className="designer-input results-popup__input"
              aria-label={t("fieldFilterValue", {
                field: fieldName(words, field.key),
              })}
              value={typed}
              autoFocus
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  pick(typed.trim());
                }
              }}
            />
            <div
              className="designer-fields__list"
              role="listbox"
              aria-label={t("fieldFilterValue", {
                field: fieldName(words, field.key),
              })}
            >
              {shown.map((each) => (
                <button
                  key={each.value}
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="designer-fields__item"
                  onClick={() => pick(each.value)}
                >
                  <b>{each.value}</b>
                  <span>
                    {words("fieldValuesCount", {
                      count: each.count.toLocaleString(locale),
                    })}
                  </span>
                </button>
              ))}
              <button
                type="button"
                role="option"
                aria-selected={false}
                className="designer-fields__item"
                onClick={() => pick("")}
              >
                <b>{t("fieldFilterEmpty")}</b>
              </button>
            </div>
          </div>
        )}
      </Popup>
      {current !== null && (
        <span className="results-tag">
          {current.value === ""
            ? t("fieldIsEmpty", { field: fieldName(words, current.field) })
            : t("fieldIs", {
                field: fieldName(words, current.field),
                value: current.value,
              })}
          <button
            type="button"
            className="results-tag__remove"
            aria-label={t("fieldFilterRemove")}
            onClick={() => onChange(null)}
          >
            ✕
          </button>
        </span>
      )}
    </span>
  );
}

/** The person's name for the Person column; empty when the details have none. */
export const personName = (
  values: Readonly<Record<string, string>> | null | undefined,
): string =>
  [values?.["first_name"], values?.["last_name"]]
    .filter((part) => part !== undefined && part.trim() !== "")
    .join(" ");

/** A starting answer the person changed (W73 D, 3): shaded, with what it was. */
export function ChangedAnswer({
  t,
  text,
  was,
}: {
  t: T;
  text: string;
  was: string;
}) {
  return (
    <span className="results-changed">
      <span>{text}</span>
      <small>
        <span aria-hidden="true">✎ </span>
        {was === "" ? t("changedWasEmpty") : t("changedWas", { value: was })}
      </small>
    </span>
  );
}

export { fieldName };

// SPDX-License-Identifier: AGPL-3.0-only
import type {
  ResponseColumn,
  ResponseGroups,
  ResponseQuery,
  ResponseRow,
  ResultsClient,
} from "@askwerk/app-client";
import type { Locale } from "@askwerk/schema";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Popup, type FieldsState } from "../designer/personFields";
import { dateLocale } from "../participants/peopleFormat";
import { fieldName, useFieldWords } from "./PersonColumns";
import type { ResultsMessageKey } from "./messages";

type T = (
  key: ResultsMessageKey,
  values?: Record<string, string | number>,
) => string;
type Words = ReturnType<typeof useFieldWords>;

/**
 * A column the Responses grid can show (AWK-137, W76): the response's own (status, time, language), the person
 * (name, fields from the system) and the questions. Started always shows and stays first.
 */
export type GridColumnInfo = {
  readonly key: string;
  readonly part: "response" | "person" | "questions";
  readonly title: string;
  readonly sub?: string | undefined;
  readonly type?: string | undefined;
  readonly shown: boolean;
};

/** How a person reads the grid (W76): the columns' order, which show, their widths, the sort and the group. */
export type GridView = {
  readonly order: readonly string[];
  readonly shown: Readonly<Record<string, boolean>>;
  readonly widths: Readonly<Record<string, number>>;
  readonly sort: { readonly key: string; readonly descending: boolean };
  readonly group: string | null;
};

const startView: GridView = {
  order: [],
  shown: {},
  widths: {},
  sort: { key: "started", descending: true },
  group: null,
};

const storageKey = (surveyId: string) => `askwerk.responses-grid.${surveyId}`;

function readView(surveyId: string): GridView {
  try {
    const stored = JSON.parse(
      localStorage.getItem(storageKey(surveyId)) ?? "null",
    ) as Partial<GridView> | null;

    return stored === null ? startView : { ...startView, ...stored };
  } catch {
    return startView;
  }
}

/** The grid's view, kept for the person in this survey (in this browser). */
export function useGridView(
  surveyId: string,
): [GridView, (change: (view: GridView) => GridView) => void, () => void] {
  const [view, setView] = useState<GridView>(() => readView(surveyId));

  const change = (next: (view: GridView) => GridView) =>
    setView((current) => {
      const changed = next(current);

      try {
        localStorage.setItem(storageKey(surveyId), JSON.stringify(changed));
      } catch {
        // A full or blocked storage keeps the view for this visit only.
      }

      return changed;
    });

  const reset = () => change(() => startView);

  return [view, change, reset];
}

/** Answers that cannot be sorted by: files, tables and notices. */
const unsortable = new Set(["file", "matrix", "privacy"]);

/** Answers that group well: choices and scales. */
const groupable = new Set([
  "single",
  "dropdown",
  "yes-no",
  "rating",
  "nps",
  "slider",
]);

export const numberTypes = new Set(["rating", "nps", "slider", "number"]);

/** Every column the grid offers, in its starting order: status, the person, the questions, time, language. */
export function columnCatalog(
  t: T,
  words: Words,
  questions: readonly ResponseColumn[],
  fields: FieldsState,
  withPeople: boolean,
): GridColumnInfo[] {
  const person: GridColumnInfo[] = withPeople
    ? [
        {
          key: "person:name",
          part: "person",
          title: t("person"),
          sub: t("columnsPersonName"),
          shown: true,
        },
        ...fields.fields
          .filter(
            (field) =>
              field.filled > 0 &&
              field.key !== "first_name" &&
              field.key !== "last_name",
          )
          .map((field): GridColumnInfo => ({
            key: `person:${field.key}`,
            part: "person",
            title: fieldName(words, field.key),
            sub: field.used === true ? t("columnsUsed") : undefined,
            shown: field.used === true,
          })),
      ]
    : [];

  return [
    { key: "status", part: "response", title: t("status"), shown: true },
    ...person,
    ...questions.map((question): GridColumnInfo => ({
      key: question.id,
      part: "questions",
      title: question.variable,
      sub: question.text,
      type: question.type,
      shown: true,
    })),
    { key: "duration", part: "response", title: t("duration"), shown: true },
    { key: "language", part: "response", title: t("language"), shown: false },
  ];
}

/** The columns in the person's order: the ones they moved first, the rest in their starting order. */
export function ordered(
  catalog: readonly GridColumnInfo[],
  view: GridView,
): GridColumnInfo[] {
  const byKey = new Map(catalog.map((column) => [column.key, column]));
  const moved = view.order.filter((key) => byKey.has(key));

  return [
    ...moved.map((key) => byKey.get(key)!),
    ...catalog.filter((column) => !moved.includes(column.key)),
  ];
}

export const isShown = (view: GridView, column: GridColumnInfo) =>
  view.shown[column.key] ?? column.shown;

/** The server's name for a column to sort by; undefined for Started; null when the column does not sort. */
export function sortParam(
  column: GridColumnInfo | undefined,
  key: string,
): string | null | undefined {
  if (key === "started") {
    return undefined;
  }

  if (
    column === undefined ||
    (column.type !== undefined && unsortable.has(column.type))
  ) {
    return null;
  }

  return key === "person:name"
    ? "person"
    : key.startsWith("person:")
      ? `field:${key.slice(7)}`
      : column.part === "questions"
        ? `q:${key}`
        : key;
}

/** Moves a column before or after another of the same part, or one step with the keys. */
export function move(
  columns: readonly GridColumnInfo[],
  key: string,
  target: string | number,
): string[] {
  const keys = columns.map((column) => column.key);
  const from = keys.indexOf(key);

  if (from < 0) {
    return keys;
  }

  const part = columns[from]!.part;
  const samePart = columns
    .filter((column) => column.part === part)
    .map((column) => column.key);
  const goal =
    typeof target === "number"
      ? samePart[samePart.indexOf(key) + target]
      : target;

  if (goal === undefined || goal === key || !samePart.includes(goal)) {
    return keys;
  }

  const rest = keys.filter((each) => each !== key);
  const at = rest.indexOf(goal) + (keys.indexOf(goal) > from ? 1 : 0);

  return [...rest.slice(0, at), key, ...rest.slice(at)];
}

type GroupOption = {
  readonly key: string;
  readonly label: string;
  readonly note?: string;
  readonly section: "base" | "question" | "field";
};

/** What responses can be grouped by (W76 B): status, when they started, language, choices and scales, the person's fields. */
export function groupOptions(
  t: T,
  words: Words,
  questions: readonly ResponseColumn[],
  fields: FieldsState,
  withPeople: boolean,
): GroupOption[] {
  return [
    { key: "status", label: t("groupStatus"), section: "base" },
    { key: "day", label: t("groupDay"), section: "base" },
    { key: "week", label: t("groupWeek"), section: "base" },
    { key: "month", label: t("groupMonth"), section: "base" },
    { key: "language", label: t("groupLanguage"), section: "base" },
    ...questions
      .filter((question) => groupable.has(question.type))
      .map((question): GroupOption => ({
        key: `q:${question.id}`,
        label: question.variable,
        note: question.text,
        section: "question",
      })),
    ...(withPeople
      ? fields.fields
          .filter((field) => field.filled > 0)
          .map((field): GroupOption => ({
            key: `field:${field.key}`,
            label: fieldName(words, field.key),
            section: "field",
          }))
      : []),
  ];
}

/** A group's name as people read it: statuses and dates in their words, the rest as the server names it. */
export function groupName(
  t: T,
  locale: Locale,
  by: string,
  value: string | null,
  label: string | null,
): string {
  if (value === null) {
    return t("groupEmpty");
  }

  if (by === "status") {
    return value === "complete" ? t("statusComplete") : t("statusPartial");
  }

  if (by === "language") {
    return value.toUpperCase();
  }

  if (by === "day" || by === "week" || by === "month") {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year!, (month ?? 1) - 1, day ?? 1));
    const format = new Intl.DateTimeFormat(
      dateLocale(locale),
      by === "month"
        ? { month: "long", year: "numeric", timeZone: "UTC" }
        : { dateStyle: "medium", timeZone: "UTC" },
    );

    return by === "week"
      ? t("groupWeekOf", { date: format.format(date) })
      : format.format(date);
  }

  return label ?? value;
}

/** The Group button and its list (W76 B). */
export function GroupMenu({
  t,
  options,
  value,
  onChange,
}: {
  t: T;
  options: readonly GroupOption[];
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const current = options.find((option) => option.key === value);
  const sections: readonly (readonly [
    GroupOption["section"],
    ResultsMessageKey | null,
  ])[] = [
    ["base", null],
    ["question", "groupQuestion"],
    ["field", "groupField"],
  ];
  const choose = (next: string | null) => {
    onChange(next);
    setOpen(false);
  };

  return (
    <span className="results-personbar__item">
      <button
        type="button"
        className={
          value === null
            ? "designer-button designer-button--quiet results-personbar__button"
            : "designer-button designer-button--quiet results-personbar__button results-personbar__button--on"
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((now) => !now)}
      >
        {t("groupButton", { name: current?.label ?? t("groupNone") })}
        <span aria-hidden="true"> ▾</span>
      </button>
      <Popup
        open={open}
        onClose={() => setOpen(false)}
        className="results-popup results-groupmenu"
      >
        <div role="group" aria-labelledby={`${id}-by`}>
          <p className="designer-fields__group" id={`${id}-by`}>
            {t("groupBy")}
          </p>
          <button
            type="button"
            className="results-groupmenu__option"
            aria-pressed={value === null}
            onClick={() => choose(null)}
          >
            {t("groupNone")}
          </button>
          {sections.map(([section, heading]) => {
            const inSection = options.filter(
              (option) => option.section === section,
            );

            return inSection.length === 0 ? null : (
              <div key={section}>
                {heading !== null && (
                  <p className="designer-fields__group">{t(heading)}</p>
                )}
                {inSection.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    className="results-groupmenu__option"
                    aria-pressed={value === option.key}
                    onClick={() => choose(option.key)}
                  >
                    <span>{option.label}</span>
                    {option.note !== undefined && <small>{option.note}</small>}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </Popup>
    </span>
  );
}

/**
 * Columns (W76 C): find, show and hide, move by dragging (or Alt+↑ and Alt+↓), in three parts; kept for the person
 * in this survey, Reset goes back to the start.
 */
export function ColumnsMenu({
  t,
  columns,
  view,
  onShown,
  onOrder,
  onReset,
}: {
  t: T;
  columns: readonly GridColumnInfo[];
  view: GridView;
  onShown: (keys: readonly string[], shown: boolean) => void;
  onOrder: (order: string[]) => void;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState("");
  const dragged = useRef<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const id = useId();
  const needle = find.trim().toLowerCase();
  const found = columns.filter(
    (column) =>
      needle === "" ||
      column.title.toLowerCase().includes(needle) ||
      (column.sub ?? "").toLowerCase().includes(needle),
  );
  const shownCount = columns.filter((column) => isShown(view, column)).length;
  const parts: readonly (readonly [
    GridColumnInfo["part"],
    ResultsMessageKey,
  ])[] = [
    ["response", "columnsResponse"],
    ["questions", "columnsQuestions"],
    ["person", "columnsPerson"],
  ];

  const onKey = (event: KeyboardEvent<HTMLInputElement>, key: string) => {
    if (
      event.altKey &&
      (event.key === "ArrowUp" || event.key === "ArrowDown")
    ) {
      event.preventDefault();
      onOrder(move(columns, key, event.key === "ArrowUp" ? -1 : 1));
      requestAnimationFrame(() =>
        document.getElementById(`${id}-${key}`)?.focus(),
      );
    }
  };

  return (
    <span className="results-personbar__item">
      <button
        type="button"
        className="designer-button designer-button--quiet results-personbar__button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((now) => !now)}
      >
        {t("columns")}
        <span aria-hidden="true"> ▾</span>
      </button>
      <Popup
        open={open}
        onClose={() => setOpen(false)}
        className="results-popup results-colmenu"
      >
        <div role="group" aria-label={t("columns")}>
          <input
            type="search"
            className="results-colmenu__find"
            aria-label={t("columnsFind")}
            placeholder={t("columnsFind")}
            value={find}
            onChange={(event) => setFind(event.target.value)}
          />
          <p className="results-colmenu__acts">
            <button
              type="button"
              className="results-link-button"
              onClick={() =>
                onShown(
                  found.map((column) => column.key),
                  true,
                )
              }
            >
              {t("columnsShowAll")}
            </button>
            <button
              type="button"
              className="results-link-button"
              onClick={() =>
                onShown(
                  found.map((column) => column.key),
                  false,
                )
              }
            >
              {t("columnsHideAll")}
            </button>
            <span className="results-colmenu__count">
              {t("columnsShown", { shown: shownCount, total: columns.length })}
            </span>
          </p>
          <div className="results-colmenu__list">
            {found.length === 0 && (
              <p className="results-colmenu__none">{t("columnsNone")}</p>
            )}
            {parts.map(([part, heading]) => {
              const inPart = found.filter((column) => column.part === part);

              return inPart.length === 0 ? null : (
                <div key={part}>
                  <p className="designer-fields__group">{t(heading)}</p>
                  {inPart.map((column) => (
                    <div
                      key={column.key}
                      className={
                        over === column.key
                          ? "results-colmenu__item results-colmenu__item--over"
                          : "results-colmenu__item"
                      }
                      draggable
                      onDragStart={(event) => {
                        dragged.current = column.key;
                        event.dataTransfer.effectAllowed = "move";
                      }}
                      onDragOver={(event) => {
                        event.preventDefault();
                        setOver(column.key);
                      }}
                      onDragLeave={() =>
                        setOver((now) => (now === column.key ? null : now))
                      }
                      onDrop={(event) => {
                        event.preventDefault();
                        setOver(null);
                        dragged.current !== null &&
                          onOrder(move(columns, dragged.current, column.key));
                        dragged.current = null;
                      }}
                    >
                      <span
                        className="results-colmenu__drag"
                        aria-hidden="true"
                        title={t("columnsMoveHint")}
                      >
                        ⋮⋮
                      </span>
                      <input
                        id={`${id}-${column.key}`}
                        type="checkbox"
                        checked={isShown(view, column)}
                        onChange={(event) =>
                          onShown([column.key], event.target.checked)
                        }
                        onKeyDown={(event) => onKey(event, column.key)}
                        aria-describedby={`${id}-hint`}
                      />
                      <label htmlFor={`${id}-${column.key}`}>
                        <b>{column.title}</b>
                        {column.sub !== undefined && <span>{column.sub}</span>}
                      </label>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
          <p className="results-colmenu__foot">
            <span id={`${id}-hint`} className="results-hidden">
              {t("columnsMoveHint")}
            </span>
            <span>{t("columnsKept")}</span>
            <button
              type="button"
              className="results-link-button"
              onClick={onReset}
            >
              {t("columnsReset")}
            </button>
          </p>
        </div>
      </Popup>
    </span>
  );
}

/** One group's rows as they load: the first 20, or all after Show all. */
export type GroupRows = {
  readonly rows: readonly ResponseRow[] | null;
  readonly total: number;
  readonly loading: boolean;
  readonly all: boolean;
};

const firstRows = 20;
const allRows = 200;

/** A group's id among the open ones; the group without a value has its own. */
export const groupId = (value: string | null) =>
  value === null ? "\u0000" : value;

/**
 * Responses in groups (W76 B): the groups with counts and averages; the open groups' rows, the first 20 each and
 * all after Show all. The first group opens by itself. A new key loads the groups again; a new rows key their rows.
 */
export function useGroups({
  client,
  surveyId,
  by,
  query,
  language,
  groupsKey,
  rowsKey,
}: {
  client: ResultsClient;
  surveyId: string;
  by: string | null;
  query: ResponseQuery;
  language: string;
  groupsKey: string;
  rowsKey: string;
}) {
  const [groups, setGroups] = useState<ResponseGroups | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [rows, setRows] = useState<Readonly<Record<string, GroupRows>>>({});
  const latest = useRef({ query, language });
  latest.current = { query, language };

  useEffect(() => {
    let current = true;
    setGroups(null);
    setFailed(false);
    setRows({});

    if (by === null) {
      return;
    }

    const { query: base, language: chosen } = latest.current;
    client.responseGroups(surveyId, { ...base, by }, chosen).then(
      (answer) => {
        if (current) {
          setGroups(answer);
          setOpen(
            answer.items.length > 0
              ? new Set([groupId(answer.items[0]!.value)])
              : new Set(),
          );
        }
      },
      () => current && setFailed(true),
    );

    return () => {
      current = false;
    };
    // The key holds what the groups depend on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [by, groupsKey]);

  const load = (value: string | null, all: boolean) => {
    if (by === null) {
      return;
    }

    const id = groupId(value);
    const { query: base, language: chosen } = latest.current;
    setRows((now) => ({
      ...now,
      [id]: {
        rows: now[id]?.rows ?? null,
        total: now[id]?.total ?? 0,
        loading: true,
        all,
      },
    }));

    const page = async () => {
      const collected: ResponseRow[] = [];
      let cursor: string | undefined;
      let total = 0;

      do {
        const answer = await client.responses(
          surveyId,
          {
            ...base,
            group: { by, value },
            limit: all ? allRows : firstRows,
            ...(cursor === undefined ? {} : { cursor }),
          },
          chosen,
        );
        collected.push(...answer.items);
        total = answer.total;
        cursor = answer.next ?? undefined;
      } while (all && cursor !== undefined);

      return { collected, total };
    };

    page().then(
      ({ collected, total }) =>
        setRows((now) => ({
          ...now,
          [id]: { rows: collected, total, loading: false, all },
        })),
      () =>
        setRows((now) => ({
          ...now,
          [id]: { rows: [], total: 0, loading: false, all },
        })),
    );
  };

  // The open groups load their rows; a new sort or new columns load them again.
  useEffect(() => {
    if (groups === null) {
      return;
    }

    setRows({});
    groups.items
      .filter((group) => open.has(groupId(group.value)))
      .forEach((group) => load(group.value, false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, rowsKey]);

  const toggle = (value: string | null) => {
    const id = groupId(value);
    const next = new Set(open);

    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
      rows[id] === undefined && load(value, false);
    }

    setOpen(next);
  };

  return {
    groups,
    failed,
    open,
    rows,
    toggle,
    showAll: (value: string | null) => load(value, true),
  };
}

// SPDX-License-Identifier: AGPL-3.0-only
// Participant fields in the designer (AWK-132, W73): the fields a survey's people have, offered in a list with an example
// value wherever a field can be used, and a text box that shows a field as a pill instead of {person:…} braces.
import type { PersonField, PersonFields } from "@askwerk/app-client";
import { fillPerson, personDetailKeys, personPlaceholder, personTextParts, type Translate } from "@askwerk/schema";
import { useDismiss } from "@askwerk/ui";
import { createContext, forwardRef, useContext, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { fieldLabel } from "../participants/peopleFormat";
import type { DesignerMessageKey } from "./messages";

type T = Translate<DesignerMessageKey>;

/** What the designer knows of the survey's fields. */
export interface FieldsState {
  readonly fields: readonly PersonField[];
  readonly people: number;
  readonly anonymous: boolean;
  readonly samples: PersonFields["samples"];
  readonly loaded: boolean;
}

const none: FieldsState = { fields: [], people: 0, anonymous: false, samples: [], loaded: false };

export const PersonFieldsContext = createContext<FieldsState>(none);

/** The survey's fields from the server, loaded once per survey; none when the designer has no such call (tests, kits). */
export function usePersonFieldsLoader(load: (() => Promise<PersonFields>) | undefined): FieldsState {
  const [state, setState] = useState<FieldsState>(none);

  useEffect(() => {
    let current = true;
    load?.().then(
      (answer) => current && setState({ ...answer, loaded: true }),
      () => current && setState({ ...none, loaded: true }),
    );

    return () => {
      current = false;
    };
  }, [load]);

  return state;
}

export const usePersonFields = (): FieldsState => useContext(PersonFieldsContext);

const detailKeys: readonly string[] = personDetailKeys;

/** A field's name to show: the built-in details in the designer's language, the fields from your system as named. */
export function fieldName(t: T, key: string): string {
  return detailKeys.includes(key) ? t(`field_${key}` as DesignerMessageKey) : fieldLabel(key);
}

/** The person icon that marks fields wherever they appear. */
export function PersonIcon({ className = "designer-person-icon" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1-4.5 4.3-7 8-7s7 2.5 8 7" />
    </svg>
  );
}

/** One entry of a field list: a field, or (in logic) a question. */
export interface FieldListItem {
  readonly value: string;
  readonly label: string;
  readonly note?: string | undefined;
  readonly group: "none" | "questions" | "person" | "system";
}

/** The survey's fields as list items, with the first person's value as the note. */
export function fieldItems(t: T, fields: readonly PersonField[], keep: (field: PersonField) => boolean = () => true): FieldListItem[] {
  return fields.filter(keep).map((field) => ({ value: field.key, label: fieldName(t, field.key), note: field.example ?? undefined, group: field.group }));
}

/**
 * The list the app offers (W73 A, B, C): a search, then questions (in logic), About the person and From your system,
 * each field with an example value. Enter takes the first match.
 */
export function FieldList({ t, items, current, onPick, footer, searchLabel }: { t: T; items: readonly FieldListItem[]; current?: string; onPick: (value: string) => void; footer?: ReactNode; searchLabel?: string }) {
  const [search, setSearch] = useState("");
  const found = items.filter((item) => item.label.toLowerCase().includes(search.trim().toLowerCase()) || item.value.toLowerCase().includes(search.trim().toLowerCase()));
  const groups: { id: FieldListItem["group"]; title: string }[] = [
    { id: "none", title: "" },
    { id: "questions", title: t("fieldsQuestions") },
    { id: "person", title: t("fieldsAboutPerson") },
    { id: "system", title: t("fieldsFromSystem") },
  ];

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && found[0] !== undefined) {
      event.preventDefault();
      onPick(found[0].value);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      (event.currentTarget.closest(".designer-fields")?.querySelector(".designer-fields__item") as HTMLElement | null)?.focus();
    }
  };

  const onItemKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const all = [...(event.currentTarget.closest(".designer-fields")?.querySelectorAll<HTMLElement>(".designer-fields__item") ?? [])];
    const at = all.indexOf(event.currentTarget);

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = all[at + (event.key === "ArrowDown" ? 1 : -1)];
      (next ?? (event.key === "ArrowUp" ? event.currentTarget.closest(".designer-fields")?.querySelector<HTMLElement>("input") : null))?.focus();
    }
  };

  return (
    <div className="designer-fields">
      <label className="designer-fields__search">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-4-4" />
        </svg>
        <input autoFocus aria-label={searchLabel ?? t("fieldsSearch")} placeholder={searchLabel ?? t("fieldsSearch")} value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={onKeyDown} />
      </label>
      <div className="designer-fields__list">
        {groups.map((group) => {
          const shown = found.filter((item) => item.group === group.id);

          return (
            shown.length > 0 && (
              <div key={group.id} role="group" aria-label={group.title || undefined}>
                {group.title !== "" && <p className="designer-fields__group">{group.title}</p>}
                {shown.map((item) => (
                  <button key={`${item.group}:${item.value}`} type="button" className={`designer-fields__item${item.value === current ? " designer-fields__item--current" : ""}`} aria-current={item.value === current || undefined} onClick={() => onPick(item.value)} onKeyDown={onItemKey}>
                    <b>{item.label}</b>
                    {item.note !== undefined && item.note !== "" && <span>{item.note}</span>}
                  </button>
                ))}
              </div>
            )
          );
        })}
        {found.length === 0 && <p className="designer-fields__empty">{items.length === 0 ? t("fieldsNone") : t("fieldsNoMatch")}</p>}
      </div>
      {footer !== undefined && <p className="designer-fields__foot">{footer}</p>}
    </div>
  );
}

/** "7 fields from 20,184 people", or a note when the survey has none yet or is anonymous. */
export function FieldsFooter({ t, state, language }: { t: T; state: FieldsState; language: string }) {
  const count = state.fields.filter((field) => field.filled > 0 || state.people === 0).length;

  return (
    <>
      {state.people > 0 ? t("fieldsCount", { count: String(count), people: state.people.toLocaleString(language === "de" ? "de-AT" : "en-GB") }) : t("fieldsCountNone")}
      {state.anonymous && <span className="designer-fields__anonymous">{t("fieldsAnonymous")}</span>}
    </>
  );
}

/** A popup under a button, closed by a click outside, Escape or Tab away (useDismiss). */
export function Popup({ open, onClose, children, className = "" }: { open: boolean; onClose: (refocus: boolean) => void; children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useDismiss(open, box, onClose);

  return open ? (
    <div ref={box} className={`designer-popup ${className}`}>
      {children}
    </div>
  ) : null;
}

/** The Insert field button with its list (W73 A); the field goes where the caret was in the text box. */
export function InsertField({ t, language, onPick, compact, label }: { t: T; language: string; onPick: (key: string) => void; compact?: boolean; label?: string }) {
  const state = usePersonFields();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const items = fieldItems(t, state.fields);

  return (
    <span className={`designer-fieldinsert${compact ? " designer-fieldinsert--compact" : ""}`}>
      <button
        ref={button}
        type="button"
        className="designer-fieldinsert__button"
        data-help="insert-field"
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={label ?? t("insertField")}
        title={label ?? t("insertField")}
        // The text box keeps its caret: the button takes no focus from a mouse press.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((was) => !was)}
      >
        <PersonIcon />
        {!compact && (
          <>
            {t("insertField")} <span aria-hidden="true">▾</span>
          </>
        )}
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
          onPick={(key) => {
            setOpen(false);
            onPick(key);
          }}
          footer={<FieldsFooter t={t} state={state} language={language} />}
        />
      </Popup>
    </span>
  );
}

/** What a FieldText can do from outside: put a field where the caret was. */
export interface FieldTextHandle {
  insert(key: string): void;
  focus(): void;
}

interface FieldTextProps {
  readonly t: T;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly className?: string;
  readonly multiline?: boolean;
  readonly placeholder?: string;
  readonly autoFocus?: boolean;
  readonly onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  readonly "aria-label": string;
  readonly "data-page-title"?: string;
}

const pillClass = "designer-pill";

/** The text a FieldText holds: its plain text with each pill written as {person:Key|text when empty}. */
function serialize(root: Node): string {
  let text = "";

  root.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent ?? "";
    } else if (node instanceof HTMLElement) {
      if (node.dataset.key !== undefined) {
        text += personPlaceholder(node.dataset.key, node.dataset.fallback);
      } else if (node.tagName === "BR") {
        text += "\n";
      } else {
        const inner = serialize(node);
        text += (node.tagName === "DIV" || node.tagName === "P") && text !== "" && !text.endsWith("\n") ? `\n${inner}` : inner;
      }
    }
  });

  return text;
}

function pill(t: T, key: string, fallback: string | undefined): HTMLElement {
  const element = document.createElement("span");
  element.className = pillClass;
  element.contentEditable = "false";
  element.dataset.key = key;
  fallback !== undefined && fallback !== "" && (element.dataset.fallback = fallback);
  element.setAttribute("role", "button");
  element.tabIndex = -1;
  label(t, element);
  element.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4.3-7 8-7s7 2.5 8 7"/></svg>';
  element.append(document.createTextNode(fieldName(t, key)));
  return element;
}

function label(t: T, element: HTMLElement) {
  const key = element.dataset.key ?? "";
  const fallback = element.dataset.fallback;
  const text = fallback === undefined ? t("fieldPill", { field: fieldName(t, key) }) : t("fieldPillEmpty", { field: fieldName(t, key), text: fallback });
  element.setAttribute("aria-label", text);
  element.title = text;
}

function render(t: T, root: HTMLElement, value: string, multiline: boolean) {
  root.replaceChildren();

  for (const part of personTextParts(value)) {
    if ("key" in part) {
      root.append(pill(t, part.key, part.fallback));
    } else if (multiline) {
      part.text.split("\n").forEach((line, index) => {
        index > 0 && root.append(document.createElement("br"));
        line !== "" && root.append(document.createTextNode(line));
      });
    } else {
      root.append(document.createTextNode(part.text));
    }
  }
}

/**
 * A text box that shows fields as pills (W73 A): it reads and writes the same text as before, with {person:Key|…} for
 * each field. Clicking a pill sets the text for people without the field, or removes it. Like an input, the element
 * has a value, and a change event sets it (tests and assistive tools use both).
 */
export const FieldText = forwardRef<FieldTextHandle, FieldTextProps>(function FieldText({ t, value, onChange, className = "", multiline = false, placeholder, autoFocus, onKeyDown, ...rest }, handle) {
  const root = useRef<HTMLDivElement>(null);
  const range = useRef<Range | null>(null);
  const emit = useRef(onChange);
  emit.current = onChange;
  const [editing, setEditing] = useState<HTMLElement | null>(null);
  // Inside a disabled fieldset (an archived survey) the box is read-only, as an input there would be.
  const [locked, setLocked] = useState(false);

  useLayoutEffect(() => {
    const element = root.current;

    if (element !== null && serialize(element) !== value) {
      render(t, element, value, multiline);
    }

    setLocked(element?.closest("fieldset[disabled]") != null);
  }, [t, value, multiline]);

  useEffect(() => {
    const element = root.current;

    if (element === null) {
      return undefined;
    }

    Object.defineProperty(element, "value", {
      configurable: true,
      get: () => serialize(element),
      set: (next: string) => render(t, element, String(next), multiline),
    });
    const changed = () => emit.current(multiline ? serialize(element) : serialize(element).replace(/\s*\n\s*/g, " "));
    element.addEventListener("change", changed);

    return () => element.removeEventListener("change", changed);
  }, [t, multiline]);

  useEffect(() => {
    if (autoFocus && root.current !== null) {
      root.current.focus();
      const selection = window.getSelection();
      selection?.selectAllChildren(root.current);
      selection?.collapseToEnd();
    }
  }, [autoFocus]);

  const remember = () => {
    const selection = window.getSelection();

    if (selection !== null && selection.rangeCount > 0 && root.current?.contains(selection.anchorNode)) {
      range.current = selection.getRangeAt(0).cloneRange();
    }
  };

  const changed = () => {
    const element = root.current!;
    const text = serialize(element);

    // An emptied box holds nothing, so its placeholder shows again.
    if (text === "" && element.childNodes.length > 0) {
      element.replaceChildren();
    }

    emit.current(multiline ? text : text.replace(/\s*\n\s*/g, " "));
  };

  useImperativeHandle(handle, () => ({
    focus: () => root.current?.focus(),
    insert: (key: string) => {
      const element = root.current;

      if (element === null) {
        return;
      }

      element.focus();
      const selection = window.getSelection();
      let at = range.current;

      if (at === null || !element.contains(at.startContainer)) {
        at = document.createRange();
        at.selectNodeContents(element);
        at.collapse(false);
      }

      const node = pill(t, key, undefined);
      at.deleteContents();
      // A field after a word gets a space before it, as a typed word would.
      const before = at.startContainer.nodeType === Node.TEXT_NODE ? (at.startContainer.textContent ?? "").slice(0, at.startOffset) : (at.startContainer.childNodes[at.startOffset - 1]?.textContent ?? "");
      at.insertNode(node);

      if (before !== "" && !/\s$/.test(before)) {
        node.before(document.createTextNode(" "));
      }

      const after = document.createRange();
      after.setStartAfter(node);
      after.collapse(true);
      selection?.removeAllRanges();
      selection?.addRange(after);
      range.current = after.cloneRange();
      changed();
    },
  }));

  return (
    <span className="designer-fieldtext">
      <div
        ref={root}
        role="textbox"
        aria-multiline={multiline}
        aria-disabled={locked || undefined}
        contentEditable={!locked}
        suppressContentEditableWarning
        className={`designer-fieldtext__box ${className}`}
        {...({ placeholder } as object)}
        data-placeholder={placeholder}
        onInput={changed}
        onKeyUp={remember}
        onMouseUp={remember}
        onBlur={remember}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();

            if (multiline) {
              document.execCommand("insertLineBreak");
            }
          }

          onKeyDown?.(event);
        }}
        onPaste={(event) => {
          event.preventDefault();
          const text = event.clipboardData.getData("text/plain");
          document.execCommand("insertText", false, multiline ? text : text.replace(/\s*\n\s*/g, " "));
        }}
        onClick={(event) => {
          const target = (event.target as HTMLElement).closest(`.${pillClass}`);

          if (!locked && target instanceof HTMLElement && root.current?.contains(target)) {
            setEditing(target);
          }
        }}
        {...rest}
      />
      {editing !== null && (
        <PillEditor
          t={t}
          pill={editing}
          onChange={() => {
            label(t, editing);
            changed();
          }}
          onRemove={() => {
            editing.remove();
            setEditing(null);
            changed();
            root.current?.focus();
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </span>
  );
});

/** Clicking a pill (W73 A): the text for people without the field, and Remove field. */
function PillEditor({ t, pill: element, onChange, onRemove, onClose }: { t: T; pill: HTMLElement; onChange: () => void; onRemove: () => void; onClose: () => void }) {
  const [fallback, setFallback] = useState(element.dataset.fallback ?? "");
  const box = useRef<HTMLDivElement>(null);
  const place = useMemo(() => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left + window.scrollX, top: rect.bottom + window.scrollY + 6 };
  }, [element]);
  useDismiss(true, box, onClose);

  return createPortal(
    <div ref={box} className="designer-popup designer-pilledit" role="dialog" aria-label={fieldName(t, element.dataset.key ?? "")} style={{ left: place.left, top: place.top }}>
      <label className="designer-pilledit__label">
        <b>{t("fieldWhenEmpty")}</b>
        <input
          autoFocus
          className="designer-input"
          value={fallback}
          onChange={(event) => {
            setFallback(event.target.value);
            event.target.value.trim() === "" ? delete element.dataset.fallback : (element.dataset.fallback = event.target.value.replace(/[{}|]/g, ""));
            onChange();
          }}
          onKeyDown={(event) => event.key === "Enter" && onClose()}
        />
        <small>{t("fieldWhenEmptyHint")}</small>
      </label>
      <div className="designer-pilledit__actions">
        <button type="button" className="designer-action" onClick={onRemove}>
          {t("fieldRemove")}
        </button>
        <button type="button" className="designer-action designer-action--primary" onClick={onClose}>
          {t("fieldDone")}
        </button>
      </div>
    </div>,
    document.body,
  );
}

/** A text as the designer shows it outside a text box (cards, choices): its fields as pills. */
export function FieldInline({ t, text }: { t: T; text: string | undefined }) {
  if (text === undefined || !text.includes("{person:")) {
    return <>{text}</>;
  }

  return (
    <>
      {personTextParts(text).map((part, index) =>
        "key" in part ? (
          <span key={index} className={`${pillClass} ${pillClass}--static`} title={part.fallback === undefined ? t("fieldPill", { field: fieldName(t, part.key) }) : t("fieldPillEmpty", { field: fieldName(t, part.key), text: part.fallback })}>
            <PersonIcon className="" />
            {fieldName(t, part.key)}
          </span>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

/**
 * How a text with fields reads for a real person (W73 A): "Preview as Astrid Kloibhofer ‹ ›" switches between the first
 * people; the right side says what an anonymous link shows. Only shown when the text has a field.
 */
export function FieldPreview({ t, text }: { t: T; text: string }) {
  const state = usePersonFields();
  const [at, setAt] = useState(0);

  if (!text.includes("{person:")) {
    return null;
  }

  const sample = state.anonymous ? undefined : state.samples[at % Math.max(1, state.samples.length)];
  const step = (by: number) => setAt((was) => (was + by + state.samples.length) % state.samples.length);

  return (
    <div className="designer-fieldpreview" aria-live="polite">
      <div className="designer-fieldpreview__who">
        {sample !== undefined ? (
          <span>
            {t("previewAs")} <b>{sample.name}</b>
            {state.samples.length > 1 && (
              <span className="designer-fieldpreview__step">
                <button type="button" aria-label={t("previewAsPrevious")} onClick={() => step(-1)}>
                  ‹
                </button>
                <button type="button" aria-label={t("previewAsNext")} onClick={() => step(1)}>
                  ›
                </button>
              </span>
            )}
          </span>
        ) : (
          <span>{state.anonymous ? t("fieldsAnonymous") : t("previewNoPeople")}</span>
        )}
        <span>
          {t("previewAnonymousLink")} “{fillPerson(text, undefined).trim()}”
        </span>
      </div>
      <p className="designer-fieldpreview__text">{fillPerson(text, sample?.values)}</p>
    </div>
  );
}

/** A text box with fields and its own small Insert field button (help, page titles, welcome, thank-you, choices). */
export function FieldTextBox(props: FieldTextProps & { language: string; fieldName?: string }) {
  const text = useRef<FieldTextHandle>(null);
  const { language, fieldName: name, ...rest } = props;

  return (
    <span className="designer-fieldbox">
      <FieldText ref={text} {...rest} />
      <InsertField t={props.t} language={language} compact label={props.t("insertFieldIn", { field: name ?? props["aria-label"] })} onPick={(key) => text.current?.insert(key)} />
    </span>
  );
}

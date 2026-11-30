// SPDX-License-Identifier: AGPL-3.0-only
// The privacy notice in the designer (AWK-101): its card on the canvas and its settings in the inspector.
import { contactQuestionIds, privacyPlaceholders, type LanguageCode, type PrivacyMode, type Question, type SurveyDefinition } from "@askwerk/schema";
import { Checkbox, RadioGroup, Switch, useDismiss } from "@askwerk/ui";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { answerable } from "./logicModel";
import { allQuestions, questionNumbers } from "./state";
import { displayText, languageName, type RegionProps } from "./text";

const placeholderPattern = new RegExp(`(${privacyPlaceholders.map((placeholder) => placeholder.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`);

/** The template's placeholders still in a text, each time it appears. */
export function placeholdersIn(text: string | undefined): string[] {
  return (text ?? "").split(placeholderPattern).filter((part, index) => index % 2 === 1);
}

/** The placeholders still in the notice's heading and text in one language. */
export function noticePlaceholders(notice: Question, language: LanguageCode): string[] {
  return [...placeholdersIn(notice.text[language]), ...placeholdersIn(notice.notice?.[language])];
}

/** "Q2", "Q2 and Q3", "Q2, Q3 and Q4". */
export function listText(t: RegionProps["t"], items: readonly string[]): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} ${t("listAnd")} ${items.at(-1)}`;
}

/** The notice's text with each placeholder left as a tinted chip; a chip is a button when it can be replaced here. */
function marked(text: string, chip?: (placeholder: string, index: number) => ReactNode): ReactNode[] {
  return text.split(placeholderPattern).map((part, index) =>
    index % 2 === 1 ? (
      <mark key={index} className="designer-ph">
        {chip === undefined ? part : chip(part, index)}
      </mark>
    ) : (
      part
    ),
  );
}

/** The template's link placeholders, e.g. "[Link to the privacy policy]", ask for a web address. */
const isLink = (placeholder: string) => placeholder.startsWith("[Link");

type ReplaceBoxProps = Pick<RegionProps, "t"> & {
  language: LanguageCode;
  placeholder: string;
  at: { top: number; left: number };
  onReplace: (value: string) => void;
  onClose: (refocus: boolean) => void;
};

/** The box under a clicked placeholder: what is typed goes in its place everywhere in the notice, in the language being edited. */
function ReplaceBox({ t, language, placeholder, at, onReplace, onClose }: ReplaceBoxProps) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState("");
  const empty = value.trim() === "";
  const replace = () => !empty && onReplace(value.trim());

  // A click outside closes it; Escape closes it and gives the focus back to the placeholder.
  useDismiss(true, root, onClose);

  return (
    <div ref={root} className="designer-ph-box" role="dialog" aria-labelledby={`${id}-title`} style={{ top: at.top, left: at.left }} onClick={(event) => event.stopPropagation()}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          replace();
        }}
      >
        <h4 className="designer-ph-box__title" id={`${id}-title`}>
          {t("privacyReplaceTitle", { placeholder })}
        </h4>
        <p className="designer-ph-box__hint" id={`${id}-hint`}>
          {t("privacyReplaceWhere", { language: languageName(t, language) })}
        </p>
        <input
          className="designer-input designer-input--text designer-ph-box__field"
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-hint`}
          autoFocus
          value={value}
          {...(isLink(placeholder) && { placeholder: t("privacyReplaceLink") })}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              replace();
            }
          }}
        />
        <div className="designer-ph-box__buttons">
          <button type="button" className="designer-button designer-button--quiet" onClick={() => onClose(true)}>
            {t("cancel")}
          </button>
          <button type="submit" className="designer-button designer-button--primary" disabled={empty}>
            {t("privacyReplace")}
          </button>
        </div>
      </form>
    </div>
  );
}

/** The short line under the card naming what the respondent does. */
function modeLine(t: RegionProps["t"], definition: SurveyDefinition, notice: Question): string {
  const mode = notice.privacy?.mode ?? "inform";

  if (mode === "inform") {
    return t("privacyModeInform");
  }

  if (mode === "required") {
    return t("privacyModeRequired");
  }

  const numbers = questionNumbers(definition);
  const contacts = contactQuestionIds(definition, notice).map((id) => `Q${numbers.get(id) ?? ""}`);

  return contacts.length === 0 ? t("privacyModeContactNone") : t(contacts.length === 1 ? "privacyModeContactOne" : "privacyModeContact", { questions: listText(t, contacts) });
}

/** The notice on the canvas as respondents see it; it is edited in the inspector, and a placeholder of the selected notice is replaced by a click on it. */
export function PrivacyCardBody({ t, state, dispatch, question, selected }: Pick<RegionProps, "t" | "state" | "dispatch"> & { question: Question; selected: boolean }) {
  const { definition, language } = state;
  const heading = displayText(question.text, language, definition);
  const notice = displayText(question.notice, language, definition) ?? "";
  const agree = displayText(question.privacy?.agree, language, definition) ?? "";
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<{ index: number; placeholder: string; top: number; left: number } | null>(null);
  // After Replace the chip is gone: the focus goes to the next placeholder left (this many chips in), else the first, else the heading.
  const focusNext = useRef<number | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (focusNext.current === null) {
      return;
    }

    const chips = root.current?.querySelectorAll<HTMLButtonElement>("[data-ph]") ?? [];
    const target = chips[focusNext.current] ?? chips[0] ?? headingRef.current;

    focusNext.current = null;
    target?.focus();
  }, [notice]);
  // Only the notice's own text in the language being edited is replaced, not the default language's shown in its place.
  const editable = selected && (question.notice?.[language] ?? "") !== "";

  function openAt(button: HTMLButtonElement, placeholder: string, index: number) {
    const box = root.current?.getBoundingClientRect();
    const chip = button.getBoundingClientRect();
    const top = box === undefined ? 0 : chip.bottom - box.top + 6;
    const left = box === undefined ? 0 : Math.max(0, Math.min(chip.left - box.left, box.width - 340));

    setOpen({ index, placeholder, top, left });
  }

  function close(refocus: boolean) {
    const index = open?.index;

    setOpen(null);
    if (refocus && index !== undefined) {
      root.current?.querySelector<HTMLButtonElement>(`[data-ph="${index}"]`)?.focus();
    }
  }

  const chip = (placeholder: string, index: number) => (
    <button
      type="button"
      className={`designer-ph__button${open?.index === index ? " designer-ph__button--on" : ""}`}
      data-ph={index}
      aria-label={t("privacyReplaceTitle", { placeholder })}
      aria-haspopup="dialog"
      aria-expanded={open?.index === index}
      onClick={(event) => {
        event.stopPropagation();
        openAt(event.currentTarget, placeholder, index);
      }}
    >
      {placeholder}
    </button>
  );

  return (
    <div className="designer-privacy" ref={root}>
      <h3 className="designer-card__title" ref={headingRef} tabIndex={-1}>
        {heading ?? t("untitled")}
      </h3>
      <p className="designer-privacy__notice">{marked(notice, editable ? chip : undefined)}</p>
      {editable && open !== null && (
        <ReplaceBox
          key={open.index}
          t={t}
          language={language}
          placeholder={open.placeholder}
          at={open}
          onClose={close}
          onReplace={(value) => {
            const before = placeholdersIn(notice).slice(0, (open.index - 1) / 2);

            focusNext.current = before.filter((each) => each !== open.placeholder).length;
            setOpen(null);
            dispatch({ type: "replacePrivacyPlaceholder", questionId: question.id, language, placeholder: open.placeholder, value });
          }}
        />
      )}
      {question.privacy?.mode !== undefined && question.privacy.mode !== "inform" && (
        <div className="designer-privacy__switch">
          <Switch label={agree} checked={false} disabled onChange={() => undefined} />
        </div>
      )}
      <p className="designer-privacy__mode">{modeLine(t, definition, question)}</p>
    </div>
  );
}

/** The notice's settings: heading, notice, what the respondent does, the switch label and the contact questions. */
export function PrivacySettings({ t, state, dispatch, question }: RegionProps & { question: Question }) {
  const { language } = state;
  const id = useId();
  const mode = question.privacy?.mode ?? "inform";
  const left = noticePlaceholders(question, language);
  const patch = (fields: Partial<Question>) => dispatch({ type: "patch", questionId: question.id, patch: fields });

  return (
    <>
      <div className="designer-field">
        <label className="designer-label" htmlFor={`${id}-heading`}>
          {t("privacyHeading")}
        </label>
        <input
          id={`${id}-heading`}
          className="designer-input designer-input--text"
          value={question.text[language] ?? ""}
          onChange={(event) => dispatch({ type: "setText", questionId: question.id, field: "text", language, value: event.target.value })}
        />
      </div>
      <div className="designer-field">
        <label className="designer-label" htmlFor={`${id}-notice`}>
          {t("privacyNotice")}
        </label>
        <textarea
          id={`${id}-notice`}
          className="designer-input designer-input--text designer-privacy__text"
          rows={8}
          value={question.notice?.[language] ?? ""}
          onChange={(event) => patch({ notice: { ...question.notice, [language]: event.target.value } })}
        />
      </div>
      <div className="designer-privacy__modes">
        <RadioGroup<PrivacyMode>
          legend={t("privacyDoes")}
          value={mode}
          options={[
            { value: "inform", label: t("privacyInform"), hint: t("privacyInformHint") },
            { value: "required", label: t("privacyRequired"), hint: t("privacyRequiredHint") },
            { value: "contact", label: t("privacyContact"), hint: t("privacyContactHint") },
          ]}
          onChange={(next) => dispatch({ type: "setPrivacyMode", questionId: question.id, mode: next })}
        />
      </div>
      {mode !== "inform" && (
        <div className="designer-field">
          <label className="designer-label" htmlFor={`${id}-agree`}>
            {t("privacyAgree")}
          </label>
          <input
            id={`${id}-agree`}
            className="designer-input designer-input--text"
            value={question.privacy?.agree?.[language] ?? ""}
            onChange={(event) => question.privacy !== undefined && patch({ privacy: { ...question.privacy, agree: { ...question.privacy.agree, [language]: event.target.value } } })}
          />
        </div>
      )}
      {mode === "contact" && <ContactQuestions t={t} state={state} dispatch={dispatch} question={question} />}
      <div role="status" aria-live="polite">
        {left.length > 0 && (
          <p className="designer-problems designer-privacy__left">
            {t(left.length === 1 ? "privacyPlaceholdersLeftOne" : "privacyPlaceholdersLeft", { count: left.length, language: languageName(t, language) })}
          </p>
        )}
      </div>
    </>
  );
}

/** The later questions that can be answered: email and phone ones always ticked, the others to tick. */
function ContactQuestions({ t, state, dispatch, question }: RegionProps & { question: Question }) {
  const { definition, language } = state;
  const all = allQuestions(definition);
  const later = all.slice(all.findIndex((each) => each.id === question.id) + 1).filter(answerable);
  const numbers = questionNumbers(definition);
  const ticked = question.privacy?.contact ?? [];
  const always = (each: Question) => (each.type === "short-text" && (each.format === "email" || each.format === "phone") ? each.format : undefined);

  return (
    <fieldset className="aw-radios designer-privacy__contacts">
      <legend className="aw-label">{t("privacyContacts")}</legend>
      {later.length === 0 && <p className="designer-note">{t("privacyContactsNone")}</p>}
      {later.map((each) => {
        const kind = always(each);
        const label = `Q${numbers.get(each.id) ?? ""} · ${displayText(each.text, language, definition) ?? t("untitled")}`;

        return (
          <Checkbox
            key={each.id}
            label={label}
            checked={kind !== undefined || ticked.includes(each.id)}
            disabled={kind !== undefined}
            {...(kind !== undefined && { hint: t("privacyAlways", { kind: t(kind === "email" ? "kindEmail" : "kindPhone") }) })}
            onChange={(on) =>
              dispatch({ type: "setPrivacyContact", questionId: question.id, ids: on ? [...ticked, each.id] : ticked.filter((id) => id !== each.id) })
            }
          />
        );
      })}
    </fieldset>
  );
}

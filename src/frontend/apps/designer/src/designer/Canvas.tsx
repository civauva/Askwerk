// SPDX-License-Identifier: AGPL-3.0-only
import { ConfirmDialog } from "@askwerk/ui";
import {
  createTranslator,
  fileKindNames,
  joinWithOr,
  privacyNoticeOf,
  uploadCount,
  uploadKinds,
  type Question,
  type QuestionType,
  type Translate,
} from "@askwerk/schema";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { DropLine, Lift, useMoves } from "./drag";
import { designerMessages, type DesignerMessageKey } from "./messages";
import {
  FieldInline,
  FieldPreview,
  FieldText,
  FieldTextBox,
  fieldName,
  InsertField,
  PersonIcon,
  type FieldTextHandle,
} from "./personFields";
import { rulesUsing } from "./logicModel";
import { conditionsText } from "./logicText";
import { allQuestions, questionNumbers } from "./state";
import { displayText, languageName, textIn, type RegionProps } from "./text";
import { ImageButton, useImages } from "./images";
import { TypeMenu } from "./TypeMenu";
import { DeletePageDialog, pageName } from "./Outline";
import { useFocusBack } from "./focusBack";
import { PrivacyCardBody } from "./privacy";

type CanvasProps = RegionProps & {
  typeNames: Record<QuestionType, string>;
  newId: () => string;
  grid: boolean;
  onGridChange: (grid: boolean) => void;
  /** What the import from another tool left to check (AWK-123, W67 C), above the first page. */
  note?: ReactNode;
  /** Create → Look (W23): the survey as respondents see it, in place of the pages. */
};

/** Where a new question goes: the page, and the question it follows (null = first on the page). */
type InsertTarget = { pageId: string; afterQuestionId: string | null };

/** Centre region: the survey as respondents see it, edited inline; the grid is optional and off by default (M1, M2). */
export function Canvas({
  t,
  typeNames,
  state,
  dispatch,
  newId,
  grid,
  onGridChange,
  note,
}: CanvasProps) {
  const { definition, language } = state;
  const [target, setTarget] = useState<InsertTarget | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  useFocusBack(deleting !== null);
  const [focusId, setFocusId] = useState<string | null>(null);

  const numbers = questionNumbers(definition);
  // The latest state for the stable "next missing" callback, so cards that did not change need not draw again.
  const latest = useRef(state);
  latest.current = state;
  const onNextMissing = useCallback(
    (questionId: string) => {
      const next = nextMissing(latest.current, questionId);

      if (next === undefined) {
        return false;
      }

      dispatch({ type: "select", questionId: next });
      setFocusId(next);
      return true;
    },
    [dispatch],
  );
  // After a delete the focus goes to the question that is selected next, not to the page (AWK-99).
  const onDelete = useCallback(
    (questionId: string) => {
      const all = allQuestions(latest.current.definition);
      const index = all.findIndex((question) => question.id === questionId);

      dispatch({ type: "deleteQuestion", questionId });
      setFocusId((all[index + 1] ?? all[index - 1])?.id ?? null);
    },
    [dispatch],
  );
  // Drag a grip or press Alt+↑/↓ on it to move pages and questions (W34), as in the page list.
  const main = useRef<HTMLElement>(null);
  const moves = useMoves({ t, state, dispatch }, main);
  const latestMoves = useRef(moves);
  latestMoves.current = moves;
  // Stable, so cards that did not change need not draw again.
  const grip = useMemo<CardGrip>(
    () => ({
      onPointerDown: (event, questionId, label) =>
        latestMoves.current.start(event, "question", questionId, label),
      onKeyDown: (event, questionId) =>
        latestMoves.current.onKeyDown(event, "question", questionId),
    }),
    [],
  );
  // A question or page chosen elsewhere (the outline, Add page, Undo) comes into view (AWK-99).
  const { selectedQuestionId, selectedPageId } = state;

  useEffect(() => {
    const [selector, id] =
      selectedQuestionId !== null
        ? ["[data-card-id]", selectedQuestionId]
        : ['[data-drop-kind="page"]', selectedPageId];
    const element = id
      ? [...(main.current?.querySelectorAll<HTMLElement>(selector) ?? [])].find(
          (found) => (found.dataset.cardId ?? found.dataset.dropId) === id,
        )
      : undefined;

    element?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [selectedQuestionId, selectedPageId]);
  const firstPage = definition.pages[0];
  const isEmpty = allQuestions(definition).length === 0;

  function pick(questionType: QuestionType, extra?: Partial<Question>) {
    if (target === null) {
      return;
    }

    const id = newId();
    dispatch({
      type: "addQuestion",
      questionType,
      pageId: target.pageId,
      afterQuestionId: target.afterQuestionId,
      newId: id,
      ...(extra !== undefined && { extra }),
    });
    setFocusId(id);
    setTarget(null);
  }

  const isTarget = (pageId: string, afterQuestionId: string | null) =>
    target !== null &&
    target.pageId === pageId &&
    target.afterQuestionId === afterQuestionId;
  const menu = (
    <TypeMenu
      t={t}
      typeNames={typeNames}
      privacyTaken={privacyNoticeOf(definition) !== undefined}
      onPick={pick}
      onClose={() => setTarget(null)}
    />
  );

  return (
    <main
      ref={main}
      className={`designer-canvas${grid ? " designer-canvas--grid" : ""}`}
      aria-label={t("canvas")}
    >
      <div
        className="designer-canvas__scroll"
        data-drag-scroll
        data-help="canvas"
      >
        {!state.settings && state.edge === "welcome" && (
          <WelcomePage t={t} state={state} dispatch={dispatch} />
        )}
        {!state.settings && state.edge === "end" && (
          <ThankYouPage t={t} state={state} dispatch={dispatch} />
        )}
        {!state.settings &&
        (state.edge === "welcome" || state.edge === "end") ? null : (
          <>
            {note}
            {!state.settings && isEmpty && firstPage !== undefined && (
              <div className="designer-empty">
                <span className="designer-meta">{t("emptyMeta")}</span>
                <h2>{t("emptyTitle")}</h2>
                <p>{t("emptyText")}</p>
                <div>
                  <button
                    type="button"
                    className="designer-button designer-button--primary"
                    onClick={() =>
                      setTarget({ pageId: firstPage.id, afterQuestionId: null })
                    }
                  >
                    {t("addFirst")}
                  </button>
                </div>
                {isTarget(firstPage.id, null) && menu}
              </div>
            )}
            {!state.settings &&
              !isEmpty &&
              definition.pages.map((page, pageIndex) => {
                const last = page.questions.at(-1)?.id ?? null;
                const title = displayText(page.title, language, definition);
                const pageLabel = `${String(pageIndex + 1).padStart(2, "0")} · ${pageName(t, page, pageIndex, language, definition)}`;

                return (
                  <div
                    key={page.id}
                    className="designer-page"
                    data-drop-kind="page"
                    data-drop-id={page.id}
                    data-lifted={moves.lifted(page.id) ? "true" : undefined}
                  >
                    {moves.mark("page", page.id) === "before" && <DropLine />}
                    <div
                      className="designer-page__head"
                      data-drop-kind="page-start"
                      data-drop-id={page.id}
                    >
                      {/* The page's heading for screen readers: the outline beside it may step aside for the preview. */}
                      <h2 className="designer-visually-hidden">{pageLabel}</h2>
                      <button
                        type="button"
                        className="designer-grip"
                        data-grip
                        data-move={`page:${page.id}`}
                        aria-label={t("movePageGrip", {
                          number: pageIndex + 1,
                        })}
                        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                        onPointerDown={(event) =>
                          moves.start(event, "page", page.id, pageLabel)
                        }
                        onKeyDown={(event) =>
                          moves.onKeyDown(event, "page", page.id)
                        }
                      />
                      {state.selectedPageId === page.id ? (
                        <div className="designer-page__progress designer-page__progress--selected">
                          <span>
                            {t("pageProgress", {
                              number: pageIndex + 1,
                              total: definition.pages.length,
                            })}
                          </span>
                          <FieldTextBox
                            t={t}
                            language={language}
                            className="designer-page__title"
                            data-page-title={page.id}
                            aria-label={t("pageTitle")}
                            placeholder={t("page", { number: pageIndex + 1 })}
                            value={page.title?.[language] ?? ""}
                            onChange={(value) =>
                              dispatch({
                                type: "setPageTitle",
                                pageId: page.id,
                                language,
                                value,
                              })
                            }
                          />
                          <span className="designer-page__tools">
                            <button
                              type="button"
                              className="designer-action"
                              onClick={() =>
                                dispatch({
                                  type: "duplicatePage",
                                  pageId: page.id,
                                  newId: newId(),
                                  questionIds: page.questions.map(() =>
                                    newId(),
                                  ),
                                })
                              }
                            >
                              <DuplicateGlyph />
                              {t("pageDuplicateButton")}
                            </button>
                            {definition.pages.length > 1 && (
                              <button
                                type="button"
                                className="designer-action designer-action--danger"
                                onClick={() => setDeleting(page.id)}
                              >
                                <DeleteGlyph />
                                {t("pageDelete")}
                              </button>
                            )}
                          </span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="designer-page__progress"
                          aria-label={`${t("pageOf", { number: pageIndex + 1, total: definition.pages.length })}${title !== undefined ? ` · ${title}` : ""}`}
                          onClick={() =>
                            dispatch({ type: "selectPage", pageId: page.id })
                          }
                        >
                          <span>
                            {t("pageProgress", {
                              number: pageIndex + 1,
                              total: definition.pages.length,
                            })}
                            {title !== undefined && ` · ${title}`}
                          </span>
                          <span>
                            {String(pageIndex + 1).padStart(2, "0")} /{" "}
                            {String(definition.pages.length).padStart(2, "0")}
                          </span>
                        </button>
                      )}
                    </div>
                    {moves.mark("page-start", page.id) === "start" && (
                      <DropLine />
                    )}
                    <div className="designer-ruler" aria-hidden="true">
                      <i
                        style={{
                          width: `${((pageIndex + 1) / definition.pages.length) * 100}%`,
                        }}
                      />
                    </div>
                    {page.questions.map((question) => (
                      <div
                        key={question.id}
                        className="designer-page__slot"
                        data-drop-kind="question"
                        data-drop-id={question.id}
                      >
                        {moves.mark("question", question.id) === "before" && (
                          <DropLine />
                        )}
                        <QuestionCard
                          t={t}
                          typeNames={typeNames}
                          state={state}
                          dispatch={dispatch}
                          question={question}
                          number={numbers.get(question.id) ?? 0}
                          focus={question.id === focusId}
                          newId={newId}
                          onNextMissing={onNextMissing}
                          onDelete={onDelete}
                          lifted={moves.lifted(question.id)}
                          grip={grip}
                        />
                        {moves.mark("question", question.id) === "after" && (
                          <DropLine />
                        )}
                        {question.id === state.selectedQuestionId &&
                          question.id !== last && (
                            <div className="designer-insert">
                              <button
                                type="button"
                                aria-label={t("insertHere")}
                                onClick={() =>
                                  setTarget({
                                    pageId: page.id,
                                    afterQuestionId: question.id,
                                  })
                                }
                              >
                                +
                              </button>
                              <span aria-hidden="true">
                                {t("insertHereShort")}
                              </span>
                            </div>
                          )}
                        {question.id !== last &&
                          isTarget(page.id, question.id) &&
                          menu}
                      </div>
                    ))}
                    <div className="designer-page__add">
                      <button
                        type="button"
                        className="designer-button designer-button--quiet"
                        data-help="add-question"
                        onClick={() =>
                          setTarget({ pageId: page.id, afterQuestionId: last })
                        }
                      >
                        {t("addQuestion")}
                      </button>
                      {isTarget(page.id, last) && menu}
                    </div>
                    {moves.mark("page", page.id) === "after" && <DropLine />}
                  </div>
                );
              })}
          </>
        )}
        {deleting !== null &&
          (() => {
            const index = definition.pages.findIndex(
              (page) => page.id === deleting,
            );
            const page = definition.pages[index];

            return page === undefined ? null : (
              <DeletePageDialog
                t={t}
                title={pageName(t, page, index, language, definition)}
                questions={page.questions.length}
                onCancel={() => setDeleting(null)}
                onDelete={() => {
                  setDeleting(null);
                  dispatch({ type: "deletePage", pageId: page.id });
                }}
              />
            );
          })()}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={grid}
        className="designer-grid-toggle"
        onClick={() => onGridChange(!grid)}
      >
        <i aria-hidden="true" />
        {t("grid")}
      </button>
      <Lift drag={moves.drag} />
      {moves.live}
    </main>
  );
}

/** The welcome and thank-you pages as respondents see them, their texts edited in place (AWK-22, W9 A, M5 A). */
/** The welcome page, picked in the page list (W23; was in the settings, W9 A). */
function WelcomePage({ t, state, dispatch }: RegionProps) {
  const { definition, language } = state;
  // Placeholders show what respondents get when a text is left empty: the runner's text in the editing language.
  const standard = createTranslator(
    designerMessages,
    language === "de" ? "de" : "en",
  );
  const welcomeOn = definition.welcome?.enabled !== false;
  const text = (field: "welcomeTitle" | "welcomeText", value: string) =>
    dispatch({ type: "setSurveyText", field, language, value });

  return (
    <div className="designer-page">
      <section
        className={`designer-welcome${welcomeOn ? "" : " designer-welcome--off"}`}
        aria-label={t("welcomePage")}
      >
        <div className="designer-welcome__kick">
          <span>{t("welcomeKick")}</span>
          <span>{language.toUpperCase()}</span>
        </div>
        {welcomeOn ? (
          <>
            <FieldTextBox
              t={t}
              language={language}
              className="designer-welcome__title"
              aria-label={t("welcomeTitle")}
              placeholder={standard("welcomeTitlePlaceholder")}
              value={definition.welcome?.title?.[language] ?? ""}
              onChange={(value) => text("welcomeTitle", value)}
            />
            <FieldTextBox
              t={t}
              language={language}
              multiline
              className="designer-welcome__text"
              aria-label={t("welcomeText")}
              placeholder={standard("welcomeTextPlaceholder")}
              value={definition.welcome?.text?.[language] ?? ""}
              onChange={(value) => text("welcomeText", value)}
            />
            <div>
              <span className="designer-welcome__start" aria-hidden="true">
                {standard("welcomeStart")}
              </span>
            </div>
          </>
        ) : (
          <p className="designer-note">{t("welcomeOff")}</p>
        )}
      </section>
    </div>
  );
}

/** The thank-you page, picked in the page list (W23). */
function ThankYouPage({ t, state, dispatch }: RegionProps) {
  const { definition, language } = state;
  const standard = createTranslator(
    designerMessages,
    language === "de" ? "de" : "en",
  );

  return (
    <div className="designer-page">
      <section className="designer-thanks" aria-label={t("endKick")}>
        <span className="designer-welcome__kick">{t("endKick")}</span>
        <FieldTextBox
          t={t}
          language={language}
          className="designer-thanks__text"
          aria-label={t("endText")}
          placeholder={standard("endDefault")}
          value={definition.endPage?.text[language] ?? ""}
          onChange={(value) =>
            dispatch({
              type: "setSurveyText",
              field: "endText",
              language,
              value,
            })
          }
        />
        <p className="designer-note">{t("endNote")}</p>
      </section>
    </div>
  );
}

/** The grip on a card: drag it, or Alt+↑/↓ on it (W34). */
type CardGrip = {
  onPointerDown: (
    event: PointerEvent<HTMLElement>,
    questionId: string,
    label: string,
  ) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>, questionId: string) => void;
};

type QuestionCardProps = RegionProps & {
  /** The card is being dragged; its place shows as a faint outline. */
  lifted: boolean;
  grip: CardGrip;
  typeNames: Record<QuestionType, string>;
  question: Question;
  number: number;
  focus: boolean;
  newId: () => string;
  /** Selects the next question after this one whose text is missing in the editing language; false when there is none. */
  onNextMissing: (questionId: string) => boolean;
  onDelete: (questionId: string) => void;
};

/** The next question (wrapping around) whose text is missing in the editing language but exists in the default language. */
function nextMissing(
  state: CanvasProps["state"],
  currentId: string,
): string | undefined {
  const { definition, language } = state;

  if (language === definition.defaultLanguage) {
    return undefined;
  }

  const questions = allQuestions(definition);
  const start = questions.findIndex((question) => question.id === currentId);
  const ordered = [...questions.slice(start + 1), ...questions.slice(0, start)];

  return ordered.find(
    (question) =>
      textIn(question.text, language) === undefined &&
      textIn(question.text, definition.defaultLanguage) !== undefined,
  )?.id;
}

/** A card draws again only when its question, number, selection, focus or the editing language changed. */
const QuestionCard = memo(QuestionCardView, (before, after) => {
  const selected = (props: QuestionCardProps) =>
    props.state.selectedQuestionId === props.question.id;

  return (
    before.question === after.question &&
    before.number === after.number &&
    before.focus === after.focus &&
    before.lifted === after.lifted &&
    before.grip === after.grip &&
    before.t === after.t &&
    before.typeNames === after.typeNames &&
    before.onNextMissing === after.onNextMissing &&
    before.onDelete === after.onDelete &&
    selected(before) === selected(after) &&
    before.state.language === after.state.language &&
    before.state.definition.languages === after.state.definition.languages &&
    before.state.definition.defaultLanguage ===
      after.state.definition.defaultLanguage
  );
});

function QuestionCardView({
  t,
  typeNames,
  state,
  dispatch,
  question,
  number,
  focus,
  newId,
  onNextMissing,
  onDelete,
  lifted,
  grip,
}: QuestionCardProps) {
  const { definition, language } = state;
  const selected = question.id === state.selectedQuestionId;
  const own = textIn(question.text, language);
  const source = textIn(question.text, definition.defaultLanguage);
  const untranslated =
    own === undefined &&
    source !== undefined &&
    language !== definition.defaultLanguage;
  const isBlock = question.type === "text-block";
  const isImage = question.type === "image";
  const isPrivacy = question.type === "privacy";
  const translating = language !== definition.defaultLanguage;
  const kind = isBlock
    ? t("blockLabel")
    : isImage
      ? t("imageLabel")
      : isPrivacy
        ? t("privacyLabel")
        : `Q${number}`;
  // A variable that only repeats the number is not said twice ("Q2", not "Q2 · Q2", AWK-100).
  const label =
    question.variable.toUpperCase() === kind.toUpperCase()
      ? kind
      : `${kind} · ${question.variable}`;
  const [deleting, setDeleting] = useState(false);
  const uses = rulesUsing(definition, question.id);

  return (
    <>
      <article
        className={`designer-card${isPrivacy ? " designer-card--privacy" : ""}${selected ? " designer-card--selected" : ""}${untranslated ? " designer-card--missing" : ""}`}
        aria-label={label}
        data-card-id={question.id}

        data-lifted={lifted ? "true" : undefined}
        onClick={() =>
          !selected && dispatch({ type: "select", questionId: question.id })
        }
      >
        <div className="designer-card__number">
          <span>
            <button
              type="button"
              className="designer-grip"
              data-grip
              data-move={`question:${question.id}`}
              aria-label={t("moveQuestionGrip", { name: label })}
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
              onPointerDown={(event) =>
                grip.onPointerDown(
                  event,
                  question.id,
                  displayText(question.text, language, definition) ?? label,
                )
              }
              onKeyDown={(event) => grip.onKeyDown(event, question.id)}
            />
            {isPrivacy ? t("privacyTag") : label}
          </span>
          {untranslated && (
            <span className="designer-badge">{t("translationMissing")}</span>
          )}
          {!untranslated && question.required && <span>★ {t("required")}</span>}
        </div>
        {question.startsWith !== undefined && (
          <p className="designer-logic__badge designer-start__badge">
            <PersonIcon />{" "}
            {t("startsBadge", {
              field: fieldName(t, question.startsWith.field),
            })}
          </p>
        )}
        {question.showWhen !== undefined && (
          <p className="designer-logic__badge">
            {t("logicBadge", {
              conditions: conditionsText(
                t,
                question.showWhen,
                definition,
                language,
              ),
            })}
          </p>
        )}
        {untranslated && (
          <p className="designer-card__source">
            {t("sourceText", {
              language: languageName(t, definition.defaultLanguage),
              text: source,
            })}
          </p>
        )}
        {isPrivacy ? (
          <PrivacyCardBody
            t={t}
            state={state}
            dispatch={dispatch}
            question={question}
            selected={selected}
          />
        ) : isImage ? (
          <ImageCardBody
            t={t}
            state={state}
            dispatch={dispatch}
            question={question}
            selected={selected}
          />
        ) : selected ? (
          isBlock ? (
            <FieldTextBox
              t={t}
              language={language}
              multiline
              className="designer-card__block-input"
              aria-label={t("blockText")}
              autoFocus={focus}
              value={own ?? ""}
              onChange={(value) =>
                dispatch({
                  type: "setText",
                  questionId: question.id,
                  field: "text",
                  language,
                  value,
                })
              }
            />
          ) : (
            <>
              <TitleInput
                t={t}
                language={language}
                aria-label={t("questionText")}
                placeholder={t("questionTextIn", {
                  language: languageName(t, language),
                })}
                autoFocus={focus}
                onKeyDown={(event) => {
                  if (
                    event.key === "Tab" &&
                    !event.shiftKey &&
                    translating &&
                    onNextMissing(question.id)
                  ) {
                    event.preventDefault();
                  }
                }}
                value={own ?? ""}
                onChange={(value) =>
                  dispatch({
                    type: "setText",
                    questionId: question.id,
                    field: "text",
                    language,
                    value,
                  })
                }
              />
              <FieldPreview t={t} text={own ?? ""} />
              <FieldTextBox
                t={t}
                language={language}
                className="designer-card__help-input"
                aria-label={t("helpText")}
                placeholder={t("helpPlaceholder")}
                value={textIn(question.help, language) ?? ""}
                onChange={(value) =>
                  dispatch({
                    type: "setText",
                    questionId: question.id,
                    field: "help",
                    language,
                    value,
                  })
                }
              />
            </>
          )
        ) : isBlock ? (
          !untranslated && (
            <p className="designer-card__block">
              <FieldInline t={t} text={own} />
            </p>
          )
        ) : (
          !untranslated && (
            <>
              <h3 className="designer-card__title">
                {own === undefined ? (
                  t("untitled")
                ) : (
                  <FieldInline t={t} text={own} />
                )}
                {question.required && (
                  <span className="designer-card__required" aria-hidden="true">
                    {" *"}
                  </span>
                )}
              </h3>
              {textIn(question.help, language) !== undefined && (
                <p className="designer-card__help">
                  <FieldInline t={t} text={textIn(question.help, language)} />
                </p>
              )}
            </>
          )
        )}
        {!isBlock && !isImage && !isPrivacy && question.image !== undefined && (
          <QuestionImagePreview
            question={question}
            language={language}
            definition={definition}
          />
        )}
        {!isBlock && !isImage && !isPrivacy && (
          <AnswerPreview
            t={t}
            state={state}
            dispatch={dispatch}
            question={question}
          />
        )}
        {selected && (
          <div className="designer-card__footer">
            <span>
              {/* The notice shows only its type, as in the mockup (AWK-101). */}
              {typeNames[question.type].toUpperCase()}
              {!isPrivacy && ` · ${question.variable}`}
              {!isPrivacy &&
                question.required &&
                ` · ${t("required").toUpperCase()}`}
            </span>
            {untranslated && (
              <span className="designer-card__hint">{t("nextMissing")}</span>
            )}
          </div>
        )}
        {deleting && (
          <ConfirmDialog
            title={t("deleteQuestionTitle")}
            text={
              uses === 1
                ? t("deleteQuestionUsedOne", { variable: question.variable })
                : t("deleteQuestionUsed", {
                    variable: question.variable,
                    count: uses,
                  })
            }
            cancel={t("cancel")}
            confirm={t("delete")}
            onCancel={() => setDeleting(false)}
            onConfirm={() => {
              setDeleting(false);
              onDelete(question.id);
            }}
          />
        )}
      </article>
      {selected && (
        // Under the card, outside it (AWK-103): buttons with a glyph. A survey has one privacy notice (AWK-101), so no Duplicate.
        <div
          className="designer-card-actions"
          role="group"
          aria-label={t("questionActions", { name: label })}
        >
          {!isPrivacy && (
            <button
              type="button"
              className="designer-action"
              onClick={() =>
                dispatch({
                  type: "duplicateQuestion",
                  questionId: question.id,
                  newId: newId(),
                })
              }
            >
              <DuplicateGlyph />
              {t("questionDuplicate")}
            </button>
          )}
          <button
            type="button"
            className="designer-action designer-action--danger"
            onClick={() =>
              rulesUsing(definition, question.id) > 0
                ? setDeleting(true)
                : onDelete(question.id)
            }
          >
            <DeleteGlyph />
            {t("questionDelete")}
          </button>
        </div>
      )}
    </>
  );
}

/** Duplicate: two sheets (AWK-103). */
function DuplicateGlyph() {
  return (
    <svg
      className="designer-action__glyph"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />
    </svg>
  );
}

/** Delete: a bin (AWK-103). */
function DeleteGlyph() {
  return (
    <svg
      className="designer-action__glyph"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    </svg>
  );
}

/** The survey's drawn faces (W74, AWK-135) as the canvas shows them: grey, from very unhappy (1) to very happy (5). */
const faceMouths = [
  "M16 35 Q24 24 32 35",
  "M17 33 Q24 28.5 31 33",
  "M17 31 Q24 31 31 31",
  "M17 29 Q24 35 31 29",
  "M15 27 Q24 41 33 27",
];

function CanvasFace({ mood }: { mood: number }) {
  return (
    <svg className="designer-face" viewBox="0 0 48 48">
      <circle cx="24" cy="24" r="20" />
      <ellipse cx="17.5" cy="20" rx="2.4" ry="2.8" />
      <ellipse cx="30.5" cy="20" rx="2.4" ry="2.8" />
      <path d={faceMouths[mood - 1]} />
    </svg>
  );
}

/** A still picture of the answer area, so the canvas looks like the survey. */
/**
 * The question's text on the selected card (AWK-100): it wraps and grows with the text, so a long question can be
 * read while it is edited. One paragraph: Enter adds no line break.
 */
function TitleInput({
  t,
  language,
  value,
  onChange,
  onKeyDown,
  ...rest
}: {
  t: Translate<DesignerMessageKey>;
  language: string;
  value: string;
  onChange: (value: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  "aria-label": string;
  placeholder: string;
  autoFocus: boolean;
}) {
  const text = useRef<FieldTextHandle>(null);

  // W73 A: Insert field above the question puts a field where the caret is; the field shows as a pill.
  return (
    <>
      <div className="designer-card__toolbar">
        <InsertField
          t={t}
          language={language}
          onPick={(key) => text.current?.insert(key)}
        />
      </div>
      <FieldText
        ref={text}
        t={t}
        className="designer-card__title-input"
        value={value}
        onKeyDown={onKeyDown}
        onChange={onChange}
        {...rest}
      />
    </>
  );
}

function AnswerPreview({
  t,
  state,
  question,
}: RegionProps & { question: Question }) {
  const { definition, language } = state;
  const { url } = useImages();
  const text = (value: Question["text"] | undefined) =>
    displayText(value, language, definition);
  const ends = (
    <div className="designer-scale__ends">
      <span>{text(question.scale?.minLabel)}</span>
      <span>{text(question.scale?.maxLabel)}</span>
    </div>
  );

  switch (question.type) {
    case "rating":
    case "nps": {
      const min = question.type === "nps" ? 0 : (question.scale?.min ?? 1);
      const max = question.type === "nps" ? 10 : (question.scale?.max ?? 5);
      const steps = Array.from(
        { length: Math.max(0, max - min + 1) },
        (_, index) => min + index,
      );
      const display =
        question.type === "rating"
          ? (question.display ?? "numbers")
          : "numbers";
      const symbol = (step: number, index: number) =>
        display === "stars" ? (
          "★"
        ) : display === "dots" ? (
          <i
            className="designer-scale__dot"
            style={{ width: 10 + index * 2, height: 10 + index * 2 }}
          />
        ) : display === "faces" ? (
          <CanvasFace
            mood={
              steps.length === 3 ? [1, 3, 5][index]! : Math.min(5, index + 1)
            }
          />
        ) : (
          step
        );

      return (
        <div aria-hidden="true">
          <div
            className={`designer-scale designer-scale--${display}`}
            style={{ gridTemplateColumns: `repeat(${steps.length}, 1fr)` }}
          >
            {steps.map((step, index) => (
              <span key={step}>{symbol(step, index)}</span>
            ))}
          </div>
          {ends}
        </div>
      );
    }
    case "slider":
      return (
        <div
          aria-hidden="true"
          className={`designer-slider designer-slider--${question.scale?.look ?? "track"}`}
        >
          <span className="designer-meta">{t("notAnswered")}</span>
          {/* The look in grey (AWK-141): a track, a ruler or rising bars. */}
          {question.scale?.look === "ruler" ||
          question.scale?.look === "bars" ? (
            <span className="designer-slider__marks">
              {Array.from(
                { length: question.scale.look === "ruler" ? 21 : 16 },
                (_, index) => (
                  <i
                    key={index}
                    style={
                      question.scale?.look === "bars"
                        ? { height: `${30 + index * 4.6}%` }
                        : index % 5 === 0
                          ? { height: "100%" }
                          : undefined
                    }
                  />
                ),
              )}
            </span>
          ) : (
            <i className="designer-slider__bar" />
          )}
          <div className="designer-scale__ends">
            <span>
              {question.scale?.min ?? 0} {text(question.scale?.minLabel)}
            </span>
            <span>
              {text(question.scale?.maxLabel)} {question.scale?.max ?? 100}
            </span>
          </div>
        </div>
      );
    case "yes-no":
      return (
        <div aria-hidden="true" className="designer-yesno">
          <span>{text(question.yes?.label) ?? t("yes")}</span>
          <span>{text(question.no?.label) ?? t("no")}</span>
        </div>
      );
    case "dropdown":
      return (
        <div
          aria-hidden="true"
          className="designer-answer designer-answer--select"
        >
          <span>{t("choose")}</span>
          <span>▾</span>
        </div>
      );
    case "ranking":
      // Numbered places with a handle, as respondents order them (AWK-99).
      return (
        <ol
          className="designer-options designer-options--ranking"
          aria-hidden="true"
        >
          {question.options?.map((option, index) => (
            <li key={option.code}>
              <b>{index + 1}</b>
              <FieldInline t={t} text={text(option.label)} />
              <span className="designer-options__handle">⋮⋮</span>
            </li>
          ))}
        </ol>
      );
    case "matrix":
      // Rows by columns, as respondents answer them (AWK-99).
      return (
        <div className="designer-matrix" aria-hidden="true">
          <table>
            <thead>
              <tr>
                <td />
                {question.options?.map((column) => (
                  <th key={column.code}>{text(column.label)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {question.rows?.map((row) => (
                <tr key={row.code}>
                  <th>{text(row.label)}</th>
                  {question.options?.map((column) => (
                    <td key={column.code}>
                      <i className="designer-options__round" />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "single":
    case "multiple":
      return (
        <ul className="designer-options" aria-hidden="true">
          {question.options?.map((option) => (
            <li key={option.code}>
              <i
                className={
                  question.type === "single" ? "designer-options__round" : ""
                }
              />
              {/* Picture choices show their pictures where they are edited, as respondents see them (AWK-100). */}
              {option.image !== undefined && option.image.asset !== "" && (
                <img
                  className="designer-options__picture"
                  src={url(option.image.asset, 160)}
                  alt=""
                />
              )}
              <FieldInline t={t} text={text(option.label)} />
            </li>
          ))}
          {question.other !== undefined && (
            <li>
              <i
                className={
                  question.type === "single" ? "designer-options__round" : ""
                }
              />
              {text(question.other.label)}
              <span className="designer-answer designer-answer--inline" />
            </li>
          )}
        </ul>
      );
    case "date": {
      const mode = question.mode ?? "date";

      return (
        <div aria-hidden="true" className="designer-yesno designer-datefields">
          {mode !== "time" && (
            <span className="designer-answer">{t("datePattern")}</span>
          )}
          {mode !== "date" && (
            <span className="designer-answer">{t("timePattern")}</span>
          )}
        </div>
      );
    }
    case "file": {
      // The drop zone respondents see (AWK-102), with what the question takes.
      const count = uploadCount(question);
      const kinds = joinWithOr(fileKindNames(uploadKinds(question)), t("or"));

      return (
        <div className="designer-upload-drop" aria-hidden="true">
          <span>
            <b>{t("fileChoose")}</b> {t("fileDrop")}
          </span>
          <small>
            {t("fileSummary", {
              kinds,
              count: count === 1 ? t("fileOne") : t("fileMany", { count }),
            })}
          </small>
        </div>
      );
    }
    case "long-text":
      return (
        <div
          className="designer-answer designer-answer--long"
          aria-hidden="true"
        >
          {t("yourAnswer")}
        </div>
      );
    default:
      return (
        <div className="designer-answer" aria-hidden="true">
          {text(question.placeholder) ?? t("yourAnswer")}
        </div>
      );
  }
}

/** An image block on the canvas: the image as respondents see it, the caption edited in place (W10 F1). */
function ImageCardBody({
  t,
  state,
  dispatch,
  question,
  selected,
}: RegionProps & { question: Question; selected: boolean }) {
  const { url } = useImages();
  const { definition, language } = state;
  const image = question.image;
  const caption = textIn(question.text, language);
  const set = (asset: string) =>
    dispatch({
      type: "patch",
      questionId: question.id,
      patch: { image: { ...image, asset } },
    });

  return (
    <div className="designer-image-block">
      {image !== undefined && image.asset !== "" ? (
        <img
          src={url(image.asset, 960)}
          alt={displayText(image.alt, language, definition) ?? ""}
        />
      ) : (
        <p className="designer-note">{t("imageEmpty")}</p>
      )}
      <ImageButton
        label={image === undefined ? t("uploadImage") : t("replaceImage")}
        fileLabel={t("imageFile")}
        onImage={set}
      />
      {selected ? (
        <input
          className="designer-card__help-input"
          aria-label={t("caption")}
          placeholder={t("captionPlaceholder")}
          value={caption ?? ""}
          onChange={(event) =>
            dispatch({
              type: "setText",
              questionId: question.id,
              field: "text",
              language,
              value: event.target.value,
            })
          }
        />
      ) : (
        caption !== undefined && (
          <p className="designer-card__help">{caption}</p>
        )
      )}
    </div>
  );
}

/** The image that goes with a question, small, as on the respondent's page. */
function QuestionImagePreview({
  question,
  language,
  definition,
}: {
  question: Question;
  language: string;
  definition: RegionProps["state"]["definition"];
}) {
  const { url } = useImages();
  const image = question.image!;

  return image.asset === "" ? null : (
    <img
      className="designer-question-image"
      src={url(image.asset, 480)}
      alt={displayText(image.alt, language, definition) ?? ""}
    />
  );
}

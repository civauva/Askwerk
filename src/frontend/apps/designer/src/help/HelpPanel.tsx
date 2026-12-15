// SPDX-License-Identifier: AGPL-3.0-only
import "./help.css";
import { createTranslator, type Locale, type Translate } from "@askwerk/schema";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { inline, Markdown } from "../developers/markdown";
import { guideAddress, guideSections, helpEntryOf, type GuideSection, type HelpPoint } from "./content";
import type { HelpFacts } from "./HelpContext";
import { helpMessages, type HelpMessageKey } from "./messages";
import { addressOf, helpPages, type HelpPage } from "./pages";
import { searchGuide } from "./search";

type View = { kind: "home" } | { kind: "answer"; question: string; id: string | null } | { kind: "parts" } | { kind: "shortcuts" };

export type HelpPanelProps = {
  id: string;
  locale: Locale;
  page: HelpPage;
  facts: HelpFacts;
  /** The organisation's name, for "ask an owner of …". */
  organisation: string;
  /** The open survey, for Go there to one of its screens. */
  surveyId: string | null;
  onNavigate: (path: string) => void;
  onClose: () => void;
  /** The guide; the bundled one by default. */
  sections?: readonly GuideSection[];
};

/**
 * Help (AWK-128, W72): where you are, the next step, what you can do here with Show me, Ask the guide, and the parts
 * of the page. It follows the page; the page stays usable beside it.
 */
export function HelpPanel({ id, locale, page, facts, organisation, surveyId, onNavigate, onClose, sections = guideSections() }: HelpPanelProps) {
  const t = useMemo(() => createTranslator(helpMessages, locale), [locale]);
  const entry = helpEntryOf(page, locale);
  const [view, setView] = useState<View>({ kind: "home" });
  const [showing, setShowing] = useState<HelpPoint | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [lit, setLit] = useState<number | null>(null);
  // A new page starts on its own help.
  useEffect(() => {
    setView({ kind: "home" });
    setShowing(null);
    setMissing(null);
  }, [page]);

  const ask = (question: string, id: string | null = null) => setView({ kind: "answer", question, id });
  const home = () => setView({ kind: "home" });
  const show = (point: HelpPoint) => {
    setMissing(null);
    setShowing(point);
  };
  const go = (target: string) => {
    const address = (helpPages as readonly string[]).includes(target) ? addressOf(target as HelpPage, surveyId) : null;

    if (address !== null) {
      onNavigate(address);
    }
  };

  return (
    <aside
      id={id}
      className="help-panel"
      aria-label={t("help")}
      onKeyDown={(event) => {
        // Esc closes Help, unless it is ending Show me or the parts first.
        if (event.key === "Escape" && showing === null && view.kind !== "parts" && !event.defaultPrevented) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="help-panel__head">
        <h2>{t("help")}</h2>
        <kbd className="help-panel__key">F1</kbd>
        <button type="button" className="help-panel__close" aria-label={t("closeHelp")} onClick={onClose}>
          ×
        </button>
      </div>
      <div className="help-panel__body">
        {view.kind === "home" && entry !== null && (
          <>
            <section className="help-section" aria-labelledby={`${id}-here`}>
              <h3 id={`${id}-here`} className="help-over">
                {t("youAreHere")}
              </h3>
              {facts.where !== undefined && facts.where.length > 0 && (
                <p className="help-here__path">
                  {facts.where.map((step, index) => (
                    <span key={index}>
                      {index > 0 && <span aria-hidden="true"> › </span>}
                      {index === facts.where!.length - 1 ? <b>{step}</b> : step}
                    </span>
                  ))}
                </p>
              )}
              <p className="help-here__what">{entry.purpose}</p>
              {facts.state !== undefined && facts.state.length > 0 && (
                <ul className="help-chips">
                  {facts.state.map((state) => (
                    <li key={state}>{state}</li>
                  ))}
                </ul>
              )}
            </section>
            {facts.next != null && (
              <section className="help-section" aria-labelledby={`${id}-next`}>
                <h3 id={`${id}-next`} className="help-over">
                  {t("nextStep")}
                </h3>
                <div className="help-next">
                  <span className="help-next__dot" aria-hidden="true" />
                  <div>
                    <p>{facts.next.text}</p>
                    {facts.next.target !== undefined && (
                      <button type="button" className="help-link" onClick={() => show({ label: facts.next!.action ?? t("showMe"), target: facts.next!.target!, tip: facts.next!.tip ?? "" })}>
                        {facts.next.action ?? t("showMe")}
                      </button>
                    )}
                  </div>
                </div>
              </section>
            )}
            {entry.tasks.length > 0 && (
              <section className="help-section" aria-labelledby={`${id}-can`}>
                <h3 id={`${id}-can`} className="help-over">
                  {t("whatYouCanDo")}
                </h3>
                <ul className="help-tasks">
                  {entry.tasks.map((task) => (
                    <li key={task.target} className={showing?.target === task.target ? "help-tasks__item help-tasks__item--on" : "help-tasks__item"}>
                      <span className="help-tasks__label">
                        {task.label}
                        {missing === task.target && <span className="help-tasks__missing">{t("notOnPage")}</span>}
                      </span>
                      <button type="button" className="help-show" aria-label={t("showMeOf", { label: task.label })} onClick={() => show(task)}>
                        {t("showMe")}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className="help-section" aria-labelledby={`${id}-ask`}>
              <h3 id={`${id}-ask`} className="help-over">
                {t("ask")}
              </h3>
              <AskField t={t} initial="" onAsk={(question) => ask(question)} />
              {entry.questions.length > 0 && (
                <ul className="help-questions">
                  {entry.questions.map((question) => (
                    <li key={question.guide}>
                      <button type="button" className="help-question" onClick={() => ask(question.label, question.guide)}>
                        <span aria-hidden="true">? </span>
                        {question.label}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
        {view.kind === "answer" && <Answer t={t} locale={locale} sections={sections} question={view.question} chosen={view.id} organisation={organisation} onBack={home} onAsk={ask} onGo={go} />}
        {view.kind === "parts" && entry !== null && (
          <>
            <div className="help-back-row">
              <button type="button" className="help-link help-link--plain" onClick={home}>
                ← {t("thisPage")}
              </button>
              <span className="help-muted">{t("partsEnd")}</span>
            </div>
            <h3 className="help-title">{t("partsOfPage")}</h3>
            <p className="help-here__what">{entry.purpose}</p>
            <ol className="help-parts">
              {entry.parts.map((part, index) => (
                <li key={part.target} className={lit === index ? "help-parts__item help-parts__item--lit" : "help-parts__item"} onMouseEnter={() => setLit(index)} onMouseLeave={() => setLit(null)}>
                  <span className="help-parts__number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <div>
                    <b>{part.label}</b>
                    <p>{inline(part.tip, `part${index}`)}</p>
                  </div>
                </li>
              ))}
            </ol>
            <PartsOverlay parts={entry.parts} lit={lit} onLight={setLit} onEnd={home} />
          </>
        )}
        {view.kind === "shortcuts" && <Shortcuts t={t} onBack={home} />}
      </div>
      <div className="help-panel__foot">
        {entry !== null && entry.parts.length > 0 && (
          <button type="button" className={view.kind === "parts" ? "help-foot help-foot--on" : "help-foot"} aria-pressed={view.kind === "parts"} onClick={() => setView(view.kind === "parts" ? { kind: "home" } : { kind: "parts" })}>
            {t("partsOfPage")}
          </button>
        )}
        <button type="button" className="help-foot" onClick={() => setView({ kind: "shortcuts" })}>
          {t("shortcuts")}
        </button>
        <button type="button" className="help-foot" onClick={() => onNavigate("/whats-new")}>
          {t("whatsNew")}
        </button>
        <a className="help-foot" href={guideAddress(locale === "de" ? "README.de.md" : "README.md")} target="_blank" rel="noreferrer">
          {t("fullGuide")} <span aria-hidden="true">↗</span>
          <span className="help-hidden">{t("newTab")}</span>
        </a>
      </div>
      {showing !== null && <Spotlight point={showing} t={t} onEnd={() => setShowing(null)} onMissing={() => (setMissing(showing.target), setShowing(null))} />}
    </aside>
  );
}

type T = Translate<HelpMessageKey>;

function AskField({ t, initial, onAsk }: { t: T; initial: string; onAsk: (question: string) => void }) {
  const [question, setQuestion] = useState(initial);

  useEffect(() => setQuestion(initial), [initial]);

  return (
    <form
      role="search"
      className="help-ask"
      onSubmit={(event) => {
        event.preventDefault();

        if (question.trim() !== "") {
          onAsk(question.trim());
        }
      }}
    >
      <span className="help-ask__lens" aria-hidden="true" />
      <input type="search" aria-label={t("askLabel")} placeholder={t("askQuestion")} value={question} onChange={(event) => setQuestion(event.target.value)} />
    </form>
  );
}

/** An answer from the guide (W72 D): the best section, its steps, Go there, and the other sections that fit. */
function Answer({ t, locale, sections, question, chosen, organisation, onBack, onAsk, onGo }: { t: T; locale: Locale; sections: readonly GuideSection[]; question: string; chosen: string | null; organisation: string; onBack: () => void; onAsk: (question: string, id?: string | null) => void; onGo: (target: string) => void }) {
  const found = useMemo(() => searchGuide(sections, question, locale), [sections, question, locale]);
  const picked = chosen === null ? null : (sections.find((section) => section.id === chosen && section.language === locale) ?? null);
  const best = picked ?? found[0] ?? null;
  const others = found.filter((section) => section !== best).slice(0, 3);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => heading.current?.focus(), [best]);

  return (
    <>
      <div className="help-back-row">
        <button type="button" className="help-link help-link--plain" onClick={onBack}>
          ← {t("thisPage")}
        </button>
      </div>
      <AskField t={t} initial={question} onAsk={(next) => onAsk(next)} />
      {best === null ? (
        <p className="help-muted help-gap" role="status">
          {t("nothingFound", { question, organisation })}
        </p>
      ) : (
        <article className="help-answer">
          <p className="help-over">{t("fromTheGuide", { article: best.article })}</p>
          <h3 ref={heading} tabIndex={-1} className="help-title">
            {best.title}
          </h3>
          <Markdown
            source={best.body}
            className="help-answer__body"
            onLink={(href) => {
              // A link to another section of the guide opens it here.
              const [file = "", anchor = ""] = href.split("#");
              const id = `${file === "" ? best.id.split("#")[0] : file.replace(/^(\.\.\/|\.\/)+/, "")}#${anchor}`;
              onAsk(question, id);
            }}
          />
          <div className="help-answer__actions">
            {best.go !== null && (
              <button type="button" className="help-go" onClick={() => onGo(best.go!)}>
                {t("goThere")}
              </button>
            )}
            <a className="help-link" href={guideAddress(best.id)} target="_blank" rel="noreferrer">
              {t("openInGuide")} <span aria-hidden="true">↗</span>
              <span className="help-hidden">{t("newTab")}</span>
            </a>
          </div>
        </article>
      )}
      {others.length > 0 && (
        <>
          <h3 className="help-over help-gap">{t("alsoInGuide")}</h3>
          <ul className="help-tasks">
            {others.map((section) => (
              <li key={section.id} className="help-tasks__item">
                <button type="button" className="help-result" onClick={() => onAsk(question, section.id)}>
                  {section.title}
                  <small>{section.article}</small>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {best !== null && <p className="help-muted help-gap">{t("nothingFits", { organisation })}</p>}
    </>
  );
}

function Shortcuts({ t, onBack }: { t: T; onBack: () => void }) {
  const keys: [string, HelpMessageKey][] = [
    ["F1", "shortcutHelp"],
    ["Ctrl K", "shortcutSearch"],
    ["Ctrl Z", "shortcutUndo"],
    ["Alt ↑ ↓", "shortcutMove"],
    ["Tab", "shortcutNextMissing"],
    ["Esc", "shortcutEscape"],
  ];

  return (
    <>
      <div className="help-back-row">
        <button type="button" className="help-link help-link--plain" onClick={onBack}>
          ← {t("thisPage")}
        </button>
      </div>
      <h3 className="help-title">{t("shortcuts")}</h3>
      <dl className="help-keys">
        {keys.map(([key, text]) => (
          <div key={key}>
            <dt>
              <kbd>{key}</kbd>
            </dt>
            <dd>{t(text)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** The first visible control a help point names. */
function targetOf(name: string): HTMLElement | null {
  const all = [...document.querySelectorAll<HTMLElement>(`[data-help="${CSS.escape(name)}"]`)];

  return all.find((element) => element.getClientRects().length > 0) ?? all[0] ?? null;
}

/** Follows an element's place on the screen while the page scrolls or changes. */
function useRect(element: HTMLElement | null): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);

  useLayoutEffect(() => {
    if (element === null) {
      return undefined;
    }

    let frame = 0;
    const measure = () => {
      setRect(element.getBoundingClientRect());
      frame = requestAnimationFrame(measure);
    };

    measure();

    return () => cancelAnimationFrame(frame);
  }, [element]);

  return rect;
}

/**
 * Show me (W72 C): opens what folds the control away, brings it into view and rings it, with a one-line tip. Nothing
 * is clicked for the person. Got it, Esc or a click anywhere else ends it.
 */
function Spotlight({ point, t, onEnd, onMissing }: { point: HelpPoint; t: T; onEnd: () => void; onMissing: () => void }) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const rect = useRect(element);
  const tip = useRef<HTMLDivElement>(null);
  // The callbacks change with every render of the panel; the control is looked for once.
  const ends = useRef({ onEnd, onMissing });
  ends.current = { onEnd, onMissing };

  useEffect(() => {
    const found = targetOf(point.target);

    if (found === null) {
      ends.current.onMissing();

      return;
    }

    // A control inside a folded part ("More settings") is unfolded first.
    for (let parent = found.parentElement; parent !== null; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement && !parent.open) {
        parent.open = true;
      }
    }

    found.scrollIntoView?.({ block: "center", behavior: matchMedia?.("(prefers-reduced-motion: reduce)").matches === false ? "smooth" : "auto" });
    setElement(found);
  }, [point.target]);

  useEffect(() => {
    tip.current?.querySelector("button")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        ends.current.onEnd();
      }
    };
    const onDown = (event: PointerEvent) => {
      if (!tip.current?.contains(event.target as Node)) {
        ends.current.onEnd();
      }
    };

    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);

    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [element]);

  if (element === null) {
    return null;
  }

  const box = rect ?? element.getBoundingClientRect();
  const below = box.bottom + 160 < window.innerHeight;
  const left = Math.max(12, Math.min(box.left + box.width / 2 - 150, window.innerWidth - 312));
  const arrow = Math.max(16, Math.min(box.left + box.width / 2 - left - 6, 284));

  return createPortal(
    <>
      <div className="help-ring" style={{ left: box.left - 6, top: box.top - 6, width: box.width + 12, height: box.height + 12 }} aria-hidden="true" />
      <div ref={tip} className={below ? "help-tip help-tip--below" : "help-tip help-tip--above"} role="dialog" aria-label={point.label} style={{ left, ...(below ? { top: box.bottom + 14 } : { bottom: window.innerHeight - box.top + 14 }), ["--arrow" as string]: `${arrow}px` }}>
        <b>{point.label}</b>
        {point.tip !== "" && <span>{inline(point.tip, "tip")}</span>}
        <span className="help-tip__row">
          <button type="button" onClick={onEnd}>
            {t("gotIt")}
          </button>
        </span>
      </div>
    </>,
    document.body,
  );
}

/** Parts of this page (W72 E): a numbered mark on each part that is on the page; hovering lights up both. */
function PartsOverlay({ parts, lit, onLight, onEnd }: { parts: readonly HelpPoint[]; lit: number | null; onLight: (index: number | null) => void; onEnd: () => void }) {
  const [elements, setElements] = useState<(HTMLElement | null)[]>([]);

  useEffect(() => setElements(parts.map((part) => targetOf(part.target))), [parts]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onEnd();
      }
    };

    document.addEventListener("keydown", onKey, true);

    return () => document.removeEventListener("keydown", onKey, true);
  }, [onEnd]);

  return createPortal(
    <>
      {elements.map((element, index) => (element === null ? null : <PartMark key={index} element={element} number={index + 1} lit={lit === index} onLight={(on) => onLight(on ? index : null)} />))}
    </>,
    document.body,
  );
}

function PartMark({ element, number, lit, onLight }: { element: HTMLElement; number: number; lit: boolean; onLight: (on: boolean) => void }): ReactNode {
  const rect = useRect(element);

  if (rect === null) {
    return null;
  }

  return (
    <>
      <div className={lit ? "help-zone help-zone--lit" : "help-zone"} style={{ left: rect.left - 4, top: rect.top - 4, width: rect.width + 8, height: rect.height + 8 }} aria-hidden="true" />
      <span className="help-mark" style={{ left: rect.left - 14, top: rect.top - 14 }} aria-hidden="true" onMouseEnter={() => onLight(true)} onMouseLeave={() => onLight(false)}>
        {number}
      </span>
    </>
  );
}

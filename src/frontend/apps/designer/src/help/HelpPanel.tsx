// SPDX-License-Identifier: AGPL-3.0-only
import "./help.css";
import { createTranslator, type Locale, type Translate } from "@askwerk/schema";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { inline, Markdown } from "../developers/markdown";
import { icons } from "../shell/icons";
import { guideAddress, guidePicture, guideSections, helpEntryOf, type GuideSection, type HelpNeeds, type HelpPoint, type HelpRole } from "./content";
import type { HelpFacts, HelpTrack } from "./HelpContext";
import { helpMessages, type HelpMessageKey } from "./messages";
import { addressOf, helpPages, type HelpPage } from "./pages";
import { searchGuide } from "./search";
import { articleIcon, pageIcon, splitPicture, splitTip, taskIcon } from "./visuals";

type View = { kind: "home" } | { kind: "answer"; question: string; id: string | null } | { kind: "parts" } | { kind: "shortcuts" };

export type HelpPanelProps = {
  id: string;
  locale: Locale;
  page: HelpPage;
  facts: HelpFacts;
  /** The organisation's name, for "ask an owner of …". */
  organisation: string;
  /** The person's role in it, for "Owners only" (W74); null when not known. */
  role?: string | null;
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
export function HelpPanel({ id, locale, page, facts, organisation, role = null, surveyId, onNavigate, onClose, sections = guideSections() }: HelpPanelProps) {
  const t = useMemo(() => createTranslator(helpMessages, locale), [locale]);
  const entry = helpEntryOf(page, locale);
  const [view, setView] = useState<View>({ kind: "home" });
  const [showing, setShowing] = useState<HelpPoint | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  // A task whose control is not on the page opens its steps (W74).
  const [opened, setOpened] = useState<string | null>(null);
  // A step on another page: after Go there, its control is shown there.
  const pending = useRef<HelpPoint | null>(null);
  const absent = useAbsent(useMemo(() => [...(entry?.tasks ?? []), ...(entry?.parts ?? [])].map((point) => point.target), [entry]));
  const points = [...(entry?.tasks ?? []), ...(entry?.parts ?? [])];
  const needsOf = (point: HelpPoint) => {
    const needs = absent.has(point.target) ? needsFor(point, role, organisation, t) : null;

    // A step whose own control is missing too gets that control's steps first (no theme yet: pick a preset first).
    return needs === null ? null : { ...needs, steps: stepsOf(needs.steps, (target) => (absent.has(target) ? (points.find((each) => each.target === target)?.needs ?? null) : null), new Set([point.target])) };
  };
  // A new page starts on its own help.
  useEffect(() => {
    setView({ kind: "home" });
    setShowing(null);
    setMissing(null);
    setOpened(null);
    const next = pending.current;
    pending.current = null;

    if (next === null) {
      return undefined;
    }

    // The page draws its controls first; the control is shown with its own help there.
    const own = [...(entry?.tasks ?? []), ...(entry?.parts ?? [])].find((point) => point.target === next.target);
    const timer = window.setTimeout(() => setShowing(own ?? next), 400);

    return () => window.clearTimeout(timer);
  }, [page]);

  const ask = (question: string, id: string | null = null) => setView({ kind: "answer", question, id });
  const home = () => setView({ kind: "home" });
  const show = (point: HelpPoint) => {
    setMissing(null);
    setShowing(point);
  };
  const step = (each: { text: string; target?: string; page?: string }) => {
    const point = { label: each.text, target: each.target ?? "", tip: "" };

    if (each.page !== undefined) {
      pending.current = each.target === undefined ? null : point;
      go(each.page);
    } else if (each.target !== undefined) {
      show(point);
    }
  };
  const go = (target: string) => {
    const address = (helpPages as readonly string[]).includes(target) ? addressOf(target as HelpPage, surveyId) : null;

    if (address !== null) {
      onNavigate(address);
    }
  };

  // Where you are (W72g A): the path above the page's own name, and the survey's state in one line.
  const where = facts.where ?? [];
  const crumbs = where.slice(0, -1);
  const title = where.at(-1) ?? entry?.title ?? "";
  const state = facts.state ?? [];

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
              <h3 id={`${id}-here`} className="help-hidden">
                {t("youAreHere")}
              </h3>
              <div className="help-here">
                <span className="help-here__tile" aria-hidden="true">
                  {icons[pageIcon(page)]}
                </span>
                <div className="help-here__text">
                  {crumbs.length > 0 && <p className="help-here__path">{crumbs.join(" › ")}</p>}
                  <p className="help-here__title">{title}</p>
                  <p className="help-here__what">{entry.purpose}</p>
                </div>
              </div>
            </section>
            {(facts.track != null || facts.next != null || state.length > 0) && (
              <section className="help-section" aria-labelledby={`${id}-next`}>
                <h3 id={`${id}-next`} className="help-hidden">
                  {t("nextStep")}
                </h3>
                {facts.track != null && <Track t={t} track={facts.track} />}
                {facts.next != null ? (
                  <div className="help-next">
                    <span className="help-next__icon" aria-hidden="true">
                      {icons.send}
                    </span>
                    <div className="help-next__text">
                      <b>{facts.next.text}</b>
                      {state.length > 0 && <small>{state.join(" · ")}</small>}
                    </div>
                    {facts.next.go !== undefined ? (
                      <button type="button" className="help-next__go" onClick={() => go(facts.next!.go!)}>
                        {t("goThere")}
                      </button>
                    ) : (
                      facts.next.target !== undefined && (
                        <button type="button" className="help-next__go" onClick={() => show({ label: facts.next!.action ?? t("showMe"), target: facts.next!.target!, tip: facts.next!.tip ?? "" })}>
                          {facts.next.action ?? t("showMe")}
                        </button>
                      )
                    )}
                  </div>
                ) : (
                  state.length > 0 && <p className="help-facts">{state.join(" · ")}</p>
                )}
              </section>
            )}
            {entry.tasks.length > 0 && (
              <section className="help-section" aria-labelledby={`${id}-can`}>
                <h3 id={`${id}-can`} className="help-over">
                  {t("whatYouCanDo")}
                </h3>
                <ul className="help-tasks">
                  {entry.tasks.map((task) => {
                    const needs = needsOf(task);
                    const open = needs !== null && opened === task.target;

                    return (
                      <li key={task.target} className={open ? "help-tasks__item help-tasks__item--needs" : showing?.target === task.target ? "help-tasks__item help-tasks__item--on" : "help-tasks__item"}>
                        <span className="help-tile" aria-hidden="true">
                          {icons[taskIcon(task.target)]}
                        </span>
                        <span className="help-tasks__label">
                          {task.label}
                          {needs !== null && !open && <span className="help-tasks__missing">{needs.flag}</span>}
                          {needs === null && missing === task.target && <span className="help-tasks__missing">{t("notOnPage")}</span>}
                        </span>
                        {needs === null ? (
                          <button type="button" className="help-show" aria-label={t("showMeOf", { label: task.label })} onClick={() => show(task)}>
                            <span aria-hidden="true">{icons.target}</span>
                            {t("showMe")}
                          </button>
                        ) : open ? (
                          <button type="button" className="help-flag" aria-expanded="true" aria-controls={`${id}-needs-${task.target}`} onClick={() => setOpened(null)}>
                            {needs.flag}
                          </button>
                        ) : (
                          <button type="button" className="help-show" aria-expanded="false" aria-controls={`${id}-needs-${task.target}`} aria-label={t("showMeOf", { label: task.label })} onClick={() => setOpened(task.target)}>
                            <span aria-hidden="true">{icons.target}</span>
                            {t("showMe")}
                          </button>
                        )}
                        {open && <Needs id={`${id}-needs-${task.target}`} t={t} label={task.label} needs={needs} onStep={step} />}
                      </li>
                    );
                  })}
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
                        <span aria-hidden="true">?</span>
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
        {view.kind === "parts" && entry !== null && <Parts t={t} id={id} purpose={entry.purpose} parts={entry.parts} needsOf={needsOf} onStep={step} onEnd={home} />}
        {view.kind === "shortcuts" && <Shortcuts t={t} onBack={home} />}
      </div>
      <div className="help-panel__foot">
        {entry !== null && entry.parts.length > 0 && (
          <button type="button" className={view.kind === "parts" ? "help-foot help-foot--on" : "help-foot"} aria-pressed={view.kind === "parts"} aria-label={t("partsOfPage")} onClick={() => setView(view.kind === "parts" ? { kind: "home" } : { kind: "parts" })}>
            <span aria-hidden="true">{icons.map}</span>
            {t("parts")}
          </button>
        )}
        <button type="button" className="help-foot" onClick={() => setView({ kind: "shortcuts" })}>
          <span aria-hidden="true">{icons.keyboard}</span>
          {t("shortcuts")}
        </button>
        <button type="button" className="help-foot" onClick={() => onNavigate("/whats-new")}>
          <span aria-hidden="true">{icons.spark}</span>
          {t("whatsNew")}
        </button>
        <a className="help-foot" href={guideAddress(locale === "de" ? "README.de.md" : "README.md")} target="_blank" rel="noreferrer">
          <span aria-hidden="true">{icons.book}</span>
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
      <span className="help-ask__lens" aria-hidden="true">
        {icons.search}
      </span>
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
  // The section drawn (W72g B): its picture of the spot on top, its steps, what is good to know in a box.
  const shown = useMemo(() => {
    if (best === null) {
      return null;
    }

    const { body, picture } = splitPicture(best.body);

    return { picture, ...splitTip(body) };
  }, [best]);
  const picture = shown?.picture == null ? null : guidePicture(shown.picture.file);
  // A link to another section of the guide opens it here.
  const follow = (href: string) => {
    const [file = "", anchor = ""] = href.split("#");
    const id = `${file === "" ? (best?.id.split("#")[0] ?? "") : file.replace(/^(\.\.\/|\.\/)+/, "")}#${anchor}`;
    onAsk(question, id);
  };

  useEffect(() => heading.current?.focus(), [best]);

  return (
    <>
      <div className="help-back-row">
        <button type="button" className="help-link help-link--plain" onClick={onBack}>
          ← {t("thisPage")}
        </button>
      </div>
      <AskField t={t} initial={question} onAsk={(next) => onAsk(next)} />
      {best === null || shown === null ? (
        <p className="help-muted help-gap" role="status">
          {t("nothingFound", { question, organisation })}
        </p>
      ) : (
        <article className="help-answer">
          {picture !== null && (
            <figure className="help-shot">
              <img src={picture} alt={shown.picture!.alt} loading="lazy" />
            </figure>
          )}
          <div className="help-answer__card">
            <p className="help-over">{t("fromTheGuide", { article: best.article })}</p>
            <h3 ref={heading} tabIndex={-1} className="help-title">
              {best.title}
            </h3>
            <Markdown source={shown.body} className="help-answer__body" onLink={follow} />
            {shown.tip !== null && (
              <aside className="help-good" aria-label={t("tipLabel")}>
                <span aria-hidden="true">{icons.bulb}</span>
                <p>{inline(shown.tip, "good", follow)}</p>
              </aside>
            )}
            <div className="help-answer__actions">
              {best.go !== null && (
                <button type="button" className="help-go" onClick={() => onGo(best.go!)}>
                  {t("goThere")}
                </button>
              )}
              <a className="help-link help-link--plain" href={guideAddress(best.id)} target="_blank" rel="noreferrer">
                {t("openInGuide")} <span aria-hidden="true">↗</span>
                <span className="help-hidden">{t("newTab")}</span>
              </a>
            </div>
          </div>
        </article>
      )}
      {others.length > 0 && (
        <>
          <h3 className="help-over help-gap">{t("alsoInGuide")}</h3>
          <ul className="help-tasks">
            {others.map((section) => (
              <li key={section.id} className="help-tasks__item">
                <span className="help-tile" aria-hidden="true">
                  {icons[articleIcon(section.id)]}
                </span>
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

const shortcutKeys: [string, HelpMessageKey][] = [
  ["F1", "shortcutHelp"],
  ["Ctrl K", "shortcutSearch"],
  ["Ctrl Z", "shortcutUndo"],
  ["Alt ↑ ↓", "shortcutMove"],
  ["Tab", "shortcutNextMissing"],
  ["Esc", "shortcutEscape"],
];

function ShortcutList({ t }: { t: T }) {
  return (
    <dl className="help-keys">
      {shortcutKeys.map(([key, text]) => (
        <div key={key}>
          <dt>
            <Keys t={t} keys={key} />
          </dt>
          <dd>{t(text)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Shortcuts({ t, onBack }: { t: T; onBack: () => void }) {
  return (
    <>
      <div className="help-back-row">
        <button type="button" className="help-link help-link--plain" onClick={onBack}>
          ← {t("thisPage")}
        </button>
      </div>
      <h3 className="help-title">{t("shortcuts")}</h3>
      <ShortcutList t={t} />
    </>
  );
}

/** The survey's way as a track (W72g A): Draft, Published, Collecting, Results; done steps ticked, this one ringed. */
function Track({ t, track }: { t: T; track: HelpTrack }) {
  const names = [t("trackDraft"), track.version === null ? t("trackPublished", { version: 1 }).replace(/ · v1$/, "") : t("trackPublished", { version: track.version }), t("trackCollecting"), t("trackResults")];

  return (
    <ol className="help-track" aria-label={t("trackLabel")}>
      {names.map((name, index) => (
        <li key={index} className={index < track.step ? "help-track__step help-track__step--done" : index === track.step ? "help-track__step help-track__step--now" : "help-track__step"} aria-current={index === track.step ? "step" : undefined}>
          <span className="help-track__dot" aria-hidden="true">
            {index < track.step && icons.check}
          </span>
          <span className="help-track__name">{name}</span>
        </li>
      ))}
    </ol>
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

/** Keys as keycaps: "Ctrl K" is two keys (W72g C); Ctrl as the keyboard of the language names it (Strg). */
function Keys({ t, keys }: { t: T; keys: string }) {
  return (
    <span className="help-keycaps">
      {keys.split(" ").map((key, index) => (
        <kbd key={index}>{key === "Ctrl" ? t("keyCtrl") : key}</kbd>
      ))}
    </span>
  );
}

/**
 * Parts of this page (W72 E, W72g C): a small map of the page with each part numbered where it is, the list beside
 * it, and a numbered mark on each part on the page; hovering any of them lights up all three.
 */
function Parts({ t, id, purpose, parts, needsOf, onStep, onEnd }: { t: T; id: string; purpose: string; parts: readonly HelpPoint[]; needsOf: (point: HelpPoint) => HelpNeeds | null; onStep: (step: HelpNeeds["steps"][number]) => void; onEnd: () => void }) {
  const [elements, setElements] = useState<(HTMLElement | null)[]>([]);
  const [lit, setLit] = useState<number | null>(null);
  const ending = useRef(onEnd);
  ending.current = onEnd;

  useEffect(() => setElements(parts.map((part) => targetOf(part.target))), [parts]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        ending.current();
      }
    };

    document.addEventListener("keydown", onKey, true);

    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <>
      <div className="help-back-row">
        <button type="button" className="help-link help-link--plain" onClick={onEnd}>
          ← {t("thisPage")}
        </button>
        <span className="help-muted">
          <Keys t={t} keys="Esc" /> {t("partsEnd").replace(/^Esc\s*/, "")}
        </span>
      </div>
      <h3 className="help-title">{t("partsOfPage")}</h3>
      <p className="help-here__what">{purpose}</p>
      <PartsMap parts={parts} elements={elements} lit={lit} onLight={setLit} />
      <ol className="help-parts">
        {parts.map((part, index) => (
          <li key={part.target} className={lit === index ? "help-parts__item help-parts__item--lit" : "help-parts__item"} onMouseEnter={() => setLit(index)} onMouseLeave={() => setLit(null)}>
            <span className="help-parts__number" aria-hidden="true">
              {index + 1}
            </span>
            <div>
              <b>{part.label}</b>
              <p>{inline(part.tip, `part${index}`)}</p>
              {needsOf(part) !== null && <Needs id={`${id}-part-needs-${part.target}`} t={t} label={part.label} needs={needsOf(part)!} onStep={onStep} />}
            </div>
          </li>
        ))}
      </ol>
      <h3 className="help-over help-gap">{t("shortcuts")}</h3>
      <ShortcutList t={t} />
      {createPortal(
        <>{elements.map((element, index) => (element === null ? null : <PartMark key={index} element={element} number={index + 1} lit={lit === index} onLight={(on) => setLit(on ? index : null)} />))}</>,
        document.body,
      )}
    </>
  );
}

/** The page in small (W72g C): each part that is on the page as a numbered box where it is; the lit one filled. */
function PartsMap({ parts, elements, lit, onLight }: { parts: readonly HelpPoint[]; elements: readonly (HTMLElement | null)[]; lit: number | null; onLight: (index: number | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; rects: (DOMRect | null)[] } | null>(null);

  useLayoutEffect(() => {
    const measure = () => setSize({ width: box.current?.clientWidth ?? 0, rects: elements.map((element) => (element === null || element.getClientRects().length === 0 ? null : element.getBoundingClientRect())) });

    measure();
    window.addEventListener("resize", measure);

    return () => window.removeEventListener("resize", measure);
  }, [elements]);

  const shown = size?.rects.filter((rect): rect is DOMRect => rect !== null) ?? [];

  if (shown.length === 0) {
    return <div ref={box} className="help-map help-map--empty" aria-hidden="true" />;
  }

  // The parts' outline on the screen, stretched to the map's width and 150 pixels high: a sketch, not a picture.
  const left = Math.min(...shown.map((rect) => rect.left));
  const top = Math.min(...shown.map((rect) => rect.top));
  const width = Math.max(...shown.map((rect) => rect.right)) - left;
  const height = Math.max(...shown.map((rect) => rect.bottom)) - top;
  const across = Math.max(0, size!.width - 24) / Math.max(width, 1);
  const down = 150 / Math.max(height, 1);

  return (
    <div ref={box} className="help-map" style={{ height: height * down + 24 }} aria-hidden="true">
      {size!.rects.map((rect, index) =>
        rect === null ? null : (
          <div
            key={index}
            className={lit === index ? "help-map__part help-map__part--lit" : "help-map__part"}
            style={{ left: 12 + (rect.left - left) * across, top: 12 + (rect.top - top) * down, width: Math.max(rect.width * across - 3, 14), height: Math.max(rect.height * down - 3, 14) }}
            onMouseEnter={() => onLight(index)}
            onMouseLeave={() => onLight(null)}
          >
            <span className="help-map__number">{index + 1}</span>
            {rect.width * across > 60 && rect.height * down > 16 && <span className="help-map__name">{parts[index]!.label}</span>}
          </div>
        ),
      )}
    </div>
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

const ranks: Record<string, number> = { owner: 3, admin: 2, editor: 1, analyst: 0, viewer: 0 };
const roleKeys = { owner: ["needsOwner", "roleWhyOwner", "roleAskOwner"], admin: ["needsAdmin", "roleWhyAdmin", "roleAskAdmin"], editor: ["needsEditor", "roleWhyEditor", "roleAskEditor"] } as const;
const roleNames: Record<string, HelpMessageKey> = { owner: "roleOwner", admin: "roleAdmin", editor: "roleEditor", analyst: "roleAnalyst", viewer: "roleViewer" };

/**
 * What a control that is not on the page needs (W74): the person's role when it takes more, said by Askwerk itself;
 * else what its help says. Null when its help says nothing.
 */
export function needsFor(point: HelpPoint, role: string | null, organisation: string, t: T): HelpNeeds | null {
  const wanted: HelpRole | undefined = point.needs?.role;

  if (wanted !== undefined && role !== null && (ranks[role] ?? 0) < ranks[wanted]!) {
    const [flag, why, ask] = roleKeys[wanted];

    return { flag: t(flag), why: t(why, { organisation, role: roleNames[role] === undefined ? role : t(roleNames[role]!) }), steps: [{ text: t(ask, { organisation }), ...(role === "admin" ? { page: "members" } : {}) }], role: wanted };
  }

  return point.needs !== undefined && point.needs.flag !== "" ? point.needs : null;
}

/** Why a control is not on the page, and the steps that bring it, each with Show me or Go there (W74). */
function Needs({ id, t, label, needs, onStep }: { id: string; t: T; label: string; needs: HelpNeeds; onStep: (step: HelpNeeds["steps"][number]) => void }) {
  return (
    <div id={id} className="help-needs">
      {needs.why !== "" && <p className="help-needs__why">{inline(needs.why, `${id}-why`)}</p>}
      {needs.steps.length > 0 && (
        <ol className="help-needs__steps" aria-label={t("stepsLabel", { label })}>
          {needs.steps.map((each, index) => (
            <li key={index}>
              <span>{inline(each.text, `${id}-step${index}`)}</span>
              {each.page !== undefined ? (
                <button type="button" className="help-show" onClick={() => onStep(each)}>
                  {t("goThere")} <span aria-hidden="true">→</span>
                </button>
              ) : (
                each.target !== undefined && (
                  <button type="button" className="help-show" aria-label={t("showMeOf", { label: each.text.replace(/\*\*/g, "") })} onClick={() => onStep(each)}>
                    <span aria-hidden="true">{icons.target}</span>
                    {t("showMe")}
                  </button>
                )
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Which of these controls are not on the page now; follows the page as it changes. */
function useAbsent(targets: readonly string[]): ReadonlySet<string> {
  const [absent, setAbsent] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      const next = targets.filter((target) => document.querySelector(`[data-help="${CSS.escape(target)}"]`) === null);
      setAbsent((before) => (before.size === next.length && next.every((target) => before.has(target)) ? before : new Set(next)));
    };

    check();
    const observer = new MutationObserver(() => {
      if (frame === 0) {
        frame = requestAnimationFrame(check);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [targets]);

  return absent;
}

type Step = HelpNeeds["steps"][number];

/** The steps, each one whose control is missing preceded by the steps that bring it; a control is expanded once. */
export function stepsOf(steps: readonly Step[], missing: (target: string) => HelpNeeds | null, seen: Set<string>): Step[] {
  return steps.flatMap((step) => {
    const before = step.page === undefined && step.target !== undefined && !seen.has(step.target) ? missing(step.target) : null;

    if (before === null) {
      return [step];
    }

    seen.add(step.target!);

    return [...stepsOf(before.steps, missing, seen), step];
  });
}

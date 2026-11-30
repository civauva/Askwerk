// SPDX-License-Identifier: AGPL-3.0-only
// The welcome page in the look's welcome style (W55, AWK-87): card, split, cover, ticket or letter. Every style reads
// the same data: title, text, eyebrow, quote, signature, the facts row, key figures and a goal.
import type { MotionEffects, SurveyDefinition, Translate, TranslatedText, WelcomeFigure, WelcomeStyle } from "@askwerk/schema";
import { LineIcon } from "@askwerk/ui";
import { useContext, useEffect, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import type { RunnerMessageKey } from "./messages";
import { Motion, speedFactor } from "./motion";
import { textOf } from "./QuestionField";

export type WelcomeProps = {
  t: Translate<RunnerMessageKey>;
  survey: SurveyDefinition;
  language: string;
  surveyId: string;
  style: WelcomeStyle;
  /** The split or cover picture. */
  photo: { readonly src: string; readonly srcSet: string; readonly position: string; readonly alt?: TranslatedText } | undefined;
  /** Questions to answer and the minutes they take. */
  count: number;
  minutes: number;
  /** No personal link and no question for an email address or a phone number: the answers stay anonymous. */
  anonymous: boolean;
  onStart: () => void;
};

const locale = (language: string) => (language === "de" ? "de-DE" : "en-GB");

/** A number in the respondent's language, as money when it has a currency, with its unit after it. */
export function formatFigure(value: number, language: string, currency?: string, unit?: string): string {
  const number = new Intl.NumberFormat(locale(language), currency === undefined ? { maximumFractionDigits: 0 } : { style: "currency", currency, maximumFractionDigits: 0 }).format(value);

  return unit === undefined ? number : `${number} ${unit}`;
}

/** Counts up to a value in 1.4 s, easing out (W56); at once without motion. */
function useCountUp(value: number, motion: MotionEffects): number {
  const [shown, setShown] = useState(motion.countUp ? 0 : value);

  useEffect(() => {
    if (!motion.countUp || typeof requestAnimationFrame !== "function") {
      setShown(value);
      return undefined;
    }

    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const done = Math.min(1, (now - start) / (1400 * speedFactor(motion)));
      setShown(Math.round(value * (1 - (1 - done) ** 3)));

      if (done < 1) {
        frame = requestAnimationFrame(step);
      }
    };
    frame = requestAnimationFrame(step);

    return () => cancelAnimationFrame(frame);
  }, [value, motion]);

  return shown;
}

/** A key figure that counts up; screen readers read the final value. */
function Figure({ figure, label, language }: { figure: WelcomeFigure; label: string; language: string }) {
  const motion = useContext(Motion);
  const shown = useCountUp(figure.value, motion);
  const final = formatFigure(figure.value, language, figure.currency, figure.unit);

  return (
    <div className="run-figure-stat">
      <b aria-hidden="true">{formatFigure(shown, language, figure.currency, figure.unit)}</b>
      <span className="run-visually-hidden">{final}</span>
      <span>{label}</span>
    </div>
  );
}

/** The goal bar (W55): fills to what has been raised, the amount counting up. */
function Goal({ t, raised, target, currency, language }: { t: WelcomeProps["t"]; raised: number; target: number; currency: string; language: string }) {
  const motion = useContext(Motion);
  const shown = useCountUp(raised, motion);
  const [filled, setFilled] = useState(!motion.countUp);
  const share = Math.max(0, Math.min(1, raised / target));

  useEffect(() => {
    if (!motion.countUp) {
      return undefined;
    }

    const frame = requestAnimationFrame(() => setFilled(true));

    return () => cancelAnimationFrame(frame);
  }, [motion]);

  return (
    <div className="run-goal">
      <div className="run-goal__track" role="meter" aria-label={t("goalName")} aria-valuemin={0} aria-valuemax={target} aria-valuenow={raised} aria-valuetext={`${formatFigure(raised, language, currency)} / ${formatFigure(target, language, currency)}`}>
        <i style={{ "--share": filled ? share : 0 } as CSSProperties} />
      </div>
      <div className="run-goal__numbers">
        <span>
          <b>{formatFigure(shown, language, currency)}</b> {t("raisedSoFar")}
        </span>
        <span>{t("goal", { amount: formatFigure(target, language, currency) })}</span>
      </div>
    </div>
  );
}

/** A ticket number from the survey's id (W55): the same on every visit, so it reads like a printed bib. */
function ticketNumber(surveyId: string): string {
  let hash = 7;

  for (const character of surveyId) {
    hash = (hash * 31 + character.charCodeAt(0)) % 10000;
  }

  return String(hash).padStart(4, "0");
}

export function Welcome({ t, survey, language, surveyId, style, photo, count, minutes, anonymous, onStart }: WelcomeProps) {
  const welcome = survey.welcome;
  const text = (value: TranslatedText | undefined) => textOf(value, language, survey);
  const title = text(welcome?.title) || t("welcome");
  const lead = text(welcome?.text);
  const eyebrow = text(welcome?.eyebrow);
  const quote = text(welcome?.quote);
  const signature = text(welcome?.signature);
  const figures = welcome?.figures?.slice(0, 3) ?? [];
  const goal = welcome?.goal;
  const paragraphs = lead === "" ? [] : lead.split(/\n\s*\n/);
  const showFacts = welcome?.facts !== false;
  const heading = <h1>{title}</h1>;
  const leadParagraphs = paragraphs.map((paragraph, index) => (
    <p key={index} className="run-lead">
      {paragraph}
    </p>
  ));
  const facts = showFacts && (
    <ul className="run-facts">
      <li>
        <LineIcon name="clock-face" />
        {minutes === 1 ? t("factMinute") : t("factMinutes", { minutes })}
      </li>
      <li>
        <LineIcon name="list" />
        {count === 1 ? t("factQuestion") : t("factQuestions", { count })}
      </li>
      {anonymous && (
        <li>
          <LineIcon name="lock" />
          {t("factAnonymous")}
        </li>
      )}
    </ul>
  );
  const goalBar = goal !== undefined && goal.target > 0 && <Goal t={t} raised={goal.raised} target={goal.target} currency={goal.currency} language={language} />;
  const stats = figures.length > 0 && (
    <div className="run-stats">
      {figures.map((figure, index) => (
        <Figure key={index} figure={figure} label={text(figure.label)} language={language} />
      ))}
    </div>
  );
  const start = (label: ReactNode = t("start")) => (
    <div className="run-welcome__go">
      <button type="button" className="run-button run-button--primary run-button--wide" onClick={onStart}>
        {label} <span className="run-arrow" aria-hidden="true">→</span>
      </button>
    </div>
  );
  const eyebrowLine = eyebrow && <p className="run-eyebrow">{eyebrow}</p>;
  const signatureLine = signature && <p className="run-signature">{signature}</p>;
  const keyboard = (event: KeyboardEvent) => {
    if (event.key === "Enter" && event.target === event.currentTarget) {
      onStart();
    }
  };
  // sizes is the width the picture is drawn at, not the width of its box: a landscape photo covering a tall half is
  // cut to its height, so it is drawn about 1.7 times as wide as the window is high (W55 photos are 16:10).
  const sizes = style === "split" ? "(max-width: 700px) 100vw, max(52vw, 170vh)" : "100vw";
  const picture = photo !== undefined && <img className="run-photo__image" src={photo.src} srcSet={photo.srcSet} sizes={sizes} alt="" style={{ objectPosition: photo.position }} />;

  switch (style) {
    case "split":
      return (
        <div className="run-welcome run-welcome--split" onKeyDown={keyboard}>
          <div className="run-photo">
            {picture}
            {quote && <p className="run-photo__quote">{quote}</p>}
          </div>
          <div className="run-welcome__body run-rise">
            {eyebrowLine}
            {heading}
            {leadParagraphs}
            {facts}
            {stats}
            {goalBar}
            {start()}
            {signatureLine}
          </div>
        </div>
      );
    case "cover":
      return (
        <div className="run-welcome run-welcome--cover" onKeyDown={keyboard}>
          <div className="run-photo run-photo--cover">{picture}</div>
          <div className="run-welcome__body run-rise">
            {eyebrowLine}
            {heading}
            {leadParagraphs}
            {goalBar}
            {stats}
            {start()}
            {quote && <p className="run-signature">{quote}</p>}
            {signatureLine}
          </div>
        </div>
      );
    case "ticket": {
      const [left, ...right] = eyebrow.split(" · ");

      return (
        <div className="run-welcome run-welcome--ticket" onKeyDown={keyboard}>
          <div className="run-ticket">
            {eyebrow && (
              <p className="run-ticket__band">
                <span>{left}</span>
                {right.length > 0 && <span>{right.join(" · ")}</span>}
              </p>
            )}
            <p className="run-ticket__number" aria-hidden="true">
              {ticketNumber(surveyId)}
            </p>
            {heading}
            {leadParagraphs}
            {start(t("startShort", { minutes }))}
          </div>
          {stats}
          {signatureLine}
        </div>
      );
    }
    case "letter": {
      const [stamp, ...others] = figures;

      return (
        <div className="run-welcome run-welcome--letter" onKeyDown={keyboard}>
          <div className="run-letter">
            {stamp !== undefined && (
              <p className="run-stamp" aria-hidden="true">
                <b>{formatFigure(stamp.value, language, stamp.currency, stamp.unit)}</b>
                {text(stamp.label)
                  .split(" · ")
                  .map((part, index) => (
                    <span key={index}>{part}</span>
                  ))}
              </p>
            )}
            {eyebrowLine}
            {heading}
            {leadParagraphs}
            {signatureLine}
            {quote && <p className="run-signature">{quote}</p>}
            {goalBar}
            {others.length > 0 && (
              <div className="run-stats">
                {others.map((figure, index) => (
                  <Figure key={index} figure={figure} label={text(figure.label)} language={language} />
                ))}
              </div>
            )}
            <div className="run-letter__go">
              {start()}
              {facts}
            </div>
          </div>
        </div>
      );
    }
    default:
      // The card welcome as before, with whatever extras the survey has.
      return (
        <div className="run-welcome" onKeyDown={keyboard}>
          {eyebrowLine}
          {heading}
          {lead && leadParagraphs}
          {showFacts && <p className="run-meta">{count === 1 ? t("durationSingle") : minutes === 1 ? t("durationOne", { count }) : t("duration", { minutes, count })}</p>}
          {stats}
          {goalBar}
          <div>
            <button type="button" className="run-button run-button--primary run-button--wide" onClick={onStart}>
              {t("start")}
            </button>
          </div>
          {signatureLine}
        </div>
      );
  }
}

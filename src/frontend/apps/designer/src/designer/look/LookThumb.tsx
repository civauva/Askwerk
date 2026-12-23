// SPDX-License-Identifier: AGPL-3.0-only
import type { ThemeTokens } from "@askwerk/schema";
import type { CSSProperties } from "react";
import { frontAssetUrl } from "./FrontCard";
import "./look.css";

const radius = { sharp: "2px", rounded: "8px", pill: "999px" } as const;
const card = { sharp: "2px", rounded: "12px", pill: "20px" } as const;
const stack = (family: string) => `"${family.replace(/"/g, "")}", "IBM Plex Sans", sans-serif`;

/**
 * A survey question drawn in a look (W26), from its tokens only: no runner, so a gallery of sixteen stays light. The
 * runner draws the real survey in Preview.
 */
export function LookThumb({ tokens, question, choices, organisation = "Falke & Co" }: { tokens: ThemeTokens; question: string; choices: readonly string[]; organisation?: string }) {
  const colours = tokens.mode === "dark" && tokens.darkColours !== undefined ? tokens.darkColours : tokens.colours;
  const controls = tokens.controls;
  const style = {
    "--lt-bg": colours.background,
    "--lt-surface": colours.surface,
    "--lt-text": colours.text,
    "--lt-muted": colours.muted,
    "--lt-line": colours.line,
    "--lt-accent": colours.accent,
    "--lt-on": colours.onAccent,
    "--lt-head": stack(tokens.fonts.heading.family),
    "--lt-body": stack(tokens.fonts.body.family),
    "--lt-radius": controls === "pills" ? "999px" : controls === "tiles" ? card[tokens.corners] : radius[tokens.corners],
    "--lt-card": card[tokens.corners],
    ...(tokens.finish?.gradient !== undefined && { "--lt-gradient": tokens.finish.gradient }),
    ...(tokens.components?.choices?.accent !== undefined && { "--lt-choice": tokens.components.choices.accent }),
    ...Object.fromEntries((tokens.finish?.palette ?? []).map((colour, index) => [`--lt-p${index + 1}`, colour])),
  } as CSSProperties;
  const selected = tokens.components?.choices?.selected ?? "text";
  // A welcome style without a pattern of its own shows a hint of itself (W55): a ticket's stripes, a letter's ground.
  const welcome = tokens.pages?.welcome?.style;
  const pattern = tokens.decoration?.pattern ?? (welcome === "ticket" ? "stripes" : welcome === "letter" ? "letter" : "none");
  const scene = pattern === "mountains";
  const steps = tokens.progress === "steps";
  const parts = tokens.components;
  const finish = tokens.finish;
  const rating = parts?.rating?.style;
  const keys = parts?.choices?.keys;
  const letter = (index: number) => (keys === "small-letters" ? "abcd"[index] : "ABCD"[index]);
  // A photo look (AWK-143): where its picture shows, as the survey shows it.
  const photo = tokens.photo;
  const main = tokens.headerImage ?? tokens.background?.image;
  const photoPlace =
    photo === undefined || main === undefined
      ? undefined
      : photo.frame === "prints"
        ? "prints"
        : tokens.headerImage === undefined
          ? "behind"
          : tokens.layout === "split-image"
            ? "split"
            : tokens.layout === "header-image"
              ? (photo.frame ?? "header")
              : photo.letters === true
                ? "letters"
                : undefined;
  const photoUrl = (asset: string) => `url("${frontAssetUrl(asset, 480)}")`;
  const chat = tokens.pages?.questions?.flow === "conversation";
  const prints = [main, ...(photo?.pictures ?? [])].filter((picture) => picture !== undefined).slice(0, 3);

  return (
    <div className="lt" style={style} data-scene={scene ? "mountains" : undefined} data-panel={tokens.pages?.questions?.panel} data-layout={tokens.layout} data-selected={selected} data-controls={controls} data-buttons={tokens.buttons} data-columns={tokens.components?.choices?.columns ?? (controls === "tiles" ? "two" : "one")}
      // The finishing touches of AWK-143, so a look shows its own style here too.
      data-outline={finish?.outline}
      data-shadow={finish?.shadow}
      data-frame={finish?.frame === true ? "on" : undefined}
      data-align={finish?.align}
      data-band={finish?.band === true ? "on" : undefined}
      data-keys={keys}
      data-heading={tokens.fonts.heading.uppercase === true ? "upper" : tokens.fonts.heading.italic === true ? "italic" : undefined}
      data-q-case={parts?.question?.case}
      data-numbers={parts?.question?.numbered === true ? (parts.question.numbers ?? "badge") : undefined}
      data-q-layout={parts?.question?.layout}
      data-pattern={pattern}
      data-glow={finish?.glow === true ? "on" : undefined}
      data-gradient={finish?.gradient !== undefined ? "on" : undefined}
      data-tilt={finish?.tilt === true ? "on" : undefined}
      data-marks={finish?.marks}
      data-window={finish?.window === true ? "on" : undefined}
      data-strip={finish?.strip === true ? "on" : undefined}
      data-heading-shadow={finish?.headingShadow === true ? "on" : undefined}
      data-button={finish?.button}
      data-marker={parts?.choices?.marker}
      data-marker-end={parts?.choices?.markerEnd === true ? "on" : undefined}
      data-choice-colours={parts?.choices?.colours}
      data-choice-accent={parts?.choices?.accent !== undefined ? "on" : undefined}
      data-rating-colours={parts?.rating?.colours}
      data-lower={tokens.fonts.heading.lowercase === true ? "on" : undefined}
      data-photo={photoPlace}
      data-photo-effect={photo?.effect}
      data-tape={finish?.tape === true ? "on" : undefined}
      data-flow={chat ? "conversation" : undefined}
      aria-hidden="true"
    >
      {photoPlace !== undefined && photoPlace !== "prints" && photoPlace !== "letters" && (
        <div className="lt-photo" style={{ backgroundImage: photoUrl(main!.asset) }}>
          {photoPlace === "masthead" && <b className="lt-photo__title">{organisation}</b>}
          {photoPlace === "widescreen" && <b className="lt-photo__title">{question}</b>}
        </div>
      )}
      {photoPlace === "prints" && (
        <div className="lt-prints">
          {prints.map((picture, index) => (
            <i key={index} style={{ backgroundImage: photoUrl(picture.asset) }} />
          ))}
        </div>
      )}
      {photoPlace === "letters" && (
        <b className="lt-letters" style={{ backgroundImage: photoUrl(main!.asset) }}>
          {question.split(" ")[0]}
        </b>
      )}
      {pattern !== "none" && !scene && <div className={`lt-pattern lt-pattern--${pattern}`}>{(pattern === "sunset" || pattern === "shapes") && <b>{question}</b>}</div>}
      <div className="lt-org">● {organisation}</div>
      <div className="lt-card">
        {tokens.progress !== "none" &&
          (steps ? (
            <div className="lt-steps">
              {[0, 1, 2, 3, 4, 5].map((step) => (
                <i key={step} className={step < 2 ? "lt-on" : undefined} />
              ))}
            </div>
          ) : (
            <div className="lt-bar">
              <i />
            </div>
          ))}
        <div className="lt-q">
          {parts?.question?.numbered === true && <b className="lt-num">1</b>}
          <span>{question}</span>
        </div>
        {/* A conversation (AWK-143): the question as a message, an answer as the reply, the next answers as quick replies. */}
        {chat && <b className="lt-me">{choices[1]}</b>}
        {rating !== undefined && (
          <div className={`lt-scale lt-scale--${rating}`} style={parts?.rating?.accent !== undefined ? ({ "--lt-step": parts.rating.accent } as CSSProperties) : undefined}>
            {[1, 2, 3, 4, 5].map((step) => (
              <i key={step} className={step === 4 ? "lt-on" : undefined}>
                {step}
              </i>
            ))}
          </div>
        )}
        <div className="lt-choices">
          {choices.slice(0, 4).map((choice, index) => (
            <div key={`${index}-${choice}`} className={index === 1 ? "lt-choice lt-choice--on" : "lt-choice"}>
              {keys === "letters" || keys === "badge" || keys === "small-letters" ? <b className="lt-key">{keys === "badge" ? index + 1 : letter(index)}</b> : tokens.components?.choices?.marker !== "none" && controls !== "words" && <i />}
              {choice}
            </div>
          ))}
        </div>
        <div className="lt-foot">
          <span>←</span>
          <span className="lt-button">→</span>
        </div>
      </div>
    </div>
  );
}

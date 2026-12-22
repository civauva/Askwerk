// SPDX-License-Identifier: AGPL-3.0-only
import type { AnswerValue } from "@askwerk/app-client";
import {
  fillPerson,
  personAnswer,
  privacyAgreedCode,
  startingAnswer,
  type AnswerOption,
  type PersonValues,
  type Question,
  type SurveyDefinition,
  type Translate,
  type TranslatedText,
} from "@askwerk/schema";
import { ComboBox, DatePicker, LineIcon, TimeField } from "@askwerk/ui";
import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type { FileTransferCalls } from "./fileTransfer";
import type { RunnerMessageKey } from "./messages";
import { Motion, speedFactor } from "./motion";

/** The slider loads with the first survey that has one (AWK-141), so it stays off the first page's weight. */
const Slider = lazy(() => import("./Slider"));

export type FieldProps = {
  t: Translate<RunnerMessageKey>;
  definition: SurveyDefinition;
  language: string;
  question: Question;
  value: AnswerValue | undefined;
  onChange: (value: AnswerValue | undefined) => void;
  /** The message to show at the question, if any (W8 B). */
  error?: string | undefined;
  onKeyDown?: (event: KeyboardEvent) => void;
  big?: boolean;
  /** Classic layout (W56): the question in focus glows, the others step back. */
  focus?: boolean;
  /** Its place among the page's questions, so they rise in one after another (W56). */
  order?: number;
  /** The privacy notice (AWK-101): shown under its switch, e.g. the question whether to withdraw the agreement. */
  children?: ReactNode;
  /** File uploads (AWK-102): how a file reaches the server. */
  transfer?: FileTransferCalls;
};

/** A response as the person saw it (W77): no notes that ask to change an answer. */
export const ReadOnly = createContext(false);

/** File uploads (AWK-102) load when a survey has one, so the first page stays within its budget. */
const FileAnswer = lazy(() => import("./FileAnswer"));

/** Where the page loads a file of this survey; a width asks for a smaller copy (AWK-17). */
export const AssetUrl = createContext<
  (assetId: string, width?: number) => string
>((assetId) => assetId);

/** Image sizes for srcset: phones get the small copy, wide screens the larger ones. */
const srcSet = (
  url: (assetId: string, width?: number) => string,
  asset: string,
) =>
  [480, 960, 1600].map((width) => `${url(asset, width)} ${width}w`).join(", ");

/** The person's field values per opened survey (AWK-132); texts fill their {person:…} placeholders from them. */
const persons = new WeakMap<SurveyDefinition, PersonValues>();

/** Registers the person's values for a survey as opened; none for an anonymous link, whose texts show their fallbacks. */
export function withPerson(
  definition: SurveyDefinition,
  person: PersonValues | null | undefined,
): void {
  if (person) {
    persons.set(definition, person);
  } else {
    persons.delete(definition);
  }
}

/** The person's values registered for a survey. */
export const personOf = (
  definition: SurveyDefinition,
): PersonValues | undefined => persons.get(definition);

export function textOf(
  text: TranslatedText | undefined,
  language: string,
  definition: SurveyDefinition,
): string {
  const raw =
    text?.[language]?.trim() || text?.[definition.defaultLanguage] || "";
  return raw.includes("{person:")
    ? fillPerson(raw, persons.get(definition))
    : raw;
}

/** The starting answers a new response begins with (AWK-132): shown questions whose field the person has. */
export function startingAnswers(
  definition: SurveyDefinition,
  person: PersonValues | null | undefined,
): Record<string, AnswerValue> {
  const answers: Record<string, AnswerValue> = {};

  for (const question of definition.pages.flatMap((page) => page.questions)) {
    const value =
      question.startsWith === undefined || question.startsWith.hidden === true
        ? undefined
        : personAnswer(person?.[question.startsWith.field] ?? "");
    const start =
      value === undefined ? undefined : startingAnswer(question, value);

    if (start !== undefined && Object.keys(start).length > 0) {
      answers[question.id] = start as AnswerValue;
    }
  }

  return answers;
}

/** Whether an answer holds anything; an emptied one counts as not answered. */
export function isAnswered(value: AnswerValue | undefined): boolean {
  return (
    value !== undefined &&
    (value.option !== undefined ||
      (value.options?.length ?? 0) > 0 ||
      value.number !== undefined ||
      (value.text ?? "").trim() !== "" ||
      (value.date ?? "") !== "" ||
      Object.keys(value.rows ?? {}).length > 0 ||
      (value.order?.length ?? 0) > 0 ||
      (value.files?.length ?? 0) > 0 ||
      value.dontKnow === true)
  );
}

/** Answers that are one choice; after them the classic layout moves on to the next question by itself (W56). */
export const choosesOnce = (question: Question) =>
  ["single", "yes-no", "rating", "nps"].includes(question.type);

/** A multiple choice with one option is a yes box (W56), drawn as a switch: consent, "keep me posted". */
const isConsent = (question: Question) =>
  question.type === "multiple" &&
  question.options?.length === 1 &&
  question.other === undefined;

/** Whether any option of the question has an icon (W56): its choices are then drawn as tiles with the icon on top. */
const hasIcons = (question: Question) =>
  question.options?.some((option) => option.icon !== undefined) === true;

/** Mouths of the drawn faces (W74), from very unhappy (1) to very happy (5); the chosen one eases in from a flat line. */
const mouths = [
  "M16 35 Q24 24 32 35",
  "M17 33 Q24 28.5 31 33",
  "M17 31 Q24 31 31 31",
  "M17 29 Q24 35 31 29",
  "M15 27 Q24 41 33 27",
];
const faceWords = [
  "faceVeryBad",
  "faceBad",
  "faceOkay",
  "faceGood",
  "faceVeryGood",
] as const;
// A few sparks fly from the chosen face (W74 B): where each ends up, from the face's middle.
const sparks = [
  [-22, -18],
  [22, -20],
  [-26, 8],
  [26, 10],
  [0, -28],
];

/**
 * A face Askwerk draws itself (W74, AWK-135), the same on every device, in its mood's colour (or the theme's, by Look):
 * 1 very unhappy … 5 very happy.
 */
function Face({ mood }: { mood: number }) {
  return (
    <svg
      className="run-face"
      data-mood={mood}
      viewBox="0 0 48 48"
      aria-hidden="true"
    >
      <g className="run-face__sparks">
        {sparks.map(([x, y]) => (
          <circle
            key={`${x},${y}`}
            cx="24"
            cy="24"
            r="2.6"
            style={{ "--x": `${x}px`, "--y": `${y}px` } as CSSProperties}
          />
        ))}
      </g>
      <circle className="run-face__head" cx="24" cy="24" r="20" />
      <ellipse className="run-face__eye" cx="17.5" cy="20" rx="2.4" ry="2.8" />
      <ellipse className="run-face__eye" cx="30.5" cy="20" rx="2.4" ry="2.8" />
      <path className="run-face__mouth" d={mouths[mood - 1]} />
    </svg>
  );
}

/** Number key → nth choice; Y/N (English) or J/N (German) for yes/no (W8 C). */
function choiceForKey(
  question: Question,
  key: string,
  language: string,
): string | number | undefined {
  const lower = key.toLowerCase();

  if (question.type === "yes-no") {
    const yesKey = language === "de" ? "j" : "y";
    return lower === yesKey
      ? (question.yes?.code ?? "1")
      : lower === "n"
        ? (question.no?.code ?? "0")
        : undefined;
  }

  const index = Number(key) - 1;

  if (!Number.isInteger(index) || index < 0 || index > 8) {
    return undefined;
  }

  if (question.type === "rating" || question.type === "nps") {
    const min = question.type === "nps" ? 0 : (question.scale?.min ?? 1);
    const max = question.type === "nps" ? 10 : (question.scale?.max ?? 5);
    return min + index <= max ? min + index : undefined;
  }

  if (question.type === "single") {
    return question.options?.[index]?.code;
  }

  return undefined;
}

/** The answer a key gives (W8 C, W56): a choice, a step, or an option of a multiple choice switched on or off. */
export function answerForKey(
  question: Question,
  key: string,
  language: string,
  value: AnswerValue | undefined,
): AnswerValue | undefined {
  if (question.type === "multiple") {
    const index = Number(key) - 1;
    const code =
      Number.isInteger(index) && index >= 0 && index <= 8
        ? question.options?.[index]?.code
        : undefined;

    if (code === undefined) {
      return undefined;
    }

    const chosen = value?.options ?? [];

    return {
      ...value,
      options: chosen.includes(code)
        ? chosen.filter((each) => each !== code)
        : [...chosen, code],
    };
  }

  const choice = choiceForKey(question, key, language);

  return choice === undefined
    ? undefined
    : typeof choice === "number"
      ? { number: choice }
      : { option: choice };
}

/** One question as respondents see it (W8 A, D, G; M4, W56): a group named by its text, the answer, and its error. */
export function QuestionField(props: FieldProps) {
  const {
    t,
    definition,
    language,
    question,
    value,
    onChange,
    error,
    onKeyDown,
    big,
    focus,
    order,
  } = props;
  const id = `q-${question.id}`;
  const text = textOf(question.text, language, definition);
  const help = textOf(question.help, language, definition);
  // A starting answer from the person's details (AWK-132, W73 C) says where it came from while it is unchanged.
  const readOnly = useContext(ReadOnly);
  const fromDetails =
    !readOnly &&
    question.startsWith !== undefined &&
    question.startsWith.hidden !== true &&
    (personOf(definition)?.[question.startsWith.field]?.trim() ?? "") !== "";
  const rise =
    order === undefined ? undefined : ({ "--i": order } as CSSProperties);

  if (question.type === "image" && question.image !== undefined) {
    return <ImageBlock {...props} />;
  }

  if (question.type === "privacy") {
    return <PrivacyNotice {...props} />;
  }

  if (question.type === "text-block") {
    return (
      <section
        className={`run-q run-q--block${big ? " run-q--big" : ""}`}
        id={id}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        style={rise}
      >
        <p className="run-q__block">{text}</p>
      </section>
    );
  }

  function onGroupKeyDown(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    const typing =
      target.tagName === "TEXTAREA" ||
      (target.tagName === "INPUT" &&
        !["radio", "checkbox"].includes((target as HTMLInputElement).type));

    if (!typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const answer = answerForKey(question, event.key, language, value);

      if (answer !== undefined) {
        event.preventDefault();
        onChange(answer.options?.length === 0 ? undefined : answer);
        return;
      }
    }

    onKeyDown?.(event);
  }

  const classes = [
    "run-q",
    error && "run-q--bad",
    big && "run-q--big",
    focus && "run-q--focus",
    isAnswered(value) && "run-q--done",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <fieldset
      className={classes}
      id={id}
      tabIndex={-1}
      aria-describedby={error ? `${id}-error` : undefined}
      onKeyDown={onGroupKeyDown}
      style={rise}
    >
      {/* The number badge (W56): numbered by the page's counter; its check draws itself once the question is answered. */}
      <span className="run-q__num" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="M5 12l5 5 9-10" />
        </svg>
      </span>
      <legend id={`${id}-legend`} className="run-q__title">
        {text}
        {question.required && (
          <span className="run-q__req" aria-hidden="true">
            {" "}
            *
          </span>
        )}
      </legend>
      {help && <p className="run-q__help">{help}</p>}
      {question.image !== undefined && (
        <QuestionImage
          image={question.image}
          alt={textOf(question.image.alt, language, definition)}
        />
      )}
      {error && (
        <p id={`${id}-error`} className="run-q__error">
          {error}
        </p>
      )}
      <Answer {...props} />
      {fromDetails && (
        <p className="run-q__from">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21c1-4.5 4.3-7 8-7s7 2.5 8 7" />
          </svg>
          {t("fromYourDetails")}
        </p>
      )}
      {question.dontKnow === true && (
        <label className="run-choice run-choice--quiet">
          <input
            type="checkbox"
            checked={value?.dontKnow === true}
            onChange={(event) =>
              onChange(event.target.checked ? { dontKnow: true } : undefined)
            }
          />
          <span>{t("dontKnow")}</span>
        </label>
      )}
    </fieldset>
  );
}

function Answer({
  t,
  definition,
  language,
  question,
  value,
  onChange,
  transfer,
}: FieldProps) {
  const name = `answer-${question.id}`;
  const labelOf = (label: TranslatedText) =>
    textOf(label, language, definition);
  const otherField = (chosen: boolean) =>
    question.other !== undefined && (
      <input
        className="run-input run-choice__other"
        aria-label={labelOf(question.other.label)}
        value={value?.other ?? ""}
        tabIndex={chosen ? 0 : -1}
        onChange={(event) =>
          onChange(
            question.type === "multiple"
              ? {
                  options: Array.from(
                    new Set([...(value?.options ?? []), question.other!.code]),
                  ),
                  other: event.target.value,
                }
              : { option: question.other!.code, other: event.target.value },
          )
        }
      />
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
      const kind = question.type === "nps" ? "nps" : display;
      const chosen = value?.number;
      const chosenIndex = chosen === undefined ? -1 : steps.indexOf(chosen);
      // Numbers slide one marker to the chosen step (W56); 0–10 colours the chosen step from red to green.
      const scaleStyle = {
        "--steps": steps.length,
        "--v": Math.max(0, chosenIndex),
      } as CSSProperties;
      const symbol = (step: number, index: number): ReactNode => {
        switch (display) {
          case "stars":
            // A filled star (W55): in the accent up to the chosen step, the line colour after it.
            return (
              <svg
                className={
                  chosen !== undefined && step <= chosen
                    ? "run-star run-star--on"
                    : "run-star"
                }
                viewBox="0 0 24 24"
              >
                <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" />
              </svg>
            );
          case "dots":
            return (
              <i
                className="run-dot"
                style={{ width: 12 + index * 3, height: 12 + index * 3 }}
              />
            );
          case "faces": {
            // Three faces take the ends and the middle; their words are Bad, Okay and Good.
            const mood =
              steps.length === 3 ? [1, 3, 5][index]! : Math.min(5, index + 1);
            const word =
              steps.length === 3
                ? (["faceBad", "faceOkay", "faceGood"] as const)[index]!
                : faceWords[mood - 1]!;

            return (
              <>
                <Face mood={mood} />
                {chosen === step && (
                  <span className="run-face__word">{t(word)}</span>
                )}
              </>
            );
          }
          default:
            return step;
        }
      };

      return (
        <>
          <div
            className={`run-scale run-scale--${kind}${chosenIndex >= 0 ? " run-scale--set" : ""}`}
            style={scaleStyle}
          >
            {kind === "numbers" && (
              <span className="run-scale__marker" aria-hidden="true" />
            )}
            {steps.map((step, index) => (
              <label
                key={step}
                className={
                  chosen === step
                    ? "run-scale__step run-scale__step--on"
                    : "run-scale__step"
                }
                style={
                  kind === "nps"
                    ? ({ "--n": step - min } as CSSProperties)
                    : undefined
                }
              >
                <input
                  type="radio"
                  className="run-visually-hidden"
                  name={name}
                  checked={chosen === step}
                  onChange={() => onChange({ number: step })}
                />
                <span className="run-visually-hidden">{step}</span>
                <span aria-hidden="true">{symbol(step, index)}</span>
              </label>
            ))}
          </div>
          {(question.scale?.minLabel || question.scale?.maxLabel) && (
            <div className="run-scale__ends" aria-hidden="true">
              <span>{labelOf(question.scale?.minLabel ?? {})}</span>
              <span>{labelOf(question.scale?.maxLabel ?? {})}</span>
            </div>
          )}
        </>
      );
    }
    case "slider": {
      const scale = question.scale ?? { min: 0, max: 100, step: 1 };

      return (
        <Suspense fallback={<div className="run-slider-wait" />}>
          <Slider
            look={scale.look ?? "track"}
            min={scale.min}
            max={scale.max}
            step={scale.step ?? 1}
            value={value?.number}
            minLabel={labelOf(scale.minLabel ?? {})}
            maxLabel={labelOf(scale.maxLabel ?? {})}
            showValue={scale.showValue !== false}
            labelledBy={`q-${question.id}-legend`}
            texts={{
              hint: t("sliderHint"),
              notAnswered: t("notAnswered"),
              clear: t("clearAnswer"),
            }}
            onChange={(number) =>
              onChange(number === undefined ? undefined : { number })
            }
          />
        </Suspense>
      );
    }
    case "yes-no": {
      const answers = [
        [
          question.yes?.code ?? "1",
          question.yes?.label ? labelOf(question.yes.label) : t("yes"),
          language === "de" ? "J" : "Y",
        ],
        [
          question.no?.code ?? "0",
          question.no?.label ? labelOf(question.no.label) : t("no"),
          "N",
        ],
      ] as const;

      return (
        <div className="run-yesno">
          {answers.map(([code, label, key]) => (
            <label
              key={code}
              className={
                value?.option === code
                  ? "run-yesno__answer run-yesno__answer--on"
                  : "run-yesno__answer"
              }
            >
              <input
                type="radio"
                className="run-visually-hidden"
                name={name}
                checked={value?.option === code}
                onChange={() => onChange({ option: code })}
              />
              <span>{label}</span>
              <kbd aria-hidden="true">{key}</kbd>
            </label>
          ))}
        </div>
      );
    }
    case "single":
      return (
        <div
          className={
            hasIcons(question)
              ? "run-choices run-choices--icons"
              : "run-choices"
          }
        >
          {question.options?.map((option, index) => (
            <label
              key={option.code}
              className={
                value?.option === option.code
                  ? "run-choice run-choice--on"
                  : "run-choice"
              }
            >
              <input
                type="radio"
                name={name}
                checked={value?.option === option.code}
                onChange={() => onChange({ option: option.code })}
              />
              <Picture asset={option.image?.asset} />
              <OptionText option={option} labelOf={labelOf} />
              {index < 9 && (
                <kbd aria-hidden="true" className="run-choice__key">
                  {index + 1}
                </kbd>
              )}
            </label>
          ))}
          {question.other !== undefined && (
            <label
              className={
                value?.option === question.other.code
                  ? "run-choice run-choice--on"
                  : "run-choice"
              }
            >
              <input
                type="radio"
                name={name}
                checked={value?.option === question.other.code}
                onChange={() =>
                  onChange({
                    option: question.other!.code,
                    other: value?.other ?? "",
                  })
                }
              />
              <span>{labelOf(question.other.label)}</span>
              {otherField(value?.option === question.other.code)}
            </label>
          )}
        </div>
      );
    case "multiple": {
      const chosen = value?.options ?? [];
      const toggle = (code: string, on: boolean) => {
        const next = on
          ? [...chosen, code]
          : chosen.filter((each) => each !== code);
        const keepOther = next.includes(question.other?.code ?? "")
          ? { other: value?.other ?? "" }
          : {};
        onChange(
          next.length === 0 ? undefined : { options: next, ...keepOther },
        );
      };

      if (isConsent(question)) {
        const option = question.options![0]!;

        return (
          <label
            className={
              chosen.includes(option.code)
                ? "run-consent run-consent--on"
                : "run-consent"
            }
          >
            <input
              type="checkbox"
              role="switch"
              className="run-visually-hidden"
              checked={chosen.includes(option.code)}
              onChange={(event) => toggle(option.code, event.target.checked)}
            />
            <span className="run-switch" aria-hidden="true" />
            <span>{labelOf(option.label)}</span>
          </label>
        );
      }

      // Plain options are chips with a check (W56); options with icons, notes or pictures stay tiles.
      const chips =
        !hasIcons(question) &&
        question.options?.every(
          (option) => option.image === undefined && option.note === undefined,
        ) === true;

      return (
        <div
          className={`run-choices${chips ? " run-choices--chips" : ""}${hasIcons(question) ? " run-choices--icons" : ""}`}
        >
          {question.options?.map((option) => (
            <label
              key={option.code}
              className={
                chosen.includes(option.code)
                  ? "run-choice run-choice--on"
                  : "run-choice"
              }
            >
              <input
                type="checkbox"
                checked={chosen.includes(option.code)}
                onChange={(event) => toggle(option.code, event.target.checked)}
              />
              <Picture asset={option.image?.asset} />
              <OptionText option={option} labelOf={labelOf} />
            </label>
          ))}
          {question.other !== undefined && (
            <div
              className={
                chosen.includes(question.other.code)
                  ? "run-choice run-choice--on"
                  : "run-choice"
              }
            >
              <label className="run-choice__label">
                <input
                  type="checkbox"
                  checked={chosen.includes(question.other.code)}
                  onChange={(event) =>
                    toggle(question.other!.code, event.target.checked)
                  }
                />
                <span>{labelOf(question.other.label)}</span>
              </label>
              {otherField(chosen.includes(question.other.code))}
            </div>
          )}
        </div>
      );
    }
    case "dropdown": {
      const options = [
        ...(question.options ?? []).map((option) => ({
          value: option.code,
          label: labelOf(option.label),
        })),
      ];
      const sorted =
        question.order === "alphabetical"
          ? options.sort((a, b) => a.label.localeCompare(b.label, language))
          : options;

      return (
        <>
          <ComboBox
            labelledBy={`q-${question.id}-legend`}
            options={
              question.other
                ? [
                    ...sorted,
                    {
                      value: question.other.code,
                      label: labelOf(question.other.label),
                    },
                  ]
                : sorted
            }
            value={value?.option ?? null}
            onChange={(option) =>
              onChange({
                option,
                ...(option === question.other?.code && {
                  other: value?.other ?? "",
                }),
              })
            }
            texts={{
              choose: t("choose"),
              search: t("search"),
              results: (shown, total) => t("results", { shown, total }),
              noResults: t("noResults"),
            }}
          />
          {question.other !== undefined &&
            value?.option === question.other.code &&
            otherField(true)}
        </>
      );
    }
    case "short-text":
    case "number": {
      const type =
        question.format === "email"
          ? "email"
          : question.format === "phone"
            ? "tel"
            : question.format === "url"
              ? "url"
              : "text";

      return (
        <input
          className="run-input"
          type={type}
          inputMode={
            question.type === "number"
              ? "decimal"
              : type === "text"
                ? undefined
                : type === "tel"
                  ? "tel"
                  : type
          }
          autoComplete={
            question.format === "email"
              ? "email"
              : question.format === "phone"
                ? "tel"
                : "off"
          }
          aria-labelledby={`q-${question.id}-legend`}
          placeholder={
            textOf(question.placeholder, language, definition) || undefined
          }
          value={
            question.type === "number"
              ? (value?.number ?? "")
              : (value?.text ?? "")
          }
          onChange={(event) => {
            const raw = event.target.value;

            if (question.type === "number") {
              const parsed = Number(raw.replace(",", "."));
              onChange(
                raw.trim() === "" || Number.isNaN(parsed)
                  ? undefined
                  : { number: parsed },
              );
            } else {
              onChange(raw === "" ? undefined : { text: raw });
            }
          }}
        />
      );
    }
    case "long-text":
      return (
        <div className="run-field">
          <textarea
            className="run-input run-input--long"
            aria-labelledby={`q-${question.id}-legend`}
            maxLength={2000}
            placeholder={t("yourAnswer")}
            value={value?.text ?? ""}
            onChange={(event) =>
              onChange(
                event.target.value === ""
                  ? undefined
                  : { text: event.target.value },
              )
            }
          />
          <span className="run-count" aria-hidden="true">
            {t("characters", { count: (value?.text ?? "").length, max: 2000 })}
          </span>
        </div>
      );
    case "date":
      return (
        <DateAnswer
          t={t}
          definition={definition}
          language={language}
          question={question}
          value={value}
          onChange={onChange}
        />
      );
    case "matrix":
      return (
        <table className="run-matrix">
          <thead>
            <tr>
              <td />
              {question.options?.map((option) => (
                <th key={option.code} scope="col">
                  {labelOf(option.label)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {question.rows?.map((row) => (
              <tr key={row.code}>
                <th scope="row">{labelOf(row.label)}</th>
                {question.options?.map((option) => (
                  <td key={option.code} data-label={labelOf(option.label)}>
                    <input
                      type="radio"
                      name={`${name}-${row.code}`}
                      aria-label={`${labelOf(row.label)}: ${labelOf(option.label)}`}
                      checked={value?.rows?.[row.code] === option.code}
                      onChange={() =>
                        onChange({
                          rows: { ...value?.rows, [row.code]: option.code },
                        })
                      }
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case "file":
      return (
        <Suspense fallback={null}>
          <FileAnswer
            transfer={transfer!}
            language={language}
            question={question}
            value={value}
            onChange={onChange}
          />
        </Suspense>
      );
    case "ranking":
      return (
        <RankingAnswer
          t={t}
          definition={definition}
          language={language}
          question={question}
          value={value}
          onChange={onChange}
        />
      );
    default:
      return null;
  }
}

function DateAnswer({ t, language, question, value, onChange }: FieldProps) {
  const mode = question.mode ?? "date";
  const [datePart, timePart] =
    mode === "date-time"
      ? (value?.date?.split("T") ?? [undefined, undefined])
      : [undefined, undefined];
  const dateTexts = {
    openCalendar: t("chooseDate"),
    previousMonth: t("previousMonth"),
    nextMonth: t("nextMonth"),
    invalid: t("dateInvalid"),
  };
  const timeTexts = { chooseTime: t("chooseTime"), invalid: t("timeInvalid") };
  const id = `q-${question.id}-answer`;
  const today = new Date().toISOString().slice(0, 10);
  const limit = (bound: string | undefined) =>
    bound === "today" ? today : bound;
  const set = (date: string | null | undefined) =>
    onChange(date ? { date } : undefined);

  if (mode === "time") {
    return (
      <span className="run-date">
        <label className="run-visually-hidden" htmlFor={id}>
          {t("time")}
        </label>
        <TimeField
          id={id}
          value={value?.date ?? null}
          minuteStep={question.minuteStep ?? 15}
          texts={timeTexts}
          onChange={set}
        />
      </span>
    );
  }

  if (mode === "date-time") {
    const join = (
      date: string | null | undefined,
      time: string | null | undefined,
    ) =>
      date && time
        ? `${date}T${time}`
        : date
          ? `${date}T${time ?? ""}`
          : undefined;

    return (
      <span className="run-date">
        <label className="run-visually-hidden" htmlFor={`${id}-date`}>
          {t("date")}
        </label>
        <DatePicker
          id={`${id}-date`}
          locale={language}
          value={datePart ?? null}
          texts={dateTexts}
          min={limit(question.earliest)?.slice(0, 10)}
          max={limit(question.latest)?.slice(0, 10)}
          onChange={(date) => set(join(date, timePart))}
        />
        <label className="run-visually-hidden" htmlFor={`${id}-time`}>
          {t("time")}
        </label>
        <TimeField
          id={`${id}-time`}
          value={timePart || null}
          minuteStep={question.minuteStep ?? 15}
          texts={timeTexts}
          onChange={(time) => set(join(datePart, time))}
        />
      </span>
    );
  }

  return (
    <span className="run-date">
      <label className="run-visually-hidden" htmlFor={id}>
        {t("date")}
      </label>
      <DatePicker
        id={id}
        locale={language}
        value={value?.date ?? null}
        texts={dateTexts}
        min={limit(question.earliest)}
        max={limit(question.latest)}
        onChange={set}
      />
    </span>
  );
}

function RankingAnswer({
  t,
  definition,
  language,
  question,
  value,
  onChange,
}: FieldProps) {
  const motion = useContext(Motion);
  const codes = (question.options ?? []).map((option) => option.code);
  const order = value?.order ?? codes;
  const optionOf = (code: string) =>
    question.options?.find((option) => option.code === code);
  const labelOf = (code: string) =>
    textOf(optionOf(code)?.label, language, definition);
  const items = useRef(new Map<string, HTMLLIElement>());
  const before = useRef<Map<string, number> | null>(null);

  // FLIP (W56): each item starts where it was and glides to its new place; only transform moves.
  useLayoutEffect(() => {
    const first = before.current;
    before.current = null;

    if (first === null || !motion.feedback) {
      return;
    }

    for (const [code, element] of items.current) {
      const moved =
        (first.get(code) ?? 0) - element.getBoundingClientRect().top;

      if (moved !== 0) {
        element.animate?.(
          [{ transform: `translateY(${moved}px)` }, { transform: "none" }],
          {
            duration: 380 * speedFactor(motion),
            easing: "cubic-bezier(.2,.8,.2,1)",
          },
        );
      }
    }
  }, [order, motion]);

  const move = (index: number, by: number) => {
    before.current = new Map(
      [...items.current].map(([code, element]) => [
        code,
        element.getBoundingClientRect().top,
      ]),
    );
    const next = [...order];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    onChange({ order: next });
  };

  return (
    <ol className="run-ranking">
      {order.map((code, index) => {
        const option = optionOf(code);
        const note =
          option?.note === undefined
            ? ""
            : textOf(option.note, language, definition);

        return (
          <li
            key={code}
            className="run-choice"
            ref={(element) => {
              if (element === null) {
                items.current.delete(code);
              } else {
                items.current.set(code, element);
              }
            }}
          >
            <span className="run-ranking__place" aria-hidden="true">
              {index + 1}
            </span>
            <span className="run-ranking__label">
              {labelOf(code)}
              {note && <small className="run-choice__note"> · {note}</small>}
            </span>
            <span className="run-ranking__moves">
              <button
                type="button"
                className="run-icon-button"
                aria-label={t("moveUp", { item: labelOf(code) })}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                className="run-icon-button"
                aria-label={t("moveDown", { item: labelOf(code) })}
                disabled={index === order.length - 1}
                onClick={() => move(index, 1)}
              >
                ↓
              </button>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** An image block (AWK-17, W10 F1): the image with its alt text, an optional caption, size and alignment. */
function ImageBlock({
  question,
  language,
  definition,
  big,
  order,
}: FieldProps) {
  const url = useContext(AssetUrl);
  const image = question.image!;
  const caption = textOf(question.text, language, definition);

  return (
    <section
      className={`run-q run-q--block${big ? " run-q--big" : ""}`}
      id={`q-${question.id}`}
      tabIndex={-1}
      style={
        order === undefined ? undefined : ({ "--i": order } as CSSProperties)
      }
    >
      <figure
        className={`run-figure run-figure--${image.size ?? "full"} run-figure--${image.align ?? "centre"}`}
      >
        <img
          src={url(image.asset, 960)}
          srcSet={srcSet(url, image.asset)}
          sizes="(max-width: 700px) 100vw, 640px"
          alt={textOf(image.alt, language, definition)}
        />
        {caption && <figcaption>{caption}</figcaption>}
      </figure>
    </section>
  );
}

/** The image that goes with a question. */
function QuestionImage({
  image,
  alt,
}: {
  image: { readonly asset: string };
  alt: string;
}) {
  const url = useContext(AssetUrl);

  return (
    <img
      className="run-q__image"
      src={url(image.asset, 960)}
      srcSet={srcSet(url, image.asset)}
      sizes="(max-width: 700px) 100vw, 640px"
      alt={alt}
    />
  );
}

/** An option's icon, label and short note (W56); the icon is decorative, the label names the option. */
function OptionText({
  option,
  labelOf,
}: {
  option: AnswerOption;
  labelOf: (label: TranslatedText) => string;
}) {
  const note = option.note === undefined ? "" : labelOf(option.note);

  return (
    <>
      {option.icon !== undefined && (
        <LineIcon name={option.icon} className="run-choice__icon" />
      )}
      <span className="run-choice__text">
        {labelOf(option.label)}
        {note && (
          <>
            {" "}
            <small className="run-choice__note">{note}</small>
          </>
        )}
      </span>
    </>
  );
}

/** An option's picture; the option's label names it, so the image itself is decorative. */
function Picture({ asset }: { asset: string | undefined }) {
  const url = useContext(AssetUrl);

  return asset === undefined ? null : (
    <img className="run-choice__picture" src={url(asset, 480)} alt="" />
  );
}

/** Web addresses in a privacy notice (AWK-101): with http(s) or www., without the punctuation that ends a sentence. */
const webAddress = /(?:https?:\/\/|www\.)[^\s<>"]*[^\s<>".,;:!?)\]'»“”]/g;

/** A paragraph of a notice with its web addresses as links that open beside the survey. */
function withLinks(paragraph: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let at = 0;

  for (const match of paragraph.matchAll(webAddress)) {
    parts.push(paragraph.slice(at, match.index));
    parts.push(
      <a
        key={match.index}
        href={match[0].startsWith("www.") ? `https://${match[0]}` : match[0]}
        target="_blank"
        rel="noopener noreferrer"
      >
        {match[0]}
      </a>,
    );
    at = match.index + match[0].length;
  }

  parts.push(paragraph.slice(at));

  return parts;
}

/** The privacy notice (AWK-101): its heading, the notice, and the "I agree" switch unless it is information only. */
function PrivacyNotice({
  definition,
  language,
  question,
  value,
  onChange,
  onKeyDown,
  big,
  order,
  children,
}: FieldProps) {
  const id = `q-${question.id}`;
  const agreed = value?.option === privacyAgreedCode;
  const paragraphs = textOf(question.notice, language, definition)
    .split(/\n+/)
    .filter((paragraph) => paragraph.trim() !== "");

  return (
    <section
      className={`run-q run-q--privacy${big ? " run-q--big" : ""}`}
      id={id}
      tabIndex={-1}
      aria-labelledby={`${id}-legend`}
      onKeyDown={onKeyDown}
      style={
        order === undefined ? undefined : ({ "--i": order } as CSSProperties)
      }
    >
      <h2 id={`${id}-legend`} className="run-q__title">
        {textOf(question.text, language, definition)}
      </h2>
      {paragraphs.map((paragraph, index) => (
        <p key={index} className="run-q__block">
          {withLinks(paragraph)}
        </p>
      ))}
      {(question.privacy?.mode ?? "inform") !== "inform" && (
        <label
          className={
            agreed
              ? "run-consent run-consent--on run-q__agree"
              : "run-consent run-q__agree"
          }
        >
          <input
            type="checkbox"
            role="switch"
            className="run-visually-hidden"
            checked={agreed}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? { option: privacyAgreedCode }
                  : undefined,
              )
            }
          />
          <span className="run-switch" aria-hidden="true" />
          <span>{textOf(question.privacy?.agree, language, definition)}</span>
        </label>
      )}
      {children}
    </section>
  );
}

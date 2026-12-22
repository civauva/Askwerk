// SPDX-License-Identifier: AGPL-3.0-only
// The slider question in three looks (AWK-141): a filled track with the value on the handle, a ruler with a big number,
// and bars that rise. One real range input lies over the drawing, so keys, touch and screen readers work the same in
// every look; the drawing only follows its value. Untouched, nothing is filled, so it never looks half answered.
import type { CSSProperties } from "react";
import "./slider.css";

type Props = {
  readonly look: "track" | "ruler" | "bars";
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number | undefined;
  readonly minLabel: string;
  readonly maxLabel: string;
  readonly showValue: boolean;
  readonly labelledBy: string;
  readonly texts: {
    readonly hint: string;
    readonly notAnswered: string;
    readonly clear: string;
  };
  readonly onChange: (value: number | undefined) => void;
};

/** Ruler numbers: the fewest round marks that land on steps (every 10, else 5, else any whole step). */
export function rulerMarks(min: number, max: number, step: number): number[] {
  const range = max - min;
  const fits = (parts: number) =>
    Number.isInteger(range / parts) && (range / parts) % step === 0;
  const candidates = [10, 5, 6, 4, 8, 3, 2];
  const parts =
    candidates.find((each) => fits(each) && (range / each) % 10 === 0) ??
    candidates.find((each) => fits(each) && (range / each) % 5 === 0) ??
    candidates.find(fits) ??
    1;

  return Array.from(
    { length: parts + 1 },
    (_, index) => min + (range / parts) * index,
  );
}

export default function Slider({
  look,
  min,
  max,
  step,
  value,
  minLabel,
  maxLabel,
  showValue,
  labelledBy,
  texts,
  onChange,
}: Props) {
  const answered = value !== undefined;
  const fraction = answered ? (value - min) / (max - min || 1) : 0;
  const steps = Math.round((max - min) / step) + 1;
  const shown =
    value === min && minLabel
      ? minLabel
      : value === max && maxLabel
        ? maxLabel
        : String(value);
  const style = {
    "--f": fraction.toFixed(4),
    "--fill": `${Math.round(fraction * 100)}%`,
  } as CSSProperties;
  const hint = (
    <span className="run-slider__hint">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M3 8h10M5.5 5.5 3 8l2.5 2.5M10.5 5.5 13 8l-2.5 2.5" />
      </svg>
      {texts.hint}
    </span>
  );
  const marks = look === "ruler" ? rulerMarks(min, max, step) : [];
  // A tick per step (W31), at most 21; more steps get 11 evenly spread. The ruler has 5 small ones between its numbers.
  const ticks =
    look === "ruler"
      ? Math.min((marks.length - 1) * (marks.length <= 7 ? 5 : 2), steps - 1) +
        1
      : look === "bars"
        ? Math.min(steps, 31)
        : steps <= 21
          ? steps
          : 11;
  const at = Math.round(fraction * (ticks - 1));

  return (
    <div
      className={`run-slider run-slider--${look}${answered ? "" : " run-slider--untouched"}`}
      style={style}
    >
      {look === "ruler" && (
        <div className="run-slider__big" aria-hidden="true">
          {answered && showValue ? (
            <span key={value}>
              {value}
              {(value === min && minLabel) || (value === max && maxLabel) ? (
                <small> · {shown}</small>
              ) : null}
            </span>
          ) : answered ? null : (
            hint
          )}
        </div>
      )}
      <div className="run-slider__area">
        {look === "track" && (
          <>
            {!answered && hint}
            <div className="run-slider__track" aria-hidden="true" />
            <div className="run-slider__ticks" aria-hidden="true">
              {Array.from({ length: ticks }, (_, index) => (
                <i
                  key={index}
                  className={
                    answered && index / (ticks - 1 || 1) <= fraction
                      ? "in"
                      : undefined
                  }
                />
              ))}
            </div>
            <div className="run-slider__thumb" aria-hidden="true" />
            {answered && showValue && (
              <output className="run-slider__value" aria-hidden="true">
                <span key={value}>{shown}</span>
              </output>
            )}
          </>
        )}
        {look === "ruler" && (
          <>
            <div className="run-slider__ticks" aria-hidden="true">
              {Array.from({ length: ticks }, (_, index) => (
                <i
                  key={index}
                  className={
                    [
                      (index * (marks.length - 1)) % (ticks - 1 || 1) === 0
                        ? "major"
                        : "",
                      answered && index <= at ? "in" : "",
                    ]
                      .join(" ")
                      .trim() || undefined
                  }
                />
              ))}
            </div>
            <div className="run-slider__numbers" aria-hidden="true">
              {marks.map((mark) => (
                <span key={mark}>{mark}</span>
              ))}
            </div>
            <div className="run-slider__thumb" aria-hidden="true" />
          </>
        )}
        {look === "bars" && (
          <>
            <div className="run-slider__ticks" aria-hidden="true">
              {Array.from({ length: ticks }, (_, index) => (
                <i
                  key={index}
                  className={
                    answered
                      ? index < at
                        ? "in"
                        : index === at
                          ? "at"
                          : undefined
                      : undefined
                  }
                  style={
                    {
                      "--h": `${30 + (70 * index) / (ticks - 1 || 1)}%`,
                      "--i": index,
                    } as CSSProperties
                  }
                />
              ))}
            </div>
            <output className="run-slider__value" aria-hidden="true">
              {answered ? showValue && <span key={value}>{shown}</span> : hint}
            </output>
          </>
        )}
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value ?? Math.round((min + max) / 2)}
          aria-labelledby={labelledBy}
          aria-valuetext={answered ? String(value) : texts.notAnswered}
          onChange={(event) => onChange(Number(event.target.value))}
          onPointerDown={(event) =>
            !answered &&
            onChange(Number((event.target as HTMLInputElement).value))
          }
        />
      </div>
      {(look !== "ruler" || minLabel || maxLabel) && (
        <div className="run-scale__ends" aria-hidden="true">
          {look === "ruler" ? (
            <>
              <span>{minLabel}</span>
              <span>{maxLabel}</span>
            </>
          ) : (
            <>
              <span>
                <b>{min}</b>
                {minLabel && ` · ${minLabel}`}
              </span>
              <span>
                <b>{max}</b>
                {maxLabel && ` · ${maxLabel}`}
              </span>
            </>
          )}
        </div>
      )}
      {answered && (
        <button
          type="button"
          className="run-link run-slider__clear"
          onClick={() => onChange(undefined)}
        >
          {texts.clear}
        </button>
      )}
    </div>
  );
}

// SPDX-License-Identifier: AGPL-3.0-only
import type { AnswerValue } from "@askwerk/app-client";
import { createTranslator, type Question, type SurveyDefinition } from "@askwerk/schema";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runnerMessages } from "./messages";
import { QuestionField } from "./QuestionField";

afterEach(cleanup);

const both = (de: string, en: string) => ({ de, en });
const t = createTranslator(runnerMessages, "en");

function field(question: Question, value?: AnswerValue, onChange: (value: AnswerValue | undefined) => void = () => undefined) {
  const definition: SurveyDefinition = { schemaVersion: 1, languages: ["de", "en"], defaultLanguage: "de", pages: [{ id: "p1", questions: [question] }] };

  return render(<QuestionField t={t} definition={definition} language="en" question={question} value={value} onChange={onChange} />);
}

const slider: Question = {
  id: "wait",
  variable: "WAIT",
  type: "slider",
  text: both("Wartezeit?", "Waiting time?"),
  required: false,
  scale: { min: 0, max: 60, step: 5, minLabel: both("Keine", "No wait"), maxLabel: both("Lang", "Long wait") },
};

describe("Slider (demo glitches, AWK-23)", () => {
  // The slider loads lazily (AWK-141): wait for it.
  const sliderField = async (...args: Parameters<typeof field>) => {
    const shown = field(...args);
    await screen.findByRole("slider");
    return shown;
  };

  it("shows no fill before it is answered, and fills up to the answer", async () => {
    const drawn = (container: HTMLElement) => container.querySelector<HTMLElement>(".run-slider")!;
    const untouched = (await sliderField(slider)).container;

    expect(drawn(untouched).style.getPropertyValue("--fill")).toBe("0%");
    expect(drawn(untouched).className).toContain("run-slider--untouched");
    cleanup();
    const answered = (await sliderField(slider, { number: 15 })).container;
    expect(drawn(answered).style.getPropertyValue("--fill")).toBe("25%");
    // The value rides the handle (AWK-141).
    expect(answered.querySelector(".run-slider__value")!.textContent).toBe("15");
  });

  it("shows the numbers and the end labels at the ends (W31)", async () => {
    const { container } = await sliderField(slider);

    expect([...container.querySelectorAll(".run-scale__ends span")].map((end) => end.textContent)).toEqual(["0 · No wait", "60 · Long wait"]);
  });

  it("asks to tap or drag before it is answered, with a tick per step, and is still unanswered (W31)", async () => {
    const { container } = await sliderField(slider);

    expect(screen.getByText("Tap or drag to answer")).toBeTruthy();
    expect(container.querySelectorAll(".run-slider__ticks i")).toHaveLength(13);
    expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toBe("Not answered yet");
    expect(screen.queryByRole("button", { name: "Clear answer" })).toBeNull();
  });

  it("clears an answer (W31)", async () => {
    const onChange = vi.fn();
    await sliderField(slider, { number: 15 }, onChange);

    fireEvent.click(screen.getByRole("button", { name: "Clear answer" }));

    expect(onChange).toHaveBeenCalledWith(undefined);
  });

  it("offers a ruler with round numbers and the answer in large type (AWK-141)", async () => {
    const { container } = await sliderField({ ...slider, scale: { ...slider.scale!, look: "ruler" } }, { number: 25 });

    expect([...container.querySelectorAll(".run-slider__numbers span")].map((mark) => mark.textContent)).toEqual(["0", "10", "20", "30", "40", "50", "60"]);
    expect(container.querySelector(".run-slider__big")!.textContent).toBe("25");
    expect(container.querySelectorAll(".run-slider__ticks i.major")).toHaveLength(7);
    expect([...container.querySelectorAll(".run-scale__ends span")].map((end) => end.textContent)).toEqual(["No wait", "Long wait"]);
    expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toBe("25");
  });

  it("offers bars that light up to the answer, the end's word at the end (AWK-141)", async () => {
    const { container } = await sliderField({ ...slider, scale: { ...slider.scale!, look: "bars" } }, { number: 60 });
    const bars = [...container.querySelectorAll(".run-slider__ticks i")];

    expect(bars).toHaveLength(13);
    expect(bars.filter((bar) => bar.className === "in")).toHaveLength(12);
    expect(bars.at(-1)!.className).toBe("at");
    expect(container.querySelector(".run-slider__value")!.textContent).toBe("Long wait");
  });

  it("shows the numbers at the ends when there are no labels", async () => {
    const { container } = await sliderField({ ...slider, scale: { min: 0, max: 60, step: 5 } });

    expect([...container.querySelectorAll(".run-scale__ends span")].map((end) => end.textContent)).toEqual(["0", "60"]);
  });
});

describe("Faces (W74, AWK-135)", () => {
  const clean: Question = { id: "clean", variable: "CLEAN", type: "rating", display: "faces", text: both("Sauber?", "Clean?"), required: false, scale: { min: 1, max: 5 } };

  it("draws five faces itself, from unhappy to happy, each in its mood, with no emoji", () => {
    const { container } = field(clean);
    const faces = [...container.querySelectorAll(".run-scale__step svg.run-face")];

    expect(faces).toHaveLength(5);
    expect(faces.map((face) => face.getAttribute("data-mood"))).toEqual(["1", "2", "3", "4", "5"]);
    expect(container.textContent).not.toMatch(/[\u{1F600}-\u{1F64F}]/u);
  });

  it("shows the chosen face's word under it, and keeps the number for screen readers", () => {
    const { container } = field(clean, { number: 4 });
    const chosen = container.querySelector(".run-scale__step--on")!;

    expect(chosen.querySelector(".run-face__word")?.textContent).toBe("Good");
    expect(container.querySelectorAll(".run-face__word")).toHaveLength(1);
    expect(chosen.querySelector("input")?.checked).toBe(true);
  });

  it("gives three faces the moods of the ends and the middle", () => {
    const { container } = field({ ...clean, scale: { min: 1, max: 3 } }, { number: 1 });

    expect([...container.querySelectorAll("svg.run-face")].map((face) => face.getAttribute("data-mood"))).toEqual(["1", "3", "5"]);
    expect(container.querySelector(".run-face__word")?.textContent).toBe("Bad");
  });
});

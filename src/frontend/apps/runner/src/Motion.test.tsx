// SPDX-License-Identifier: AGPL-3.0-only
// W55 and W56 (AWK-87): welcome styles, the question styling, keys, focus and motion in the runner.
import { themePresets, type Question, type SurveyDefinition, type ThemeTokens } from "@askwerk/schema";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlayableEffect } from "./motion";
import { Runner } from "./Runner";
import { FakeRunClient } from "./testing";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const both = (de: string, en: string) => ({ de, en });
const look = (id: string): ThemeTokens => themePresets.find((preset) => preset.id === id)!.tokens;

const channel: Question = {
  id: "channel",
  variable: "CHANNEL",
  type: "single",
  text: both("Wie haben Sie gespendet?", "How did you give?"),
  required: true,
  options: [
    { code: "1", icon: "screen", label: both("Online-Formular", "Online form"), note: both("Auf unserer Website", "On our website") },
    { code: "2", icon: "bank", label: both("Überweisung", "Bank transfer") },
  ],
};

const fundraising: SurveyDefinition = {
  schemaVersion: 1,
  languages: ["de", "en"],
  defaultLanguage: "de",
  welcome: {
    title: both("Wie war Ihre Spende?", "How was your giving experience?"),
    text: both("Danke.", "Thank you."),
    eyebrow: both("Für unsere Spender · 2026", "For our donors · 2026"),
    quote: both("„Jede Spende hilft.“", "“Every gift helps.”"),
    figures: [
      { value: 1240, label: both("Läufer", "runners") },
      { value: 48300, currency: "EUR", label: both("gesammelt", "raised") },
    ],
    goal: { raised: 31200, target: 50000, currency: "EUR" },
  },
  endPage: { text: both("Danke fürs Spenden! Ihre Antworten sind da.", "Thank you for giving! Your answers are in.") },
  pages: [
    {
      id: "p1",
      title: both("Ihre Spende", "Your gift"),
      questions: [
        channel,
        { id: "easy", variable: "EASY", type: "rating", text: both("Wie leicht?", "How easy was it?"), required: false, scale: { min: 1, max: 5 } },
        { id: "nps", variable: "NPS", type: "nps", text: both("Empfehlen?", "Recommend us?"), required: false },
      ],
    },
    {
      id: "p2",
      questions: [
        { id: "topics", variable: "TOPICS", type: "multiple", text: both("Worüber?", "What about?"), required: false, options: [{ code: "a", label: both("Geld", "Money") }, { code: "b", label: both("Familien", "Families") }] },
        { id: "consent", variable: "CONSENT", type: "multiple", text: both("Dürfen wir?", "May we?"), required: false, options: [{ code: "1", label: both("Ja, gern", "Yes, please") }] },
        { id: "help", variable: "HELP", type: "ranking", text: both("Was zählt?", "What matters?"), required: false, options: [{ code: "m", icon: "meal", label: both("Essen", "Meals"), note: both("2.300 im Winter", "2,300 last winter") }, { code: "b", label: both("Betten", "Beds") }] },
      ],
    },
  ],
};

function open(tokens: ThemeTokens | undefined, props: { personal?: boolean; reducedMotion?: boolean; play?: PlayableEffect } = {}, definition = fundraising) {
  const client = new FakeRunClient(definition, null, "open", tokens);
  const view = render(<Runner client={client} surveyId="s1" initialLocale="en" reducedMotion={props.reducedMotion ?? true} personal={props.personal ?? false} {...(props.play !== undefined && { play: props.play })} />);

  return { client, ...view };
}

async function start() {
  fireEvent.click(await screen.findByRole("button", { name: /Start/ }));
  await screen.findByRole("group", { name: /How did you give/ });
}

describe("Welcome styles (W55)", () => {
  it("builds a split welcome: the eyebrow, the quote on the picture, the facts with Anonymous", async () => {
    open({ ...look("hoffnung"), headerImage: { asset: "photo-1" } });

    expect(await screen.findByRole("heading", { level: 1, name: "How was your giving experience?" })).toBeTruthy();
    expect(document.querySelector(".run-welcome--split")).not.toBeNull();
    expect(screen.getByText("For our donors · 2026")).toBeTruthy();
    expect(screen.getByText("“Every gift helps.”")).toBeTruthy();
    expect(document.querySelector<HTMLImageElement>(".run-photo__image")?.src).toContain("/assets/photo-1");
    expect(screen.getByText("2 minutes")).toBeTruthy();
    expect(screen.getByText("6 questions")).toBeTruthy();
    expect(screen.getByText("Anonymous")).toBeTruthy();
    // The picture is the welcome's, so no band above every page.
    expect(document.querySelector(".run-hero")).toBeNull();
  });

  it("leaves Anonymous out on a personal link", async () => {
    open(look("hoffnung"), { personal: true });

    await screen.findByText("6 questions");
    expect(screen.queryByText("Anonymous")).toBeNull();
  });

  it("says Anonymous on a personal link when the survey is anonymous (W65, AWK-113)", async () => {
    const client = new FakeRunClient(fundraising, null, "open", look("hoffnung"));
    client.change({ anonymous: true });
    render(<Runner client={client} surveyId="s1" initialLocale="en" reducedMotion personal />);

    await screen.findByText("6 questions");
    expect(screen.getByText("Anonymous")).toBeTruthy();
  });

  it("builds a ticket: the eyebrow spread over the band, the figures with their final values", async () => {
    open(look("ziellinie"));

    expect(await screen.findByText("For our donors")).toBeTruthy();
    expect(screen.getByText("2026")).toBeTruthy();
    expect(screen.getAllByText("1,240").length).toBeGreaterThan(0);
    expect(screen.getAllByText("€48,300").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Start · 2 min" })).toBeTruthy();
  });

  it("builds a letter with the first figure as its stamp", async () => {
    open(look("spende"));

    await screen.findByRole("heading", { level: 1, name: "How was your giving experience?" });
    expect(document.querySelector(".run-stamp")?.textContent).toBe("1,240runners");
  });

  it("builds a cover with the goal as a meter of what has been raised", async () => {
    open(look("kerzenlicht"));

    const meter = await screen.findByRole("meter");
    expect(meter.getAttribute("aria-valuenow")).toBe("31200");
    expect(meter.getAttribute("aria-valuemax")).toBe("50000");
    expect(screen.getByText("Goal €50,000")).toBeTruthy();
  });

  it("writes figures and the goal in German in German (DE)", async () => {
    const client = new FakeRunClient(fundraising, null, "open", look("kerzenlicht"));
    render(<Runner client={client} surveyId="s1" initialLocale="de" reducedMotion />);

    expect(await screen.findByText("Ziel 50.000 €")).toBeTruthy();
    expect(screen.getByText("31.200 €")).toBeTruthy();
  });

  it("has no accessibility violations in any welcome style", async () => {
    for (const id of ["hoffnung", "ziellinie", "spende", "kerzenlicht"]) {
      const { container } = open(look(id));
      await screen.findByRole("heading", { level: 1 });

      await expectNoAxeViolations(container);
      cleanup();
    }
  });
});

describe("Question styling (W56)", () => {
  it("shows option icons, notes and keys, and the page's place in the header bar", async () => {
    open(look("hoffnung"));
    await start();

    const tile = screen.getByRole("radio", { name: "Online form On our website" }).closest("label")!;
    expect(tile.querySelector("svg.run-choice__icon")).not.toBeNull();
    expect(within(tile).getByText("1")).toBeTruthy();
    expect(document.querySelector(".run-head__progress")?.textContent).toBe("1 of 2");
    expect(screen.getByRole("heading", { level: 2, name: "Your gift" })).toBeTruthy();
  });

  it("marks an answered question done, slides the scale's marker and colours 0–10", async () => {
    open(look("hoffnung"));
    await start();

    fireEvent.click(within(screen.getByRole("group", { name: /How easy/ })).getByRole("radio", { name: "4" }));
    fireEvent.click(within(screen.getByRole("group", { name: /Recommend/ })).getByRole("radio", { name: "9" }));

    expect(screen.getByRole("group", { name: /How easy/ }).className).toContain("run-q--done");
    expect(document.querySelector<HTMLElement>(".run-scale--numbers")!.style.getPropertyValue("--v")).toBe("3");
    expect(document.querySelector<HTMLElement>(".run-scale--nps .run-scale__step--on")!.style.getPropertyValue("--n")).toBe("9");
  });

  it("brings the next question into focus after a single choice", async () => {
    open(look("hoffnung"));
    await start();

    fireEvent.click(screen.getByRole("radio", { name: "Bank transfer" }));

    await waitFor(() => expect(screen.getByRole("group", { name: /How easy/ }).className).toContain("run-q--focus"));
  });

  it("answers the question in focus with number keys when nothing has the focus, and goes on with Enter", async () => {
    const { client } = open(look("hoffnung"));
    await start();

    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "2", bubbles: true }));
    });
    expect((screen.getByRole("radio", { name: "Bank transfer" }) as HTMLInputElement).checked).toBe(true);
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });

    await waitFor(() => expect(client.calls).toContainEqual(["savePage", "s1", "p1", { channel: { option: "2" } }]));
  });

  it("says Saved in the header bar once a page is saved", async () => {
    open(look("hoffnung"));
    await start();

    fireEvent.click(screen.getByRole("radio", { name: "Online form On our website" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByText("Saved")).toBeTruthy();
  });

  it("draws plain multiple choices as chips, a one-option one as a switch, ranking with notes", async () => {
    open(look("hoffnung"));
    await start();
    fireEvent.click(screen.getByRole("radio", { name: "Online form On our website" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    const topics = await screen.findByRole("group", { name: /What about/ });
    expect(topics.querySelector(".run-choices--chips")).not.toBeNull();
    const consent = screen.getByRole("switch", { name: "Yes, please" });
    fireEvent.click(consent);
    expect((consent as HTMLInputElement).checked).toBe(true);
    expect(within(screen.getByRole("group", { name: /What matters/ })).getByText("· 2,300 last winter")).toBeTruthy();
  });

  it("switches chips with number keys", async () => {
    open(look("hoffnung"));
    await start();
    fireEvent.click(screen.getByRole("radio", { name: "Online form On our website" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    const topics = await screen.findByRole("group", { name: /What about/ });

    fireEvent.keyDown(within(topics).getByRole("checkbox", { name: "Money" }), { key: "2" });

    expect((within(topics).getByRole("checkbox", { name: "Families" }) as HTMLInputElement).checked).toBe(true);
  });

  it("splits the thank-you text into a title and the rest, under a check ring", async () => {
    open(look("hoffnung"));
    await start();
    fireEvent.click(screen.getByRole("radio", { name: "Online form On our website" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(await screen.findByRole("button", { name: "Send" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Thank you for giving!" })).toBeTruthy();
    expect(screen.getByText("Your answers are in.")).toBeTruthy();
    expect(document.querySelector(".run-ring")).not.toBeNull();
  });
});

describe("Motion (W56)", () => {
  const effectsOf = async () => {
    const run = (await screen.findByRole("heading", { level: 1 })).closest<HTMLElement>(".run")!;

    return Object.fromEntries([...run.attributes].filter((attribute) => attribute.name.startsWith("data-fx-")).map((attribute) => [attribute.name.slice(8), attribute.value]));
  };

  it("takes the look's preset effects, and none when the device asks for reduced motion", async () => {
    open({ ...look("hoffnung"), motion: "calm" }, { reducedMotion: false });
    expect(await effectsOf()).toEqual({ page: "fade", glow: "on" });
    cleanup();

    open({ ...look("hoffnung"), motion: "calm" }, { reducedMotion: true });
    expect(await effectsOf()).toEqual({ page: "off" });
  });

  it("takes single effects changed from the preset, and their speed (W58)", async () => {
    open({ ...look("hoffnung"), motion: "calm", motionEffects: { rise: true, glow: false, burst: true, speed: "brisk" } }, { reducedMotion: false });

    expect(await effectsOf()).toEqual({ page: "fade", rise: "on", burst: "on" });
    expect((await screen.findByRole("heading", { level: 1 })).closest<HTMLElement>(".run")!.style.getPropertyValue("--fx-speed")).toBe("0.7");
  });

  it("plays one effect even when the device asks for reduced motion, where it shows (W58 Play)", async () => {
    open({ ...look("hoffnung"), motion: "none" }, { reducedMotion: true, play: "burst" });
    expect(await effectsOf()).toEqual({ page: "off", burst: "on", play: "on" });
    expect(document.querySelector(".run-ring")).not.toBeNull();
    cleanup();

    open({ ...look("hoffnung"), motion: "none" }, { reducedMotion: true, play: "rise" });
    expect(await screen.findByRole("group", { name: /How did you give/ })).toBeTruthy();
    expect(await effectsOf()).toMatchObject({ rise: "on", play: "on" });
  });

  it("changes pages through the View Transitions API when the browser has it, back the other way", async () => {
    const transitions: string[] = [];
    const page = document as unknown as { startViewTransition?: (update: () => void) => void };
    page.startViewTransition = (update) => {
      transitions.push(document.documentElement.dataset.runTurn ?? "");
      update();
    };

    try {
      open(look("hoffnung"), { reducedMotion: false });
      await start();
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
      await screen.findByRole("heading", { level: 1, name: "How was your giving experience?" });

      expect(transitions).toEqual(["forward", "back"]);
    } finally {
      delete page.startViewTransition;
    }
  });

  it("shows the new page without an error when the browser skips the transition, e.g. as the viewport changes (AWK-100)", async () => {
    const page = document as unknown as { startViewTransition?: (update: () => void) => { ready: Promise<void>; finished: Promise<void> } };
    page.startViewTransition = (update) => {
      update();
      const aborted = () => Promise.reject(new DOMException("Transition was aborted because of invalid state. Viewport size changed.", "InvalidStateError"));

      return { ready: aborted(), finished: aborted() };
    };

    try {
      open(look("hoffnung"), { reducedMotion: false });
      await start();

      expect(await screen.findByRole("button", { name: "Back" })).toBeTruthy();
      await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
      delete page.startViewTransition;
    }
  });
});

// SPDX-License-Identifier: AGPL-3.0-only
// W55, W56 (AWK-87): the welcome page's extras and the options' icons and notes, behind "More", stupid simple.
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Designer } from "./Designer";
import { FakeDesignerApi, sequentialIds } from "./testing";

afterEach(cleanup);

async function loaded(api = new FakeDesignerApi()) {
  const view = render(<Designer api={api} surveyId="s1" initialLocale="en" newId={sequentialIds()} autosaveDelayMs={0} openWindow={() => undefined} />);
  await screen.findByRole("navigation", { name: "Outline" });
  await act(async () => {});

  return { api, ...view };
}

const outline = () => within(screen.getByRole("navigation", { name: "Outline" }));

async function welcomePanel() {
  fireEvent.click(outline().getByRole("button", { name: /^Welcome page/ }));

  return within(screen.getByRole("complementary", { name: "Welcome page" }));
}

describe("Welcome page extras (W55)", () => {
  it("keeps them behind More, folded by default", async () => {
    const { container } = await loaded();
    const panel = await welcomePanel();

    const more = panel.getByRole("button", { name: "More for the welcome page" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(panel.queryByRole("textbox", { name: "Line above the title" })).toBeNull();
    fireEvent.click(more);

    expect(panel.getByRole("textbox", { name: "Line above the title" })).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it("sets the line above the title, the quote and the signature in the editing language", async () => {
    const { api } = await loaded();
    const panel = await welcomePanel();
    fireEvent.click(panel.getByRole("button", { name: "More for the welcome page" }));

    fireEvent.change(panel.getByRole("textbox", { name: "Line above the title" }), { target: { value: "For our donors · 2026" } });
    fireEvent.change(panel.getByRole("textbox", { name: "Quote on the photo" }), { target: { value: "Every gift helps." } });
    fireEvent.change(panel.getByRole("textbox", { name: "Signed" }), { target: { value: "— The team" } });

    await waitFor(() => expect(api.saved.at(-1)?.welcome?.eyebrow).toEqual({ en: "For our donors · 2026" }));
    expect(api.saved.at(-1)?.welcome?.quote).toEqual({ en: "Every gift helps." });
    expect(api.saved.at(-1)?.welcome?.signature).toEqual({ en: "— The team" });
  });

  it("adds up to three key figures and removes one", async () => {
    const { api } = await loaded();
    const panel = await welcomePanel();
    fireEvent.click(panel.getByRole("button", { name: "More for the welcome page" }));

    fireEvent.click(panel.getByRole("button", { name: "Add a figure" }));
    fireEvent.change(panel.getByRole("spinbutton", { name: "Figure 1: number" }), { target: { value: "1240" } });
    fireEvent.change(panel.getByRole("textbox", { name: "Figure 1: label" }), { target: { value: "runners" } });
    fireEvent.click(panel.getByRole("button", { name: "Add a figure" }));
    fireEvent.change(panel.getByRole("textbox", { name: "Figure 2: unit" }), { target: { value: "km" } });
    fireEvent.click(panel.getByRole("button", { name: "Add a figure" }));

    expect(panel.queryByRole("button", { name: "Add a figure" })).toBeNull();
    fireEvent.click(panel.getByRole("button", { name: "Remove figure 3" }));
    await waitFor(() => expect(api.saved.at(-1)?.welcome?.figures).toEqual([{ value: 1240, label: { en: "runners" } }, { value: 0, unit: "km", label: {} }]));
  });

  it("sets a goal with what has been raised and switches the facts row off", async () => {
    const { api } = await loaded();
    const panel = await welcomePanel();
    fireEvent.click(panel.getByRole("button", { name: "More for the welcome page" }));

    fireEvent.click(panel.getByRole("switch", { name: "Show a fundraising goal" }));
    fireEvent.change(panel.getByRole("spinbutton", { name: "Raised so far" }), { target: { value: "31200" } });
    fireEvent.change(panel.getByRole("spinbutton", { name: "Goal" }), { target: { value: "50000" } });
    fireEvent.click(panel.getByRole("switch", { name: "Show time, questions and anonymity" }));

    await waitFor(() => expect(api.saved.at(-1)?.welcome?.goal).toEqual({ raised: 31200, target: 50000, currency: "EUR" }));
    expect(api.saved.at(-1)?.welcome?.facts).toBe(false);
  });
});

describe("Option icons and notes (W56)", () => {
  it("picks an icon and writes a note per option under More settings", async () => {
    const { api } = await loaded();
    fireEvent.click(outline().getAllByRole("button", { name: /Which branch/ })[0]!);
    const inspector = within(screen.getByRole("complementary", { name: "Question settings" }));
    const more = inspector.getByRole("button", { name: "More settings" });
    more.getAttribute("aria-expanded") === "false" && fireEvent.click(more);

    fireEvent.click(inspector.getByRole("button", { name: "Icon for option 1" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Heart" }));
    fireEvent.change(inspector.getByRole("textbox", { name: /^Note for option 1: / }), { target: { value: "Most of you" } });

    await waitFor(() => expect(api.saved.at(-1)?.pages.flatMap((page) => page.questions).find((question) => question.variable === "BRANCH")?.options?.[0]).toMatchObject({ icon: "heart", note: { en: "Most of you" } }));
  });
});

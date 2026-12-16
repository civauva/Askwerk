// SPDX-License-Identifier: AGPL-3.0-only
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { anna, FakeAuthClient } from "../account/testing";
import { AppShell } from "../shell/AppShell";
import { PageBar } from "../shell/PageBar";
import { parseGuide } from "./content";
import { useHelpFacts } from "./HelpContext";
import { HelpPanel, stepsOf } from "./HelpPanel";

afterEach(cleanup);

class MemoryStorage {
  readonly values = new Map<string, string>();
  get = (key: string) => this.values.get(key) ?? null;
  set = (key: string, value: string) => void this.values.set(key, value);
}

function SurveysPage() {
  useHelpFacts("page", { state: ["12 surveys"] });

  return (
    <main>
      <PageBar title="Surveys" actions={<button type="button" data-help="new-survey">New survey</button>} />
      <section data-help="survey-list">The list</section>
    </main>
  );
}

function shell(storage = new MemoryStorage()) {
  const onNavigate = vi.fn();
  const view = render(
    <AppShell client={new FakeAuthClient()} locale="en" me={anna} active="surveys" storage={storage} onNavigate={onNavigate} onSignedOut={vi.fn()} onSwitched={vi.fn()} onOpenAccount={vi.fn()} help={{ page: "surveys", surveyId: null }}>
      <SurveysPage />
    </AppShell>,
  );

  return { ...view, onNavigate, storage, toggle: () => screen.getByRole("button", { name: "Help" }) };
}

describe("Help (AWK-128, W72)", () => {
  it("opens only on a click, says where you are, and is remembered", async () => {
    const { toggle, storage, container } = shell();

    expect(screen.queryByRole("complementary", { name: "Help" })).toBeNull();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(toggle());

    const panel = within(screen.getByRole("complementary", { name: "Help" }));
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(panel.getByRole("heading", { name: "You are here" })).toBeTruthy();
    expect(panel.getByText(/Every survey of your organisation/)).toBeTruthy();
    expect(panel.getByText("12 surveys")).toBeTruthy();
    expect([...storage.values.values()]).toContain("open");
    await expectNoAxeViolations(container);
  });

  it("opens and closes with F1; Esc closes it and goes back to the button", () => {
    const { toggle } = shell();

    fireEvent.keyDown(document, { key: "F1" });
    const panel = screen.getByRole("complementary", { name: "Help" });

    fireEvent.keyDown(document, { key: "F1" });
    expect(screen.queryByRole("complementary", { name: "Help" })).toBeNull();

    fireEvent.click(toggle());
    fireEvent.keyDown(screen.getByRole("complementary", { name: "Help" }), { key: "Escape" });
    expect(screen.queryByRole("complementary", { name: "Help" })).toBeNull();
    expect(document.activeElement).toBe(toggle());
    expect(panel.isConnected).toBe(false);
  });

  it("shows a control with Show me, and says so when it is not on the page", () => {
    const { toggle } = shell();
    fireEvent.click(toggle());

    fireEvent.click(screen.getByRole("button", { name: "Show me: Create a survey" }));
    const tip = screen.getByRole("dialog", { name: "Create a survey" });
    expect(document.querySelector(".help-ring")).not.toBeNull();

    fireEvent.click(within(tip).getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("dialog", { name: "Create a survey" })).toBeNull();

    // The search is not on this test page: the task says what brings it, and Show me opens the steps (W74).
    expect(screen.getAllByText("Create a survey first").length).toBeGreaterThan(0);
    const find = screen.getByRole("button", { name: "Show me: Find a survey" });
    expect(find.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(find);
    expect(screen.queryByRole("dialog", { name: "Find a survey" })).toBeNull();
    expect(screen.getByText("There is no survey yet.")).toBeTruthy();
    const steps = screen.getByRole("list", { name: "Steps for Find a survey" });
    expect(within(steps).getByText(/Create the first survey/)).toBeTruthy();
    expect(screen.queryByText("Not on the page right now.")).toBeNull();

    // The flag folds it again.
    fireEvent.click(screen.getByRole("button", { name: "Create a survey first" }));
    expect(screen.queryByRole("list", { name: "Steps for Find a survey" })).toBeNull();
  });

  it("shows a missing control's steps with Show me and Go there (AWK-131, W74)", async () => {
    const onNavigate = vi.fn();
    render(
      <>
        <section data-help="canvas">The survey</section>
        <HelpPanel id="help" locale="en" page="survey.share" facts={{ where: [], state: [], next: null, track: { step: 0, version: null } }} organisation="Acme" surveyId="s1" onNavigate={onNavigate} onClose={vi.fn()} sections={[]} />
      </>,
    );

    // On a draft nothing of Share is on the page.
    fireEvent.click(screen.getByRole("button", { name: "Show me: Copy the link" }));
    const steps = screen.getByRole("list", { name: "Steps for Copy the link" });
    expect(screen.getByText("The survey is still a draft, so it has no link yet.")).toBeTruthy();
    fireEvent.click(within(steps).getByRole("button", { name: /Go there/ }));
    expect(onNavigate).toHaveBeenCalledWith("/surveys/s1");

    // When the control comes, the task is an ordinary one again.
    const link = document.createElement("button");
    link.dataset.help = "share-copy";
    document.body.append(link);
    await waitFor(() => expect(screen.queryByRole("list", { name: "Steps for Copy the link" })).toBeNull());
    link.remove();
  });

  it("says when a task takes another role, and whom to ask (AWK-131, W74)", () => {
    render(<HelpPanel id="help" locale="en" page="organisation" role="admin" facts={{ where: [], state: [], next: null, track: { step: 0, version: null } }} organisation="Acme GmbH" surveyId={null} onNavigate={vi.fn()} onClose={vi.fn()} sections={[]} />);

    expect(screen.getAllByText("Owners only").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Show me: Transfer ownership" }));
    expect(screen.getByText("Only an owner can do this. Your role in Acme GmbH: Admin.")).toBeTruthy();
    expect(screen.getByText("Ask an owner of Acme GmbH.")).toBeTruthy();
    // An admin sees the members, owners among them.
    expect(within(screen.getByRole("list", { name: "Steps for Transfer ownership" })).getByRole("button", { name: /Go there/ })).toBeTruthy();
  });

  it("does not stop an owner where the role is enough (AWK-131)", () => {
    render(
      <>
        <button type="button" data-help="organisation-transfer">Transfer</button>
        <HelpPanel id="help" locale="de" page="organisation" role="owner" facts={{ where: [], state: [], next: null, track: { step: 0, version: null } }} organisation="Acme GmbH" surveyId={null} onNavigate={vi.fn()} onClose={vi.fn()} sections={[]} />
      </>,
    );

    expect(screen.queryByText("Nur Eigentümer:innen")).toBeNull();
  });

  it("marks the parts of the page and ends with Esc", () => {
    const { toggle } = shell();
    fireEvent.click(toggle());

    fireEvent.click(screen.getByRole("button", { name: "Parts of this page" }));
    expect(screen.getByRole("heading", { name: "Parts of this page" })).toBeTruthy();
    expect(document.querySelectorAll(".help-mark").length).toBeGreaterThan(0);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("heading", { name: "Parts of this page" })).toBeNull();
    expect(document.querySelector(".help-mark")).toBeNull();
    expect(screen.getByRole("complementary", { name: "Help" })).toBeTruthy();
  });
});

const guide = [
  ...parseGuide(
    "participants.md",
    "# Participants\n\n## Send reminders\n<!-- go: survey.participants -->\n\n1. Open **Participants**.\n2. Choose **Remind**.\n\nSee also [inviting](#invite-people).\n\n## Invite people\n<!-- go: survey.participants -->\n\nChoose **Invite people…** and paste addresses.\n",
  ),
  ...parseGuide("participants.de.md", "# Teilnehmende\n\n## Erinnerungen schicken\n\nWählen Sie **Erinnern**.\n"),
];

function panel(locale: "en" | "de" = "en") {
  const onNavigate = vi.fn();
  const onClose = vi.fn();
  render(<HelpPanel id="help" locale={locale} page="survey.questions" facts={{ where: ["Surveys", "Staff survey", "Questions"], state: ["Draft"], next: { text: "Publish it.", target: "publish" }, track: { step: 0, version: null } }} organisation="Acme" surveyId="s1" onNavigate={onNavigate} onClose={onClose} sections={guide} />);

  return { onNavigate, onClose };
}

describe("Help: Ask the guide (W72 D)", () => {
  it("answers from the guide, with Go there and the other sections that fit", async () => {
    const { onNavigate } = panel();

    fireEvent.change(screen.getByRole("searchbox", { name: "Ask a question about Askwerk" }), { target: { value: "how do I send reminders to people" } });
    fireEvent.submit(screen.getByRole("search"));

    const title = screen.getByRole("heading", { name: "Send reminders" });
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(screen.getByText("From the guide · Participants")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Open in the guide/ }).getAttribute("href")).toBe("https://github.com/civauva/Askwerk/blob/main/docs/user/participants.md#send-reminders");
    expect(screen.getByRole("button", { name: /Invite people/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Go there" }));
    expect(onNavigate).toHaveBeenCalledWith("/surveys/s1/participants");
  });

  it("opens a link to another section in the panel", () => {
    panel();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "reminders" } });
    fireEvent.submit(screen.getByRole("search"));
    // The closing line after the steps is drawn as what is good to know (W72g B).
    expect(screen.getByRole("complementary", { name: "Good to know" }).textContent).toContain("See also");
    fireEvent.click(screen.getByRole("link", { name: "inviting" }));

    expect(screen.getByRole("heading", { name: "Invite people" })).toBeTruthy();
  });

  it("says when nothing fits, and who to ask", () => {
    panel();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "banana" } });
    fireEvent.submit(screen.getByRole("search"));

    expect(screen.getByRole("status").textContent).toContain("Nothing in the guide fits “banana”. Try other words, or ask an owner of Acme.");
  });

  it("answers in the person's language only, and goes back to the page", () => {
    panel("de");

    expect(screen.getByRole("heading", { name: "Sie sind hier" })).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Erinnerung" } });
    fireEvent.submit(screen.getByRole("search"));

    expect(screen.getByRole("heading", { name: "Erinnerungen schicken" })).toBeTruthy();
    expect(screen.queryByText("Send reminders")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "← Diese Seite" }));
    expect(screen.getByRole("heading", { name: "Sie sind hier" })).toBeTruthy();
  });

  it("shows where you are, the survey's way, the next step, the shortcuts as keycaps, and closes with × (W72g)", () => {
    const { onClose } = panel();

    expect(screen.getByText("Surveys › Staff survey")).toBeTruthy();
    expect(screen.getByText("Questions")).toBeTruthy();
    expect(screen.getByText("Publish it.")).toBeTruthy();
    expect(screen.getByText("Draft", { selector: "small" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Where the survey is" }).querySelector("[aria-current=step]")?.textContent).toBe("Draft");

    fireEvent.click(screen.getByRole("button", { name: "Shortcuts" }));
    expect(screen.getAllByText("F1")).toHaveLength(2);
    expect(screen.getByText("Open or close Help")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Close Help" }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe("Steps whose own control is missing (AWK-131)", () => {
  const needs = (steps: { text: string; target?: string }[]) => ({ flag: "x", why: "", steps });

  it("come after the steps that bring it", () => {
    const missing = (target: string) => (target === "list" ? needs([{ text: "Click a preset", target: "presets" }]) : null);

    expect(stepsOf([{ text: "Click a theme", target: "list" }, { text: "Choose Delete" }], missing, new Set(["delete"])).map((step) => step.text)).toEqual(["Click a preset", "Click a theme", "Choose Delete"]);
  });

  it("stop when two controls wait for each other", () => {
    const missing = (target: string) => (target === "a" ? needs([{ text: "Do b", target: "b" }]) : target === "b" ? needs([{ text: "Do a", target: "a" }]) : null);

    expect(stepsOf([{ text: "Do a", target: "a" }], missing, new Set()).map((step) => step.text)).toEqual(["Do a", "Do b", "Do a"]);
  });
});

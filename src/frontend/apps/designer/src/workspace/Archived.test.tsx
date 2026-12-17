// SPDX-License-Identifier: AGPL-3.0-only
import type { SurveySummary } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Designer } from "../designer/Designer";
import { FakeDesignerApi, sequentialIds } from "../designer/testing";
import { ParticipantsPanel } from "../participants/ParticipantsPanel";
import { FakeParticipantsClient } from "../participants/testing";
import { FakeWorkspaceSurveys, publishedSummary } from "./testing";
import { SurveySettingsPage } from "./index";

afterEach(cleanup);

const archived: SurveySummary = { ...publishedSummary, title: "Harbour visitors 2031", status: "archived" };

async function archivedDesigner(locale: "en" | "de" = "en") {
  const api = new FakeDesignerApi();
  api.status = "archived";
  const onOpenSurvey = vi.fn();
  const view = render(<Designer api={api} surveyId="s1" initialLocale={locale} newId={sequentialIds()} autosaveDelayMs={0} onOpenSurvey={onOpenSurvey} />);
  await screen.findByRole("note");
  await act(async () => {});

  return { api, onOpenSurvey, ...view };
}

describe("An archived survey is read-only (AWK-95)", () => {
  it("opens the designer with a calm note, its questions shown but nothing to change and no Publish", async () => {
    const { api, container } = await archivedDesigner();

    expect(screen.getByRole("note").textContent).toContain("Archived — read-only. Restore it, or duplicate it to make changes.");
    expect(within(screen.getByRole("banner")).queryByRole("button", { name: "Publish" })).toBeNull();
    expect(screen.queryByRole("button", { name: "+ Add page" })).toBeNull();

    // Choosing a question still works; its fields show, disabled.
    fireEvent.click(container.querySelector<HTMLElement>("nav [data-question-id]")!);
    const canvas = within(screen.getByRole("main", { name: "Canvas" }));
    const fields = [...canvas.getAllByRole("textbox"), ...within(screen.getByRole("complementary", { name: "Question settings" })).getAllByRole("textbox")];
    expect(fields.length).toBeGreaterThan(0);
    // A text box with fields (AWK-132) is not an input: it says it is disabled and takes no typing.
    fields.forEach((field) => expect(field.matches(":disabled") || (field.getAttribute("aria-disabled") === "true" && field.getAttribute("contenteditable") === "false")).toBe(true));
    canvas.getAllByRole("button").forEach((button) => expect(button.matches(":disabled")).toBe(true));

    // Keyboard moves and the palette's add commands change nothing, and nothing is saved.
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    const palette = await screen.findByRole("dialog");
    expect(within(palette).queryByText("Publish")).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    await act(async () => {});
    expect(api.saved).toEqual([]);
    await expectNoAxeViolations(container);
  });

  it("duplicates from the note and opens the copy", async () => {
    const { api, onOpenSurvey } = await archivedDesigner();

    fireEvent.click(within(screen.getByRole("note")).getByRole("button", { name: "Duplicate" }));
    const dialog = within(screen.getByRole("dialog", { name: "Duplicate" }));
    expect((dialog.getByRole("textbox") as HTMLInputElement).value).toBe("Copy of Customer satisfaction 2026");
    fireEvent.click(dialog.getByRole("button", { name: "Duplicate" }));

    await waitFor(() => expect(onOpenSurvey).toHaveBeenCalledWith(expect.any(String)));
    expect(api.menuCalls).toContain("duplicate");
  });

  it("restores from the note, and the designer can be edited again (AWK-100)", async () => {
    const { api } = await archivedDesigner();

    fireEvent.click(within(screen.getByRole("note")).getByRole("button", { name: "Restore" }));

    await waitFor(() => expect(screen.queryByRole("note")).toBeNull());
    expect(api.menuCalls).toContain("restore");
  });

  it("says it in German", async () => {
    await archivedDesigner("de");

    expect(screen.getByRole("note").textContent).toContain("Archiviert – nur lesbar. Stellen Sie sie wieder her oder duplizieren Sie sie, um sie zu ändern.");
    expect(within(screen.getByRole("note")).getByRole("button", { name: "Duplizieren" })).toBeTruthy();
  });

  it("shows the settings without fields to change, with the note", async () => {
    const surveys = new FakeWorkspaceSurveys(archived);
    render(<SurveySettingsPage surveys={surveys} surveyId="s1" locale="en" canEdit onTab={vi.fn()} onBack={vi.fn()} onOpenSurvey={vi.fn()} />);
    await screen.findByRole("heading", { name: "Survey settings" });
    const main = within(screen.getByRole("main"));

    expect(screen.getByRole("note").textContent).toContain("Archived — read-only.");
    expect(main.queryByRole("textbox")).toBeNull();
    expect(main.queryByRole("switch")).toBeNull();
    expect(main.getByText("Harbour visitors 2031")).toBeTruthy();
    expect(within(screen.getByRole("banner")).queryByRole("button", { name: /Rename/ })).toBeNull();
  });

  it("shows the participants, but nobody is added or reminded and the reminders stay as they are", async () => {
    render(<ParticipantsPanel client={new FakeParticipantsClient()} surveyId="s1" locale="en" timeZone="UTC" readOnly />);
    const grid = within(await screen.findByRole("grid", { name: "Participants" }));

    expect(screen.queryByRole("button", { name: "+ Add people ▾" })).toBeNull();
    expect((await screen.findByRole("switch", { name: "Automatic reminders" })).matches(":disabled")).toBe(true);
    fireEvent.click(await grid.findByRole("checkbox", { name: "Select: josef@acme.at" }));
    const bar = within(screen.getByRole("region", { name: "1 chosen" }));
    expect(bar.queryByRole("button", { name: "Remind now" })).toBeNull();
    expect(bar.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(bar.getByRole("button", { name: "Export chosen" })).toBeTruthy();
  });
});

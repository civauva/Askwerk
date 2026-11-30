// SPDX-License-Identifier: AGPL-3.0-only
import type { SurveySummary } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SurveySettingsPage } from "./index";
import { FakeWorkspaceSurveys } from "./testing";

afterEach(cleanup);

const open: SurveySummary = {
  id: "s1",
  title: "Customer satisfaction 2026",
  status: "published",
  publishedVersion: 3,
  hasChanges: false,
  languages: ["de", "en"],
  responses: 248,
  participants: 640,
  closesAt: null,
  timeZone: "Europe/Vienna",
  publishedAt: "2026-11-12T10:00:00Z",
};

async function shown(summary: SurveySummary, { canEdit = true, locale = "en" as "en" | "de" } = {}) {
  const surveys = new FakeWorkspaceSurveys(summary);
  const handlers = { onTab: vi.fn(), onBack: vi.fn(), onOpenSurvey: vi.fn(), onPublish: vi.fn() };
  const view = render(<SurveySettingsPage surveys={surveys} surveyId="s1" locale={locale} canEdit={canEdit} {...handlers} />);
  const section = await screen.findByRole("region", { name: "Status" });

  return { surveys, section: within(section), element: section, ...handlers, ...view };
}

const buttons = (section: ReturnType<typeof within>) => section.queryAllByRole("button").map((button: HTMLElement) => button.textContent);
const step = (section: ReturnType<typeof within>) => section.getByRole("list", { name: "Where the survey is" }).querySelector("[aria-current='step']")?.textContent;

describe("Status at the top of Settings (W57)", () => {
  it("comes first, above General, as the place the bar's chip leads to", async () => {
    const { element } = await shown(open);
    const sections = screen.getAllByRole("region").map((region) => region.getAttribute("aria-labelledby"));

    expect(element.id).toBe("status");
    expect(sections[0]).toBe("survey-settings-status");
    expect(sections[1]).toBe("survey-settings-general");
  });

  it("says a draft is not published yet and offers only Publish…, which opens the publish checks", async () => {
    const { section, onPublish, container } = await shown({ ...open, status: "draft", publishedVersion: null, publishedAt: null, responses: 0 });

    expect(section.getByText("Draft", { selector: ".survey-status__badge" }).className).toContain("survey-status__badge--draft");
    expect(section.getByText("Not published yet. The link does not take responses.")).toBeTruthy();
    expect(section.getByText("Saved by itself")).toBeTruthy();
    expect(step(section)).toBe("Draft");
    expect(buttons(section)).toEqual(["Publish…"]);
    expect(section.getByText("Checks run first.")).toBeTruthy();
    fireEvent.click(section.getByRole("button", { name: "Publish…" }));
    expect(onPublish).toHaveBeenCalled();
    await expectNoAxeViolations(container);
  });

  it("says changes are waiting and offers Publish changes… and Close for responses…", async () => {
    const { section, onPublish } = await shown({ ...open, hasChanges: true });

    expect(section.getByText("Published · changes waiting").className).toContain("survey-status__badge--changes");
    expect(section.getByText("Version 3 is live. Your changes since then are not.")).toBeTruthy();
    expect(section.getByText("Published 12 Nov 2026 · respondents still see version 3")).toBeTruthy();
    expect(step(section)).toBe("Published");
    expect(buttons(section)).toEqual(["Publish changes…", "Close for responses…"]);
    fireEvent.click(section.getByRole("button", { name: "Publish changes…" }));
    expect(onPublish).toHaveBeenCalled();
  });

  it("says an open survey is live until its closing date and offers Close for responses… and Archive…", async () => {
    const { section } = await shown({ ...open, closesAt: "2099-07-01T16:00:00Z" });

    expect(section.getByText("Published · open").className).toContain("survey-status__badge--open");
    expect(section.getByText("Version 3 is live and takes responses until 1 Jul 2099, 18:00.")).toBeTruthy();
    expect(section.getByText("Published 12 Nov 2026 · 248 responses · no changes since")).toBeTruthy();
    expect(buttons(section)).toEqual(["Close for responses…", "Archive…"]);
  });

  it("says an open survey without a closing date takes responses, and counts one response in the singular", async () => {
    const { section } = await shown({ ...open, responses: 1, publishedAt: null });

    expect(section.getByText("Version 3 is live and takes responses.")).toBeTruthy();
    expect(section.getByText("1 response · no changes since")).toBeTruthy();
  });

  it("closes an open survey after asking", async () => {
    const { section, surveys } = await shown(open);

    fireEvent.click(section.getByRole("button", { name: "Close for responses…" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Close for responses" })).getByRole("button", { name: "Close for responses" }));

    await waitFor(() => expect(surveys.calls).toContain("close"));
  });

  it("archives after asking and goes back to the surveys", async () => {
    const { section, surveys, onBack } = await shown(open);

    fireEvent.click(section.getByRole("button", { name: "Archive…" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Archive" })).getByRole("button", { name: "Archive" }));

    await waitFor(() => expect(onBack).toHaveBeenCalled());
    expect(surveys.calls).toContain("archive");
  });

  it("says the closing date closed it, offers Reopen for responses and Archive…, and that reopening removes the date", async () => {
    const { section, surveys } = await shown({ ...open, status: "closed", closesAt: "2020-07-01T16:00:00Z" });

    expect(section.getByText("Closed", { selector: ".survey-status__badge" }).className).toContain("survey-status__badge--closed");
    expect(section.getByText("Closed on 1 Jul 2020 by its closing date.")).toBeTruthy();
    expect(section.getByText("The link says the survey is closed · 248 responses kept")).toBeTruthy();
    expect(step(section)).toBe("Closed");
    expect(buttons(section)).toEqual(["Reopen for responses", "Archive…"]);
    expect(section.getByText("Reopening removes the passed closing date; set a new one if needed.")).toBeTruthy();
    fireEvent.click(section.getByRole("button", { name: "Reopen for responses" }));

    await waitFor(() => expect(surveys.calls).toContain("reopen"));
  });

  it("says a survey closed by hand is closed for responses", async () => {
    const { section } = await shown({ ...open, status: "closed" });

    expect(section.getByText("Closed for responses.")).toBeTruthy();
    expect(section.queryByText(/removes the passed closing date/)).toBeNull();
  });

  it("says who published, closed and archived it, and when (AWK-93)", async () => {
    const published = await shown({ ...open, publishedBy: "Mara Linde" });
    expect(published.section.getByText(/Published 12 Nov 2026 by Mara Linde/)).toBeTruthy();
    cleanup();

    const closed = await shown({ ...open, status: "closed", closed: { at: "2026-11-14T09:00:00Z", by: "Jonas Reiter" } });
    expect(closed.section.getByText(/Closed 14 Nov 2026 by Jonas Reiter · The link says the survey is closed/)).toBeTruthy();
    cleanup();

    const archived = await shown({ ...open, status: "archived", archived: { at: "2026-11-15T09:00:00Z", by: null } }, { locale: "de" });
    expect(archived.section.getByText(/Archiviert am 15\. Nov\. 2026 · Der Link nimmt keine Antworten an/)).toBeTruthy();
  });

  it("says where an archived survey is found again and offers Restore and Duplicate", async () => {
    const { section, onOpenSurvey, surveys } = await shown({ ...open, status: "archived" });

    expect(section.getByText("Archived", { selector: ".survey-status__badge" }).className).toContain("survey-status__badge--archived");
    expect(section.getByText("Archived. Find it under Archived in the survey list.")).toBeTruthy();
    expect(section.getByText("The link takes no responses · results and exports stay")).toBeTruthy();
    expect(step(section)).toBe("Archived");
    expect(buttons(section)).toEqual(["Restore", "Duplicate"]);
    expect(section.getByText("Back to the list, closed for responses.")).toBeTruthy();
    fireEvent.click(section.getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(surveys.calls).toContain("restore"));
    fireEvent.click(section.getByRole("button", { name: "Duplicate" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Duplicate" })).getByRole("button", { name: "Duplicate" }));

    await waitFor(() => expect(onOpenSurvey).toHaveBeenCalledWith("s2"));
  });

  it("shows readers the status without buttons", async () => {
    const { section } = await shown(open, { canEdit: false });

    expect(section.getByText("Version 3 is live and takes responses.")).toBeTruthy();
    expect(buttons(section)).toEqual([]);
  });

  it("no longer has Close in Collecting responses nor Archive in More", async () => {
    await shown(open);

    expect(within(screen.getByRole("region", { name: "Collecting responses" })).queryByRole("button", { name: /Close for responses/ })).toBeNull();
    expect(within(screen.getByRole("region", { name: "More" })).queryByRole("button", { name: /Archive/ })).toBeNull();
    expect(within(screen.getByRole("region", { name: "More" })).getByRole("button", { name: "Duplicate" })).toBeTruthy();
  });

  it("says it in German", async () => {
    const { section } = await shown({ ...open, closesAt: "2099-07-01T16:00:00Z" }, { locale: "de" });

    expect(section.getByText("Veröffentlicht · offen")).toBeTruthy();
    expect(section.getByText("Version 3 ist live und nimmt bis 1. Juli 2099, 18:00 Antworten an.")).toBeTruthy();
    expect(section.getByText("Veröffentlicht am 12. Nov. 2026 · 248 Antworten · seither keine Änderungen")).toBeTruthy();
    expect(buttons(section)).toEqual(["Für Antworten schließen…", "Archivieren…"]);
  });
});

describe("A kit being edited (W32)", () => {
  it("has no Status; Archive stays in More", async () => {
    const surveys = new FakeWorkspaceSurveys({ ...open, status: "draft", publishedVersion: null, templateId: "7f1c" });
    render(<SurveySettingsPage surveys={surveys} surveyId="s1" locale="en" canEdit onTab={vi.fn()} onBack={vi.fn()} />);
    const more = within(await screen.findByRole("region", { name: "More" }));

    expect(screen.queryByRole("region", { name: "Status" })).toBeNull();
    expect(more.getByRole("button", { name: "Archive…" })).toBeTruthy();
  });
});

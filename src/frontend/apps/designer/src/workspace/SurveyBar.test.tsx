// SPDX-License-Identifier: AGPL-3.0-only
import type { SurveysClient, SurveySummary } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlayOpens } from "../designer/Preview";
import { primaryAction, statusText, SurveyBar, SurveyTabs, workspaceText } from "./index";

afterEach(cleanup);

const published: SurveySummary = { id: "s1", title: "Customer satisfaction 2026", status: "published", publishedVersion: 3, hasChanges: false, languages: ["de", "en"], responses: 248, participants: 640 };

function fakeSurveys() {
  const calls: unknown[][] = [];
  const surveys = {
    rename: (id: string, title: string) => (calls.push(["rename", id, title]), Promise.resolve()),
    duplicate: (id: string, title: string) => (calls.push(["duplicate", id, title]), Promise.resolve("s2")),
    close: (id: string) => (calls.push(["close", id]), Promise.resolve()),
    reopen: (id: string) => (calls.push(["reopen", id]), Promise.resolve()),
    archive: (id: string) => (calls.push(["archive", id]), Promise.resolve()),
  } as unknown as SurveysClient;

  return { calls, surveys };
}

function renderBar({ summary = published, canEdit = true, locale = "en" as "en" | "de" } = {}) {
  const { calls, surveys } = fakeSurveys();
  const handlers = { onBack: vi.fn(), onChanged: vi.fn(), onSearch: vi.fn(), onPreview: vi.fn(), onPrimary: vi.fn() };
  const view = render(
    <SurveyBar
      t={workspaceText(locale)}
      surveys={surveys}
      surveyId="s1"
      summary={summary}
      canEdit={canEdit}
      languages={["de", "en"]}
      language="en"
      onLanguage={() => undefined}
      onSearch={handlers.onSearch}
      onPreview={handlers.onPreview}
      onPrimary={handlers.onPrimary}
      onBack={handlers.onBack}
      onChanged={handlers.onChanged}
      profile={<button type="button">AB</button>}
    />,
  );

  return { calls, ...handlers, ...view };
}

describe("Breadcrumb in the sidebar layout (W31)", () => {
  it("names the survey, which opens its Questions, then the place as the page's heading", async () => {
    const { surveys } = fakeSurveys();
    const onHome = vi.fn();
    const { container } = render(
      <SurveyBar t={workspaceText("en")} surveys={surveys} surveyId="s1" summary={published} canEdit onPreview={vi.fn()} onPrimary={vi.fn()} onBack={vi.fn()} onChanged={vi.fn()} place="Share" onHome={onHome} />,
    );
    const crumbs = within(screen.getByRole("navigation", { name: "You are here" }));

    expect(crumbs.getByRole("heading", { level: 1, name: "Share" }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(crumbs.getByRole("link", { name: published.title }));
    expect(onHome).toHaveBeenCalled();
    await expectNoAxeViolations(container);
  });
});

describe("Play opens where the person chose", () => {
  it("opens a new tab by default, and the side panel when the person chose it", () => {
    const tab = renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(tab.onPreview).toHaveBeenCalledWith("tab");
    cleanup();

    const onPreview = vi.fn();
    render(
      <PlayOpens.Provider value="panel">
        <SurveyBar t={workspaceText("en")} surveys={fakeSurveys().surveys} surveyId="s1" summary={published} canEdit onPreview={onPreview} onPrimary={vi.fn()} onBack={vi.fn()} onChanged={vi.fn()} />
      </PlayOpens.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(onPreview).toHaveBeenCalledWith("panel");
  });
});

describe("primaryAction (W17)", () => {
  it("publishes a draft, publishes changes, and shares a published or closed survey; readers get none", () => {
    expect(primaryAction({ ...published, status: "draft", publishedVersion: null }, true)).toBe("publish");
    expect(primaryAction({ ...published, hasChanges: true }, true)).toBe("publishChanges");
    expect(primaryAction(published, true)).toBe("share");
    expect(primaryAction({ ...published, status: "closed" }, true)).toBe("share");
    expect(primaryAction(published, false)).toBeNull();
  });
});

describe("SurveyTabs (W17, W23, W25)", () => {
  it("shows the places in three named groups with counts, Settings at the end, and marks the current one", async () => {
    const onSelect = vi.fn();
    const { container } = render(<SurveyTabs t={workspaceText("en")} active="results" canEdit summary={published} onSelect={onSelect} />);

    const tabs = within(screen.getByRole("navigation", { name: "Survey" }));
    expect(tabs.getAllByRole("group").map((group) => within(group).getAllByRole("link").map((tab) => tab.textContent))).toEqual([["Questions", "Theme"], ["Share", "Participants640"], ["Results248"]]);
    expect(tabs.getByRole("group", { name: "Create" })).toBeTruthy();
    expect(tabs.getByRole("group", { name: "Collect" })).toBeTruthy();
    expect(tabs.getByRole("group", { name: "Analyse" })).toBeTruthy();
    expect(tabs.getByRole("link", { name: "Results 248" }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(tabs.getByRole("link", { name: "Theme" }));
    fireEvent.click(tabs.getByRole("link", { name: "Survey settings" }));
    expect(onSelect).toHaveBeenCalledWith("settings");
    expect(onSelect).toHaveBeenCalledWith("survey-settings");
    await expectNoAxeViolations(container);
  });

  it("shows readers only Collect and Analyse", () => {
    render(<SurveyTabs t={workspaceText("de")} active="results" canEdit={false} summary={published} onSelect={() => undefined} />);

    const tabs = within(screen.getByRole("navigation", { name: "Umfrage" }));
    expect(tabs.queryByRole("group", { name: "Erstellen" })).toBeNull();
    expect(tabs.getAllByRole("link").map((tab) => tab.textContent)).toEqual(["Teilnehmende640", "Ergebnisse248", "Einstellungen"]);
  });
});

describe("SurveyBar (W17, W23)", () => {
  it("shows the way back, the name, the status, search, language, Preview, the primary action and the profile", async () => {
    const { onBack, onPrimary, container } = renderBar();
    const bar = within(screen.getByRole("banner"));

    expect(bar.getByRole("button", { name: "Customer satisfaction 2026, click to rename" })).toBeTruthy();
    expect(bar.getByText("Published · v3")).toBeTruthy();
    expect(bar.getByRole("button", { name: "Search" }).getAttribute("aria-keyshortcuts")).toBe("Control+K");
    expect(bar.getByRole("button", { name: /: English$/ })).toBeTruthy();
    expect(bar.getByRole("button", { name: /^Play/ })).toBeTruthy();
    expect(bar.getByRole("button", { name: "AB" })).toBeTruthy();
    expect(bar.queryByRole("button", { name: "Survey settings" })).toBeNull();
    fireEvent.click(bar.getByRole("button", { name: "Share" }));
    fireEvent.click(bar.getByRole("link", { name: "Surveys" }));
    expect(onPrimary).toHaveBeenCalledWith("share");
    expect(onBack).toHaveBeenCalled();
    await expectNoAxeViolations(container);
  });

  it("renames the survey in place: Enter saves, Escape keeps the old name", async () => {
    const { calls, onChanged } = renderBar();

    fireEvent.click(screen.getByRole("button", { name: "Customer satisfaction 2026, click to rename" }));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Title (internal, not shown to respondents)" }), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Customer satisfaction 2026, click to rename" }));
    const field = screen.getByRole("textbox", { name: "Title (internal, not shown to respondents)" });
    fireEvent.change(field, { target: { value: "Customer satisfaction 2027" } });
    fireEvent.keyDown(field, { key: "Enter" });

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(calls).toEqual([["rename", "s1", "Customer satisfaction 2027"]]);
  });

  it("gives readers the name as plain text and no primary action", () => {
    renderBar({ canEdit: false });

    expect(screen.queryByRole("button", { name: /click to rename/ })).toBeNull();
    expect(within(screen.getByRole("banner")).getByText("Customer satisfaction 2026")).toBeTruthy();
    expect(within(screen.getByRole("banner")).queryByRole("button", { name: /^(Share|Publish)/ })).toBeNull();
  });
});

describe("The status chip leads to Status (W57)", () => {
  function chipBar(summary: SurveySummary, onStatus?: () => void) {
    const { surveys } = fakeSurveys();

    return render(
      <SurveyBar t={workspaceText("en")} surveys={surveys} surveyId="s1" summary={summary} canEdit onPreview={vi.fn()} onPrimary={vi.fn()} onBack={vi.fn()} onChanged={vi.fn()} {...(onStatus === undefined ? {} : { onStatus })} />,
    );
  }

  it("is a link to Settings → Status with its text and a dot in the status's colour", async () => {
    const onStatus = vi.fn();
    const { container } = chipBar(published, onStatus);
    const chip = within(screen.getByRole("banner")).getByRole("link", { name: "Published · v3" });

    expect(chip.getAttribute("href")).toBe("/surveys/s1/survey-settings#status");
    expect(chip.querySelector(".survey-status-dot")?.className).toContain("survey-status-dot--open");
    fireEvent.click(chip);
    expect(onStatus).toHaveBeenCalled();
    await expectNoAxeViolations(container);
  });

  it("colours the dot for changes waiting, a draft, a closed and an archived survey", () => {
    const dot = (summary: SurveySummary) => {
      const { unmount } = chipBar(summary, vi.fn());
      const tone = screen.getByRole("banner").querySelector(".survey-status-dot")?.className;
      unmount();

      return tone;
    };

    expect(dot({ ...published, hasChanges: true })).toContain("survey-status-dot--changes");
    expect(dot({ ...published, status: "draft", publishedVersion: null })).toContain("survey-status-dot--draft");
    expect(dot({ ...published, status: "closed" })).toContain("survey-status-dot--closed");
    expect(dot({ ...published, status: "archived" })).toContain("survey-status-dot--archived");
  });

  it("stays plain text where nothing leads to Settings", () => {
    chipBar(published);

    expect(within(screen.getByRole("banner")).queryByRole("link", { name: "Published · v3" })).toBeNull();
    expect(within(screen.getByRole("banner")).getByText("Published · v3")).toBeTruthy();
  });
});

describe("Status with a closing date (W24 B)", () => {
  const summary: SurveySummary = { id: "s1", title: "Pulse", status: "published", publishedVersion: 3, hasChanges: false, languages: ["de", "en"], responses: 0, participants: 0, closesAt: "2099-07-01T16:00:00Z", timeZone: "Europe/Vienna" };

  it("says when a published survey closes", () => {
    expect(statusText(workspaceText("en"), summary)).toBe("Published · v3 · closes 1 Jul, 18:00");
    expect(statusText(workspaceText("de"), summary)).toBe("Veröffentlicht · v3 · endet 1. Juli, 18:00");
  });

  it("says on which day the closing date closed it", () => {
    expect(statusText(workspaceText("en"), { ...summary, status: "closed", closesAt: "2020-07-01T16:00:00Z" })).toBe("Closed 1 Jul");
  });
});

describe("A template in the designer (W32)", () => {
  const template: SurveySummary = { ...published, status: "draft", publishedVersion: null, responses: 0, participants: 0, templateId: "7f1c" };

  it("leads back to Survey kits, has no publishing and makes a new survey from it", async () => {
    const created: unknown[] = [];
    const surveys = { ...fakeSurveys().surveys, create: (survey: unknown) => (created.push(survey), Promise.resolve("s9")) } as unknown as SurveysClient;
    const onTemplates = vi.fn();
    const onOpenSurvey = vi.fn();
    const { container } = render(
      <SurveyBar t={workspaceText("en")} surveys={surveys} surveyId="s1" summary={template} canEdit onPreview={vi.fn()} onPrimary={vi.fn()} onBack={vi.fn()} onChanged={vi.fn()} place="Questions" onHome={vi.fn()} onTemplates={onTemplates} onOpenSurvey={onOpenSurvey} approval={<span>Not approved</span>} />,
    );
    const crumbs = within(screen.getByRole("navigation", { name: "You are here" }));

    expect(screen.getByText("Kit")).toBeTruthy();
    // Templates › its name, and what editing means, said in the bar (W32).
    expect(crumbs.getByRole("heading", { level: 1 }).textContent).toBe(published.title);
    expect(crumbs.queryByText("Questions")).toBeNull();
    expect(screen.getByText("Edits save by themselves · no publishing, no results")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
    expect(screen.queryByText("Not approved")).toBeNull();
    fireEvent.click(crumbs.getByRole("link", { name: "Survey kits" }));
    expect(onTemplates).toHaveBeenCalled();
    await expectNoAxeViolations(container);
    fireEvent.click(screen.getByRole("button", { name: "Use for a new survey" }));

    await waitFor(() => expect(onOpenSurvey).toHaveBeenCalledWith("s9"));
    expect(created).toEqual([{ title: published.title, languages: [], defaultLanguage: "", templateId: "7f1c" }]);
  });

  it("shows only Create: no Share, Participants or Results", () => {
    render(<SurveyTabs t={workspaceText("en")} active="build" canEdit summary={template} onSelect={vi.fn()} />);

    expect(screen.getByRole("link", { name: "Questions" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Share" })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Results/ })).toBeNull();
  });
});

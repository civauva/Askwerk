// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type SurveySummary } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SurveySettingsPage, type WorkspaceSurveys } from "./index";
import { FailureProvider } from "../shell/failure";

afterEach(cleanup);

const published: SurveySummary = { id: "s1", title: "Customer satisfaction 2026", status: "published", publishedVersion: 3, hasChanges: false, languages: ["de", "en"], responses: 248, participants: 640 };

function fakeSurveys(summary: SurveySummary, closingDateAnswer: Promise<void> = Promise.resolve()) {
  const calls: unknown[][] = [];
  const surveys = {
    setClosingDate: (id: string, closesAt: string | null) => (calls.push(["closing-date", id, closesAt]), closingDateAnswer),
    setOneResponse: (id: string, on: boolean) => (calls.push(["one-response", id, on]), Promise.resolve()),
    setAnonymous: (id: string, on: boolean) => (calls.push(["anonymous", id, on]), Promise.resolve()),
    summary: () => Promise.resolve(summary),
    links: () => Promise.resolve([]),
    approvals: () => Promise.resolve({ items: [] }),
    rename: (id: string, title: string) => (calls.push(["rename", id, title]), Promise.resolve()),
    duplicate: (id: string, title: string) => (calls.push(["duplicate", id, title]), Promise.resolve("s2")),
    saveAsTemplate: (id: string, name: string) => (calls.push(["template", id, name]), Promise.resolve()),
    close: (id: string) => (calls.push(["close", id]), Promise.resolve()),
    reopen: (id: string) => (calls.push(["reopen", id]), Promise.resolve()),
    archive: (id: string) => (calls.push(["archive", id]), Promise.resolve()),
  } as unknown as WorkspaceSurveys;

  return { calls, surveys };
}

async function shown(summary = published, canEdit = true, closingDateAnswer?: Promise<void>) {
  const { calls, surveys } = fakeSurveys(summary, closingDateAnswer);
  const handlers = { onTab: vi.fn(), onBack: vi.fn(), onOpenSurvey: vi.fn() };
  const view = render(
    <FailureProvider locale="en">
      <SurveySettingsPage surveys={surveys} surveyId="s1" locale="en" canEdit={canEdit} {...handlers} />
    </FailureProvider>,
  );
  await screen.findByRole("heading", { name: "Survey settings" });

  return { calls, ...handlers, ...view };
}

describe("Survey settings: Privacy (W65, AWK-113)", () => {
  const draft: SurveySummary = { ...published, status: "draft", publishedVersion: null, responses: 0 };

  it("makes a survey without responses anonymous and names a question that asks for an email address", async () => {
    const { calls, surveys } = fakeSurveys(draft);
    const definition = { languages: ["en"], defaultLanguage: "en", pages: [{ questions: [{ type: "text", format: "email", text: { en: "Your email for the prize draw" } }] }] };
    Object.assign(surveys, { loadDraft: () => Promise.resolve({ definition }), saveDraft: () => Promise.resolve() });
    const { container } = render(<SurveySettingsPage surveys={surveys} surveyId="s1" locale="en" canEdit onTab={vi.fn()} onBack={vi.fn()} />);
    const privacy = within(await screen.findByRole("region", { name: "Privacy" }));

    fireEvent.click(privacy.getByRole("switch", { name: "Anonymous responses" }));
    await waitFor(() => expect(calls).toContainEqual(["anonymous", "s1", true]));
    expect(await privacy.findByText("The question “Your email for the prize draw” asks for an email address. People may still be recognisable by it.")).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it("locks the switch once responses are in", async () => {
    await shown({ ...published, anonymous: true, responses: 48 });
    const privacy = within(screen.getByRole("region", { name: "Privacy" }));

    expect((privacy.getByRole("switch", { name: "Anonymous responses" }) as HTMLButtonElement).disabled).toBe(true);
    expect(privacy.getByText("Locked: 48 responses are in. Duplicate the survey to change it.")).toBeTruthy();
  });
});

describe("Survey settings (W23)", () => {
  it("renames the survey, shows its languages and whether it collects responses", async () => {
    const { calls, container } = await shown();
    const main = within(screen.getByRole("main"));

    expect(main.getByText("DE · EN")).toBeTruthy();
    expect(main.getByText("Version 3 is live and takes responses.")).toBeTruthy();
    fireEvent.change(main.getByRole("textbox", { name: "Title (internal, not shown to respondents)" }), { target: { value: "Pulse Q4" } });
    fireEvent.click(main.getByRole("button", { name: "Save" }));
    await main.findByText("Saved");
    expect(calls).toContainEqual(["rename", "s1", "Pulse Q4"]);
    await expectNoAxeViolations(container);
  });

  it("duplicates the survey and opens the copy", async () => {
    const { calls, onOpenSurvey } = await shown();

    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    const dialog = within(screen.getByRole("dialog", { name: "Duplicate" }));
    expect((dialog.getByRole("textbox") as HTMLInputElement).value).toBe("Copy of Customer satisfaction 2026");
    fireEvent.click(dialog.getByRole("button", { name: "Duplicate" }));

    await waitFor(() => expect(onOpenSurvey).toHaveBeenCalledWith("s2"));
    expect(calls).toContainEqual(["duplicate", "s1", "Copy of Customer satisfaction 2026"]);
  });

  it("says why the survey was not duplicated, with the reference, and keeps the dialog open (W71)", async () => {
    const { surveys } = fakeSurveys(published);
    surveys.duplicate = () => Promise.reject(new ApiError(409, "0af7651916cd43dd8448eb211c80319c", "msg", { code: "not-published" }));
    render(
      <FailureProvider locale="en">
        <SurveySettingsPage surveys={surveys} surveyId="s1" locale="en" canEdit onTab={vi.fn()} onBack={vi.fn()} onOpenSurvey={vi.fn()} />
      </FailureProvider>,
    );
    await screen.findByRole("heading", { name: "Survey settings" });

    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Duplicate" })).getByRole("button", { name: "Duplicate" }));

    const toast = await screen.findByRole("alert");
    expect(toast.textContent).toContain("The survey was not duplicated");
    expect(toast.textContent).toContain("This survey is still a draft. Publish it first (Settings → Status), then try again.");
    expect(toast.textContent).toContain("Reference 0AF76519");
    expect(screen.getByRole("dialog", { name: "Duplicate" })).toBeTruthy();
  });

  it("closes a published survey after asking, and archives it after asking, from Status (W57)", async () => {
    const { calls, onBack } = await shown();

    const status = within(screen.getByRole("region", { name: "Status" }));

    fireEvent.click(status.getByRole("button", { name: "Close for responses…" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Close for responses" })).getByRole("button", { name: "Close for responses" }));
    await waitFor(() => expect(calls).toContainEqual(["close", "s1"]));
    fireEvent.click(status.getByRole("button", { name: "Archive…" }));
    // It says where the survey is found again (AWK-100).
    expect(screen.getByRole("dialog", { name: "Archive" }).textContent).toContain("It moves to Archived in the survey list, where you can restore it.");
    fireEvent.click(within(screen.getByRole("dialog", { name: "Archive" })).getByRole("button", { name: "Archive" }));

    await waitFor(() => expect(onBack).toHaveBeenCalled());
    expect(calls).toContainEqual(["archive", "s1"]);
  });

  it("reopens a closed survey from Status (W57)", async () => {
    const { calls } = await shown({ ...published, status: "closed" });

    fireEvent.click(within(screen.getByRole("region", { name: "Status" })).getByRole("button", { name: "Reopen for responses" }));

    await waitFor(() => expect(calls).toContainEqual(["reopen", "s1"]));
  });

  it("is read-only for readers", async () => {
    await shown(published, false);

    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Duplicate" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Archive/ })).toBeNull();
  });
});

/** Types into the app's date and time fields (AWK-99) and leaves them, as a person does. */
function enter(main: ReturnType<typeof within>, date: string, time: string) {
  for (const [label, value] of [["Closing date", date], ["Time", time]] as const) {
    const field = main.getByRole("textbox", { name: label });
    fireEvent.change(field, { target: { value } });
    fireEvent.blur(field);
  }
}

describe("Collecting responses: closing date and one response per person (W24)", () => {
  const vienna = { ...published, closesAt: null, timeZone: "Europe/Vienna", oneResponsePerPerson: true };

  it("sets a closing date in the organisation's time zone (A1, A2)", async () => {
    const { calls, container } = await shown(vienna);
    const main = within(screen.getByRole("main"));

    expect(main.getByText("None")).toBeTruthy();
    fireEvent.click(main.getByRole("button", { name: "Set a closing date" }));
    expect(main.getByText("Time zone Europe/Vienna (this Askwerk's time zone). The survey closes by itself at this moment.")).toBeTruthy();
    enter(main, "01/07/2099", "18:00");
    fireEvent.click(main.getByRole("button", { name: "Save closing date" }));

    await waitFor(() => expect(calls).toContainEqual(["closing-date", "s1", "2099-07-01T18:00"]));
    await expectNoAxeViolations(container);
  });

  it("explains a closing date in the past at the field (A2)", async () => {
    const past = Promise.reject(new ApiError(400, "4bf92f35", "invalid", { errors: { closesAt: ["closing-date-past"] } }));
    past.catch(() => undefined);
    await shown(vienna, true, past);
    const main = within(screen.getByRole("main"));

    fireEvent.click(main.getByRole("button", { name: "Set a closing date" }));
    enter(main, "01/01/2001", "00:00");
    fireEvent.click(main.getByRole("button", { name: "Save closing date" }));

    const alert = await main.findByRole("alert");
    expect(alert.textContent).toBe("Pick a moment in the future.");
    expect(alert.className).toContain("aw-field-error");
  });

  it("says why another refusal of the closing date happened in a toast (W71)", async () => {
    const refused = Promise.reject(new ApiError(409, "4bf92f3577b34da6a3ce929d0e0e4736", "msg", { code: "archived" }));
    refused.catch(() => undefined);
    await shown(vienna, true, refused);
    const main = within(screen.getByRole("main"));

    fireEvent.click(main.getByRole("button", { name: "Set a closing date" }));
    enter(main, "01/07/2099", "16:00");
    fireEvent.click(main.getByRole("button", { name: "Save closing date" }));

    const toast = await screen.findByRole("alert");
    expect(toast.textContent).toContain("The closing date was not saved");
    expect(toast.textContent).toContain("The survey is archived and can only be read. Restore it first.");
    expect(toast.textContent).toContain("4BF92F35");
  });

  it("asks for both a date and a time before saving (AWK-99)", async () => {
    const { calls } = await shown(vienna);
    const main = within(screen.getByRole("main"));

    fireEvent.click(main.getByRole("button", { name: "Set a closing date" }));
    enter(main, "01/07/2099", "");
    fireEvent.click(main.getByRole("button", { name: "Save closing date" }));

    expect((await main.findByRole("alert")).textContent).toBe("Choose a date and a time.");
    expect(calls.filter(([call]) => call === "closing-date")).toEqual([]);
  });

  it("shows a set closing date in Status, changes it from its own value and removes it (A3, W57)", async () => {
    const { calls } = await shown({ ...vienna, closesAt: "2099-07-01T16:00:00Z" });
    const main = within(screen.getByRole("main"));

    expect(main.getByText("Version 3 is live and takes responses until 1 Jul 2099, 18:00.")).toBeTruthy();
    expect(main.getByText("1 Jul 2099, 18:00")).toBeTruthy();
    fireEvent.click(main.getByRole("button", { name: "Change" }));
    expect((main.getByRole("textbox", { name: "Closing date" }) as HTMLInputElement).value).toBe("01/07/2099");
    expect((main.getByRole("textbox", { name: "Time" }) as HTMLInputElement).value).toBe("18:00");

    fireEvent.click(main.getByRole("button", { name: "Cancel" }));
    fireEvent.click(main.getByRole("button", { name: "Remove" }));

    await waitFor(() => expect(calls).toContainEqual(["closing-date", "s1", null]));
  });

  it("says in Status when the closing date closed the survey, and that reopening removes it (A4, W57)", async () => {
    await shown({ ...vienna, status: "closed", closesAt: "2020-07-01T16:00:00Z" });
    const main = within(screen.getByRole("main"));

    expect(main.getByText("Closed on 1 Jul 2020 by its closing date.")).toBeTruthy();
    expect(main.getByText("Reopening removes the passed closing date; set a new one if needed.")).toBeTruthy();
    expect(main.queryByRole("button", { name: "Set a closing date" })).toBeNull();
  });

  it("turns one response per person off and says it saved", async () => {
    const { calls } = await shown(vienna);
    const main = within(screen.getByRole("main"));
    const toggle = main.getByRole("switch", { name: "One response per person" });

    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(main.getByText("After finishing, this browser cannot answer again. Personal invitation links always allow one response.")).toBeTruthy();
    fireEvent.click(toggle);

    await waitFor(() => expect(calls).toContainEqual(["one-response", "s1", false]));
    expect(await main.findByText("Saved")).toBeTruthy();
  });

  it("shows both settings as text to readers", async () => {
    await shown({ ...vienna, closesAt: "2099-07-01T16:00:00Z" }, false);
    const main = within(screen.getByRole("main"));

    expect(main.getByText("1 Jul 2099, 18:00")).toBeTruthy();
    expect(main.getByText("On")).toBeTruthy();
    expect(main.queryByRole("switch")).toBeNull();
    expect(main.queryByRole("button", { name: "Change" })).toBeNull();
  });

  it("says it in German", async () => {
    const { surveys } = fakeSurveys({ ...vienna, closesAt: "2099-07-01T16:00:00Z" });
    render(<SurveySettingsPage surveys={surveys} surveyId="s1" locale="de" canEdit onTab={vi.fn()} onBack={vi.fn()} />);
    const main = within(await screen.findByRole("main"));

    expect(await main.findByText("Version 3 ist live und nimmt bis 1. Juli 2099, 18:00 Antworten an.")).toBeTruthy();
    expect(main.getByRole("switch", { name: "Eine Antwort pro Person" })).toBeTruthy();
  });
});

describe("Languages (AWK-99)", () => {
  function withDraft(summary: SurveySummary, definition: { languages: string[]; defaultLanguage: string; pages: unknown[] }) {
    const { calls, surveys } = fakeSurveys(summary);
    let stored = definition;
    Object.assign(surveys, {
      loadDraft: () => Promise.resolve({ surveyId: "s1", title: summary.title, versionNumber: 1, definition: stored, published: null }),
      saveDraft: (_id: string, next: typeof definition) => ((stored = next), calls.push(["draft", next]), Promise.resolve()),
    });

    return { calls, surveys, stored: () => stored };
  }

  it("adds a language to the draft and then lets the editor choose the default", async () => {
    const draft = { ...published, status: "draft" as const, publishedVersion: null, languages: ["en"] };
    const { surveys, stored } = withDraft(draft, { languages: ["en"], defaultLanguage: "en", pages: [{ id: "p1", questions: [] }] });
    render(<SurveySettingsPage surveys={surveys} surveyId="s1" locale="en" canEdit onTab={vi.fn()} onBack={vi.fn()} onOpenSurvey={vi.fn()} />);
    const main = within(await screen.findByRole("main"));

    fireEvent.click(await main.findByRole("button", { name: "+ Add German" }));
    await waitFor(() => expect(stored().languages).toEqual(["en", "de"]));
    fireEvent.click(await main.findByRole("radio", { name: "German" }));

    await waitFor(() => expect(stored()).toEqual({ languages: ["en", "de"], defaultLanguage: "de", pages: [{ id: "p1", questions: [] }] }));
    expect(main.queryByRole("button", { name: "+ Add German" })).toBeNull();
  });

  it("only shows the languages to readers", async () => {
    const { surveys } = withDraft(published, { languages: ["de", "en"], defaultLanguage: "de", pages: [] });
    render(<SurveySettingsPage surveys={surveys} surveyId="s1" locale="en" canEdit={false} onTab={vi.fn()} onBack={vi.fn()} onOpenSurvey={vi.fn()} />);
    const main = within(await screen.findByRole("main"));

    expect(await main.findByText("DE · EN")).toBeTruthy();
    expect(main.queryByRole("radiogroup")).toBeNull();
    expect(main.queryByRole("radio")).toBeNull();
  });
});

describe("Focus after a dialog (AWK-99)", () => {
  it("goes back to Save as kit when its dialog is cancelled", async () => {
    await shown();
    const kit = screen.getByRole("button", { name: "Save as kit" });
    kit.focus();

    fireEvent.click(kit);
    fireEvent.click(within(screen.getByRole("dialog", { name: "Save as kit" })).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(document.activeElement).toBe(kit));
  });
});

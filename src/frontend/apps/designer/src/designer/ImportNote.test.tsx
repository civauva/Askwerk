// SPDX-License-Identifier: AGPL-3.0-only
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Designer } from "./Designer";
import { FakeDesignerApi, sampleDraft, sequentialIds } from "./testing";

afterEach(cleanup);

const imported = {
  ...sampleDraft,
  importNote: {
    source: "limesurvey" as const,
    version: "6",
    fileName: "kunden.lss",
    lines: [
      { question: "IMPROVE", kind: "simplified" as const, code: "condition-not-taken", detail: null },
      { question: "Q21", kind: "left-out" as const, code: "equation", detail: null },
      { question: "SAT", kind: "simplified" as const, code: "split-into-questions", detail: null },
    ],
  },
};

async function loaded(api: FakeDesignerApi, locale: "de" | "en" = "en") {
  const view = render(<Designer api={api} surveyId="s1" initialLocale={locale} newId={sequentialIds()} autosaveDelayMs={0} />);
  await screen.findByRole("navigation", { name: locale === "en" ? "Outline" : "Gliederung" });
  await act(async () => {});

  return view;
}

describe("The note from importing (AWK-123, W67 C)", () => {
  it("lists the things to check, jumps to a question, and stays closed once closed", async () => {
    const api = new FakeDesignerApi(imported);
    const { container } = await loaded(api);
    const note = within(screen.getByRole("region", { name: "Imported from LimeSurvey: 3 things to check" }));

    expect(note.getByText("Its condition could not be taken over; it shows always. Set \"Show when\" again.")).toBeTruthy();
    // A question left out is not in the survey: its code is no link.
    expect(note.queryByRole("button", { name: "Go to Q21" })).toBeNull();
    expect(note.getByText("Q21")).toBeTruthy();
    await expectNoAxeViolations(container);

    fireEvent.click(note.getByRole("button", { name: "Go to IMPROVE" }));
    await waitFor(() => expect(document.querySelector('[data-card-id="q3"]')?.classList.contains("designer-card--selected")).toBe(true));

    // A question split into one per field leads to its first part.
    fireEvent.click(note.getByRole("button", { name: "Go to SAT" }));
    await waitFor(() => expect(document.querySelector('[data-card-id="q2"]')?.classList.contains("designer-card--selected")).toBe(true));

    fireEvent.click(note.getByRole("button", { name: "Done, close" }));

    await waitFor(() => expect(screen.queryByRole("region", { name: /Imported from LimeSurvey/ })).toBeNull());
    expect(api.importNotesClosed).toEqual(["s1"]);
  });

  it("speaks German, and is not there for surveys that were not imported", async () => {
    await loaded(new FakeDesignerApi(imported), "de");
    expect(screen.getByRole("region", { name: "Aus LimeSurvey importiert: 3 Dinge zu prüfen" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Erledigt, schließen" })).toBeTruthy();
    cleanup();

    await loaded(new FakeDesignerApi());
    expect(screen.queryByRole("region", { name: /Imported from/ })).toBeNull();
  });
});

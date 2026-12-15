// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type PersonResponse, type PersonResponses } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmbeddedPerson } from "./EmbeddedPerson";

afterEach(cleanup);

const list: PersonResponses = {
  person: "104552",
  items: [
    { id: "r2", surveyId: "s1", survey: "Spenderzufriedenheit 2026", status: "complete", startedAt: "2026-11-12T17:30:00Z", completedAt: "2026-11-12T17:42:00Z", answered: 4, questions: 4 },
    { id: "r1", surveyId: "s2", survey: "Newsletter-Umfrage", status: "partial", startedAt: "2026-02-18T09:00:00Z", completedAt: null, answered: 2, questions: 5 },
  ],
};

const answers: Record<string, PersonResponse> = {
  r2: {
    id: "r2",
    surveyId: "s1",
    survey: "Spenderzufriedenheit 2026",
    status: "complete",
    language: "de",
    startedAt: "2026-11-12T17:30:00Z",
    completedAt: "2026-11-12T17:42:00Z",
    answers: [
      { id: "q1", number: 1, text: "Wie zufrieden sind Sie mit unserer Arbeit?", kind: "scale", value: "4", scale: { min: 1, max: 5, value: 4 } },
      { id: "q2", number: 2, text: "Wie haben Sie von uns erfahren?", kind: "choice", value: "Zeitungsinserat", chosen: ["Zeitungsinserat"] },
      { id: "q3", number: 3, text: "Was sollen wir besser machen?", kind: "text", value: "Weniger Briefe im Dezember." },
      { id: "q4", number: 4, text: "Dürfen wir Sie anrufen?", kind: "none" },
    ],
  },
  r1: { id: "r1", surveyId: "s2", survey: "Newsletter-Umfrage", status: "partial", language: "de", startedAt: "2026-02-18T09:00:00Z", completedAt: null, answers: [] },
};

describe("One person's answers (W48, <askwerk-person>)", () => {
  it("lists the person's questionnaires, opens the newest beside them, and the next one on a click", async () => {
    const open = vi.fn((id: string) => Promise.resolve(answers[id]!));
    const { container } = render(<EmbeddedPerson list={() => Promise.resolve(list)} open={open} locale="de" />);
    const nav = within(await screen.findByRole("navigation", { name: "Fragebögen" }));

    expect(screen.getByText("2 · ID 104552")).toBeTruthy();
    expect(nav.getByText("12.11.2026 · Abgeschlossen")).toBeTruthy();
    expect(nav.getByText("18.02.2026 · Begonnen, 2 von 5")).toBeTruthy();
    expect(await screen.findByRole("heading", { level: 2, name: "Spenderzufriedenheit 2026" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "4 auf einer Skala von 1 bis 5" })).toBeTruthy();
    expect(screen.getByText("Zeitungsinserat")).toBeTruthy();
    expect(screen.getByText("Weniger Briefe im Dezember.")).toBeTruthy();
    expect(screen.getByText("Nicht beantwortet")).toBeTruthy();
    expect(nav.getByRole("button", { name: /Spenderzufriedenheit 2026/ }).getAttribute("aria-current")).toBe("true");
    await expectNoAxeViolations(container);
    fireEvent.click(nav.getByRole("button", { name: /Newsletter-Umfrage/ }));

    await waitFor(() => expect(open).toHaveBeenLastCalledWith("r1"));
    expect(await screen.findByRole("heading", { level: 2, name: "Newsletter-Umfrage" })).toBeTruthy();
  });

  it("shows the privacy agreement without a number, and does not count it as a question (AWK-101)", async () => {
    const withNotice: PersonResponse = { ...answers.r2!, answers: [{ id: "n", number: null, text: "Informationen zum Datenschutz", kind: "text", value: "Zugestimmt" }, ...answers.r2!.answers] };
    render(<EmbeddedPerson list={() => Promise.resolve(list)} open={() => Promise.resolve(withNotice)} locale="de" />);

    const notice = (await screen.findByText("Informationen zum Datenschutz")).closest("li")!;
    expect(within(notice).getByText("Zugestimmt")).toBeTruthy();
    expect(notice.querySelector(".embed-person__number")?.textContent).toBe("");
    expect(screen.getByText("4 Fragen")).toBeTruthy();
  });

  it("says so when the person has no questionnaires yet", async () => {
    render(<EmbeddedPerson list={() => Promise.resolve({ person: "7", items: [] })} open={vi.fn()} locale="en" />);

    expect(await screen.findByText("No questionnaires for this person yet.")).toBeTruthy();
  });

  it("says why the questionnaires could not be loaded, with the reference (W71)", async () => {
    render(<EmbeddedPerson list={() => Promise.reject(new ApiError(404, "0af7651916cd43dd8448eb211c80319c", "msg", { code: "not-found" }))} open={vi.fn()} locale="de" />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Die Fragebögen konnten nicht geladen werden");
    expect(alert.textContent).toContain("Das gibt es nicht mehr. Laden Sie die Seite neu.");
    expect(alert.textContent).toContain("0AF76519");
  });
});

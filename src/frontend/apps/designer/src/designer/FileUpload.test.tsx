// SPDX-License-Identifier: AGPL-3.0-only
import type { Question, SurveyDefinition } from "@askwerk/schema";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Designer } from "./Designer";
import { FakeDesignerApi, sampleDraft, sequentialIds } from "./testing";

afterEach(cleanup);

const receipt: Question = { id: "q1", variable: "RECEIPT", type: "file", text: { en: "Please attach your donation receipt", de: "Bitte den Spendenbeleg anhängen" }, required: true };

const survey = (question: Question): SurveyDefinition => ({ schemaVersion: 1, languages: ["de", "en"], defaultLanguage: "en", pages: [{ id: "p1", questions: [question] }] });

async function loaded(question: Question = receipt, locale: "de" | "en" = "en") {
  const api = new FakeDesignerApi({ ...sampleDraft, definition: survey(question) });
  const view = render(<Designer api={api} surveyId="s1" initialLocale={locale} newId={sequentialIds()} autosaveDelayMs={0} />);
  await screen.findByRole("navigation", { name: /^(Outline|Gliederung)$/ });
  await act(async () => {});

  return { api, ...view };
}

const inspector = () => within(screen.getByRole("complementary", { name: /(settings|Einstellungen)$/i }));

async function selected(question: Question = receipt, locale: "de" | "en" = "en") {
  const view = await loaded(question, locale);
  fireEvent.click(within(screen.getByRole("navigation", { name: /Outline|Gliederung/ })).getAllByRole("button", { name: /donation receipt|Spendenbeleg/ })[0]!);

  return view;
}

describe("The file upload question in the designer (AWK-102)", () => {
  it("is offered under Text and numbers, with its sign", async () => {
    const { api } = await loaded();

    fireEvent.click(screen.getAllByRole("button", { name: "+ Add question" })[0]!);
    const option = within(screen.getByRole("group", { name: "Text and numbers" })).getByRole("option", { name: /File upload/ });
    expect(option.textContent).toContain("⇪");
    fireEvent.click(option);

    await waitFor(() => expect(api.saved.at(-1)?.pages[0]?.questions.at(-1)?.type).toBe("file"));
  });

  it("shows the drop zone on the card with what it takes", async () => {
    await loaded({ ...receipt, upload: { kinds: ["pictures", "pdf"], count: 3 } });

    const card = screen.getByRole("article", { name: /RECEIPT/ });
    expect(within(card).getByText("Choose a file")).toBeTruthy();
    expect(card.textContent).toContain("or drop it here");
    expect(card.textContent).toContain("JPEG, PNG or PDF · up to 10 MB · up to 3 files");
  });

  it("says 1 file on the card when it takes one", async () => {
    await loaded();

    expect(screen.getByRole("article", { name: /RECEIPT/ }).textContent).toContain("JPEG, PNG or PDF · up to 10 MB · 1 file");
  });

  it("chooses which files and how many in the inspector", async () => {
    const { api } = await selected();

    expect(inspector().getByRole("checkbox", { name: /Pictures/ })).toHaveProperty("checked", true);
    expect(inspector().getByRole("checkbox", { name: /^PDF/ })).toHaveProperty("checked", true);
    expect(inspector().getByRole("checkbox", { name: /Office documents/ })).toHaveProperty("checked", false);
    expect(inspector().getByText("JPEG, PNG, WebP, HEIC from phones")).toBeTruthy();
    expect(inspector().getByText("Up to 10 MB a file. Pictures from phones are kept as they come.")).toBeTruthy();

    fireEvent.click(inspector().getByRole("checkbox", { name: /Office documents/ }));
    fireEvent.click(within(inspector().getByRole("group", { name: "How many" })).getByRole("button", { name: "5" }));

    await waitFor(() => expect(api.saved.at(-1)?.pages[0]?.questions[0]?.upload).toEqual({ kinds: ["pictures", "pdf", "office"], count: 5 }));
    expect(within(inspector().getByRole("group", { name: "How many" })).getByRole("button", { name: "5" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("says when no kind of file is chosen", async () => {
    await selected({ ...receipt, upload: { kinds: ["pdf"] } });

    fireEvent.click(inspector().getByRole("checkbox", { name: /^PDF/ }));

    expect(await inspector().findByText(/Choose at least one kind of file/)).toBeTruthy();
  });

  it("speaks German", async () => {
    await selected(receipt, "de");

    expect(inspector().getByRole("checkbox", { name: /Bilder/ })).toBeTruthy();
    expect(inspector().getByRole("group", { name: "Wie viele" })).toBeTruthy();
    expect(screen.getByRole("article", { name: /RECEIPT/ }).textContent).toContain("JPEG, PNG oder PDF · bis 10 MB · 1 Datei");
  });

  it("has no accessibility violations", async () => {
    const { container } = await selected();

    await expectNoAxeViolations(container);
  });
});

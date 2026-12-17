// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type Me, type NewSurvey, type SurveyImportPreview, type SurveyList, type SurveyListQuery, type SurveysClient, type SurveyTemplate } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { themePresets } from "@askwerk/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { anna } from "../account/testing";
import { SurveyListPage } from "./SurveyListPage";

afterEach(cleanup);

const now = () => new Date("2026-10-14T12:00:00Z");

const fourSurveys: SurveyList = {
  items: [
    { id: "s1", title: "Customer satisfaction 2026", status: "published", publishedVersion: 3, hasChanges: false, languages: ["de", "en"], createdBy: "Anna Berger", updatedAt: "2026-10-14T09:12:00Z", responses: 248 },
    { id: "s2", title: "Employee pulse Q4", status: "draft", publishedVersion: null, hasChanges: false, languages: ["de"], createdBy: "Anna Berger", updatedAt: "2026-10-13T15:00:00Z", responses: 0 },
    { id: "s3", title: "Event feedback Vienna", status: "published", publishedVersion: 1, hasChanges: true, languages: ["de", "en"], createdBy: "Anna Berger", updatedAt: "2026-10-12T10:00:00Z", responses: 31 },
    { id: "s4", title: "Product survey 2025", status: "closed", publishedVersion: 2, hasChanges: false, languages: ["en"], createdBy: "Anna Berger", updatedAt: "2026-03-03T10:00:00Z", responses: 1204 },
  ],
  counts: { all: 4, draft: 1, published: 2, closed: 1 },
  total: 4,
};

const empty: SurveyList = { items: [], counts: { all: 0, draft: 0, published: 0, closed: 0 }, total: 0 };

class FakeSurveys implements SurveysClient {
  readonly queries: SurveyListQuery[] = [];
  readonly created: NewSurvey[] = [];
  pages: SurveyList[] = [fourSurveys];
  failures = 0;
  createAnswer: string | ApiError = "s9";

  list = (query: SurveyListQuery) => {
    this.queries.push(query);

    if (this.failures > 0) {
      this.failures--;
      return Promise.reject(new Error("offline"));
    }

    const answer = this.pages.length > 1 ? this.pages.shift()! : this.pages[0]!;

    // With cards (W32) each survey brings its front page and look.
    return Promise.resolve(
      query.cards === true
        ? { ...answer, items: answer.items.map((item) => ({ ...item, front: {
                title: { de: `${item.title} (DE)`, en: `Welcome to ${item.title}` },
                text: { en: "Takes three minutes." },
                defaultLanguage: "de",
                look: themePresets[0]!.tokens,
                lookPreset: themePresets[0]!.id,
                contents: { questions: 12, pages: 3, minutes: 4, first: [{ text: { en: "How satisfied are you?" }, type: "rating" }], types: { rating: 4, single: 5, "long-text": 3 } },
                answers: item.publishedVersion === null ? null : { complete: 200, partial: 48, lastAt: "2026-10-14T10:00:00Z", days: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] },
                code: `${item.id}code`,
                publishedAt: item.publishedVersion === null ? null : "2026-10-02T08:00:00Z",
                keys: [
                  { question: "q9", text: { en: "Would you recommend us?" }, type: "nps", auto: false, answered: 248, value: 34, max: null, top: null, spread: [{ code: "detractors", label: null, count: 36 }, { code: "passives", label: null, count: 60 }, { code: "promoters", label: null, count: 104 }] },
                  { question: "q1", text: { en: "How satisfied are you?" }, type: "rating", auto: false, answered: 198, value: 4.2, max: 5, top: null, spread: [1, 2, 3, 4, 5].map((n) => ({ code: String(n), label: null, count: n * 10 })) },
                ],
              } })) }
        : answer,
    );
  };

  create = (survey: NewSurvey) => {
    this.created.push(survey);
    return typeof this.createAnswer === "string" ? Promise.resolve(this.createAnswer) : Promise.reject(this.createAnswer);
  };

  loadDraft = () => Promise.reject(new Error("not used"));
  saveDraft = () => Promise.reject(new Error("not used"));
  publish = () => Promise.reject(new Error("not used"));
  setTheme = () => Promise.reject(new Error("not used"));
  listTemplates = () =>
    Promise.resolve<SurveyTemplate[]>([
      { id: "askwerk:customer-satisfaction", scope: "askwerk", name: null, names: { de: "Kundenzufriedenheit", en: "Customer satisfaction" }, questions: 20, languages: ["de", "en"] },
      { id: "askwerk:nps-short", scope: "askwerk", name: null, names: { de: "NPS, kurz", en: "NPS, short" }, questions: 3, languages: ["de", "en"] },
      { id: "7f1c", scope: "organisation", name: "Acme check-in", names: null, questions: 14, languages: ["de"] },
    ]);
  saveAsTemplate = () => Promise.reject(new Error("not used"));
  deleteTemplate = () => Promise.reject(new Error("not used"));
  editTemplate = () => Promise.reject(new Error("not used"));
  copyTemplate = () => Promise.reject(new Error("not used"));
  newTemplate = () => Promise.reject(new Error("not used"));
  offerTemplate = () => Promise.reject(new Error("not used"));
  approvals = () => Promise.reject(new Error("not used"));
  approve = () => Promise.reject(new Error("not used"));
  withdrawApproval = () => Promise.reject(new Error("not used"));
  summary = () => Promise.reject(new Error("not used"));
  rename = () => Promise.reject(new Error("not used"));
  duplicate = () => Promise.reject(new Error("not used"));
  close = () => Promise.reject(new Error("not used"));
  reopen = () => Promise.reject(new Error("not used"));
  archive = () => Promise.reject(new Error("not used"));
  restore = () => Promise.reject(new Error("not used"));
  setClosingDate = () => Promise.reject(new Error("not used"));
  setOneResponse = () => Promise.reject(new Error("not used"));
  setAnonymous = () => Promise.reject(new Error("not used"));
  links = () => Promise.reject(new Error("not used"));
  look = () => Promise.reject(new Error("not used"));
  setLook = () => Promise.reject(new Error("not used"));
  dropLook = () => Promise.reject(new Error("not used"));
  readonly samplesCreated: [string, string][] = [];
  listSamples = <TTokens,>() =>
    Promise.resolve([
      {
        id: "cafe",
        names: { de: "Café-Besuch", en: "Café visit" },
        kind: { de: "Bildreich", en: "Graphics-rich" },
        features: { de: ["Bildauswahl"], en: ["picture choices"] },
        look: "atelier",
        tokens: themePresets.find((preset) => preset.id === "atelier")!.tokens as TTokens,
        languages: ["de", "en"],
        questions: 7,
        responses: 86,
        preview: { question: { de: "Welchen Kuchen?", en: "Which cake did you try?" }, choices: [{ de: "Strudel", en: "Strudel" }] },
      },
      {
        id: "pulse",
        names: { de: "Wochen-Puls", en: "Quick pulse" },
        kind: { de: "Schlicht", en: "Spartan" },
        features: { de: ["3 Fragen"], en: ["3 questions"] },
        look: "minimal",
        tokens: themePresets.find((preset) => preset.id === "minimal")!.tokens as TTokens,
        languages: ["de", "en"],
        questions: 3,
        responses: 64,
        preview: { question: { de: "Wie war Ihre Woche?", en: "How was your week?" }, choices: [{ de: "Gut", en: "Good" }] },
      },
    ]);
  createSample = (sampleId: string, title: string) => {
    this.samplesCreated.push([sampleId, title]);
    return Promise.resolve("s7");
  };
  /** What checking a survey file answers (AWK-123); an ApiError refuses it. */
  importCheck: SurveyImportPreview | ApiError = {
    source: "limesurvey",
    version: "6",
    title: "Kundenzufriedenheit 2025",
    languages: ["de", "en"],
    pages: 4,
    questions: 23,
    taken: 19,
    simplified: 3,
    leftOut: 1,
    lines: [
      { question: "Q7", kind: "simplified", code: "dual-scale-first-scale", detail: null },
      { question: "Q21", kind: "left-out", code: "equation", detail: null },
    ],
  };
  readonly checked: string[] = [];
  readonly imported: [string, string][] = [];
  checkImport = (file: File) => {
    this.checked.push(file.name);
    return this.importCheck instanceof ApiError ? Promise.reject(this.importCheck) : Promise.resolve(this.importCheck);
  };
  importSurvey = (file: File, title: string) => {
    this.imported.push([file.name, title]);
    return Promise.resolve("s8");
  };
  closeImportNote = () => Promise.reject(new Error("not used"));
  personFields = () => Promise.reject(new Error("not used"));
}

/** Picks an option of a shared combo box (AWK-19): open it by its label, then click the option. */
function choose(scope: { getByRole: typeof screen.getByRole }, label: string, option: string) {
  const button = scope.getByRole("button", { name: new RegExp(`^${label}( |$)`) });
  expect(button.getAttribute("aria-haspopup")).toBe("listbox");
  fireEvent.click(button);
  fireEvent.click(screen.getByRole("option", { name: option }));
}

const viewer: Me = { ...anna, organisations: [{ ...anna.organisations[0]!, role: "viewer" }] };

describe("New survey from a sample (W26)", () => {
  it("shows the samples with their looks, and creates the chosen one under its own name", async () => {
    const client = new FakeSurveys();
    const { onOpen, container } = renderList({ client });
    fireEvent.click(await screen.findByRole("button", { name: "New survey" }));
    const dialog = within(screen.getByRole("dialog", { name: "New survey" }));

    fireEvent.click(dialog.getByRole("radio", { name: "A sample" }));
    const samples = within(await dialog.findByRole("radiogroup", { name: "Samples" }));
    expect(samples.getAllByRole("radio")).toHaveLength(2);
    expect(samples.getByText("86 sample answers", { exact: false })).toBeTruthy();
    await expectNoAxeViolations(container);
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));
    expect(dialog.getByText("Choose a sample.")).toBeTruthy();
    fireEvent.click(samples.getAllByRole("radio")[0]!);
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));

    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("s7"));
    expect(client.samplesCreated).toEqual([["cafe", "Café visit"]]);
  });
});

describe("New survey from a file (AWK-123, W67)", () => {
  const lss = () => new File(["<document/>"], "limesurvey_survey_482913.lss");

  async function openFromFile(client: FakeSurveys) {
    const view = renderList({ client });
    fireEvent.click(await screen.findByRole("button", { name: "New survey" }));
    const dialog = within(screen.getByRole("dialog", { name: "New survey" }));
    fireEvent.click(dialog.getByRole("radio", { name: "From a file" }));

    return { ...view, dialog };
  }

  it("reads the file, says what it found and what changed, and creates the draft under the title", async () => {
    const client = new FakeSurveys();
    const { dialog, onOpen, container } = await openFromFile(client);

    expect(dialog.getByText("A LimeSurvey export (.lss) or a Qualtrics export (.qsf), at most 10 MB. Only the questions come along, no answers.")).toBeTruthy();
    expect(dialog.getByRole("button", { name: "Create" }).hasAttribute("disabled")).toBe(true);
    expect(dialog.queryByLabelText(/^Title/)).toBeNull();
    fireEvent.change(dialog.getByLabelText("or choose a file"), { target: { files: [lss()] } });

    expect(await dialog.findByText("limesurvey_survey_482913.lss")).toBeTruthy();
    expect(dialog.getByText("LimeSurvey 6 · 4 pages · 23 questions · German, English")).toBeTruthy();
    expect(dialog.getByText("taken over as they were").previousSibling?.textContent).toBe("19");
    expect(dialog.getByText("simplified", { selector: ".surveys__import-count span" }).previousSibling?.textContent).toBe("3");
    expect(dialog.getByText("left out", { selector: ".surveys__import-count span" }).previousSibling?.textContent).toBe("1");
    const lines = within(dialog.getByRole("list", { name: "What changed" })).getAllByRole("listitem");
    expect(lines.map((line) => line.textContent)).toEqual([
      "Q7simplifiedArray (dual scale) became a matrix with its first scale only.",
      "Q21left outEquation (hidden calculation): Askwerk has no equations.",
    ]);
    expect((dialog.getByLabelText(/^Title/) as HTMLInputElement).value).toBe("Kundenzufriedenheit 2025");
    expect(dialog.queryByText("German")).toBeNull();
    await expectNoAxeViolations(container);

    fireEvent.change(dialog.getByLabelText(/^Title/), { target: { value: "Kunden 2025" } });
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));

    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("s8"));
    expect(client.imported).toEqual([["limesurvey_survey_482913.lss", "Kunden 2025"]]);
    expect(client.created).toEqual([]);
  });

  it("refuses a file that is not a survey export, and nothing is created", async () => {
    const client = new FakeSurveys();
    client.importCheck = new ApiError(400, "t", "failed", { errors: { file: ["not-a-survey-export"] } });
    const { dialog } = await openFromFile(client);

    fireEvent.change(dialog.getByLabelText("or choose a file"), { target: { files: [new File(["<x/>"], "responses_2025.xml")] } });

    expect(await dialog.findByText("This is not a survey export.")).toBeTruthy();
    expect(dialog.getByText("responses_2025.xml")).toBeTruthy();
    expect(dialog.getByRole("button", { name: "Create" }).hasAttribute("disabled")).toBe(true);

    fireEvent.click(dialog.getByRole("button", { name: "Other file" }));
    expect(dialog.getByText("Drop a survey file here")).toBeTruthy();
    expect(client.imported).toEqual([]);
  });

  it("refuses a file over 10 MB without sending it", async () => {
    const client = new FakeSurveys();
    const { dialog } = await openFromFile(client);
    const big = new File(["x"], "big.lss");
    Object.defineProperty(big, "size", { value: 10 * 1024 * 1024 + 1 });

    fireEvent.change(dialog.getByLabelText("or choose a file"), { target: { files: [big] } });

    expect(await dialog.findByText("The file is bigger than 10 MB.")).toBeTruthy();
    expect(client.checked).toEqual([]);
  });
});

class MemoryStorage {
  readonly values = new Map<string, string>();
  get = (key: string) => this.values.get(key) ?? null;
  set = (key: string, value: string) => void this.values.set(key, value);
}

function renderList({ client = new FakeSurveys(), me = anna, locale = "en" as "en" | "de", address = "", storage = new MemoryStorage(), saveDemos = vi.fn((_show: boolean) => Promise.resolve()) } = {}) {
  const onOpen = vi.fn();
  const onOpenResults = vi.fn();
  const onAddress = vi.fn();
  const view = render(
    <SurveyListPage
      client={client}
      me={me}
      locale={locale}
      onOpen={onOpen}
      onOpenResults={onOpenResults}
      address={address}
      onAddress={onAddress}
      storage={storage}
      now={now}
      timeZone="UTC"
      searchDelayMs={0}
      saveDemos={saveDemos}
    />,
  );

  return { client, onOpen, onOpenResults, onAddress, storage, ...view };
}

const firstPage = { search: "", sort: "-changed", offset: 0, limit: 50 };

describe("SurveyListPage (W6)", () => {
  it("marks the demos, and hides them for this person with the switch beside the filters (W48, AWK-78)", async () => {
    const client = new FakeSurveys();
    const demo = { id: "d1", title: "Digital banking", status: "published" as const, publishedVersion: 1, hasChanges: false, languages: ["de", "en"], createdBy: "Askwerk", updatedAt: "2026-10-14T08:00:00Z", responses: 120, isDemo: true };
    client.pages = [
      { items: [...fourSurveys.items, demo], counts: { all: 5, draft: 1, published: 3, closed: 1 }, total: 5, demos: 1 },
      { ...fourSurveys, demos: 1 },
    ];
    const saveDemos = vi.fn((_show: boolean) => Promise.resolve());
    renderList({ client, saveDemos });

    const row = (await screen.findByRole("link", { name: "Digital banking" })).closest("tr") as HTMLElement;
    expect(within(row).getByText("Demo")).toBeTruthy();
    expect(within(row).getByText("by Askwerk")).toBeTruthy();
    const toggle = screen.getByRole("switch", { name: "Demo surveys" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle);

    await waitFor(() => expect(client.queries.at(-1)?.demos).toBe(false));
    expect(saveDemos).toHaveBeenCalledWith(false);
    expect(await screen.findByText(/1–4 of 4 · 1 demo survey hidden/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Digital banking" })).toBeNull();
    expect(screen.getByRole("switch", { name: "Demo surveys" }).getAttribute("aria-checked")).toBe("false");
  });

  it("offers no demo switch while the organisation has no demo, and starts hidden for a person who hid them (W48)", async () => {
    renderList();
    await screen.findByText("Employee pulse Q4");
    expect(screen.queryByRole("switch", { name: "Demo surveys" })).toBeNull();
    cleanup();

    const client = new FakeSurveys();
    client.pages = [{ ...fourSurveys, demos: 7 }];
    renderList({ client, me: { ...anna, showDemos: false } });

    await screen.findByText("Employee pulse Q4");
    expect(client.queries[0]?.demos).toBe(false);
    expect(screen.getByRole("switch", { name: "Demo surveys" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText(/· 7 demo surveys hidden/)).toBeTruthy();
  });

  it("keeps the list and its switch when every survey there is a hidden demo (W48)", async () => {
    const client = new FakeSurveys();
    client.pages = [{ items: [], counts: { all: 0, draft: 0, published: 0, closed: 0 }, total: 0, demos: 7 }];
    renderList({ client, me: { ...anna, showDemos: false } });

    expect(await screen.findByRole("switch", { name: "Demo surveys" })).toBeTruthy();
    expect(screen.getByText("7 demo surveys hidden")).toBeTruthy();
  });

  it("heads the page with Surveys alone; the organisation menu above says whose they are (W50)", async () => {
    renderList();

    expect(screen.getByRole("heading", { level: 1, name: "Surveys" })).toBeTruthy();
    expect(screen.queryByText("of Acme GmbH")).toBeNull();
    await screen.findByText("Employee pulse Q4");
  });

  it("shows one row per survey with status, languages, responses and last change", async () => {
    renderList();

    await screen.findByText("Employee pulse Q4");
    const rows = screen.getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("gridcell").map((cell) => cell.textContent));

    expect(rows).toEqual([
      ["Customer satisfaction 2026by Anna Berger", "Published · v3", "DE EN", "248", "today 09:12"],
      ["Employee pulse Q4by Anna Berger", "Draft", "DE", "—", "yesterday"],
      ["Event feedback Viennaby Anna Berger", "Draft · changes", "DE EN", "31", "12 Oct"],
      ["Product survey 2025by Anna Berger", "Closed", "EN", "1,204", "3 Mar"],
    ]);
  });

  it("opens the designer from a row", async () => {
    const { onOpen } = renderList();

    fireEvent.click(await screen.findByRole("link", { name: "Employee pulse Q4" }));

    expect(onOpen).toHaveBeenCalledWith("s2");
  });

  it("opens the results from the response count (AWK-24)", async () => {
    const { onOpen, onOpenResults } = renderList();

    fireEvent.click(await screen.findByRole("button", { name: "248 responses" }));

    expect(onOpenResults).toHaveBeenCalledWith("s1");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("filters by status, with the counts on the filters", async () => {
    const { client } = renderList();
    await screen.findByText("Employee pulse Q4");

    fireEvent.click(screen.getByRole("button", { name: "Published 2" }));

    await waitFor(() => expect(client.queries.at(-1)).toEqual({ ...firstPage, status: "published" }));
    expect(screen.getByRole("button", { name: "Published 2" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "All 4" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("finds archived surveys under Archived, also by search, and leaves the chip out while there are none (AWK-100)", async () => {
    const client = new FakeSurveys();
    const archived = { id: "s5", title: "Harbour visitors 2031", status: "archived" as const, publishedVersion: 1, hasChanges: false, languages: ["en"], createdBy: "Anna Berger", updatedAt: "2026-10-01T10:00:00Z", responses: 12 };
    client.pages = [{ ...fourSurveys, counts: { ...fourSurveys.counts, archived: 1 } }];
    renderList({ client });
    await screen.findByText("Employee pulse Q4");

    // Searching All for an archived title points to Archived.
    client.pages = [{ ...fourSurveys, items: [], total: 0, counts: { ...fourSurveys.counts, archived: 1 } }];
    fireEvent.change(screen.getByRole("searchbox", { name: "Search surveys" }), { target: { value: "harbour" } });
    const look = await screen.findByRole("button", { name: "Look in Archived" });
    client.pages = [{ items: [archived], counts: { ...fourSurveys.counts, archived: 1 }, total: 1 }];
    fireEvent.click(look);

    await waitFor(() => expect(client.queries.at(-1)).toEqual({ ...firstPage, search: "harbour", status: "archived" }));
    expect(await screen.findByText("Harbour visitors 2031")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Archived 1" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows no Archived chip while nothing is archived, and the list when all surveys are archived", async () => {
    renderList();
    await screen.findByText("Employee pulse Q4");
    expect(screen.queryByRole("button", { name: /^Archived/ })).toBeNull();
    cleanup();

    const client = new FakeSurveys();
    client.pages = [{ ...empty, counts: { ...empty.counts, archived: 2 } }];
    renderList({ client });

    expect(await screen.findByRole("button", { name: "Archived 2" })).toBeTruthy();
    expect(screen.queryByText("No surveys yet")).toBeNull();
  });

  it("searches the titles", async () => {
    const { client } = renderList();
    await screen.findByText("Employee pulse Q4");

    fireEvent.change(screen.getByRole("searchbox", { name: "Search surveys" }), { target: { value: "vienna" } });

    await waitFor(() => expect(client.queries.at(-1)).toEqual({ ...firstPage, search: "vienna" }));
  });

  it("pages with numbers, 50 to a page, and keeps the page in the address (W13 A)", async () => {
    const client = new FakeSurveys();
    client.pages = [{ ...fourSurveys, total: 120 }];
    const { onAddress } = renderList({ client });
    await screen.findByText("1–50 of 120");

    fireEvent.click(screen.getByRole("button", { name: "Page 3" }));

    await waitFor(() => expect(client.queries.at(-1)).toEqual({ ...firstPage, offset: 100 }));
    expect(onAddress).toHaveBeenLastCalledWith("?page=3");
    expect(await screen.findByText("101–120 of 120")).toBeTruthy();
  });

  it("sorts by a column on the server and starts again on page 1", async () => {
    const client = new FakeSurveys();
    client.pages = [{ ...fourSurveys, total: 120 }];
    const { onAddress } = renderList({ client, address: "?page=2" });
    await screen.findByText("51–100 of 120");

    fireEvent.click(within(screen.getByRole("columnheader", { name: "Title" })).getByRole("button"));

    await waitFor(() => expect(client.queries.at(-1)).toEqual({ ...firstPage, sort: "title" }));
    expect(onAddress).toHaveBeenLastCalledWith("?sort=title");
    expect(screen.getByRole("columnheader", { name: "Changed" }).getAttribute("aria-sort")).toBeNull();
  });

  it("opens on the page, sort and size in the address", async () => {
    const client = new FakeSurveys();
    renderList({ client, address: "?page=3&sort=-responses&size=25" });

    await waitFor(() => expect(client.queries.at(-1)).toEqual({ search: "", sort: "-responses", offset: 50, limit: 25 }));
    expect(screen.getByRole("columnheader", { name: "Responses" }).getAttribute("aria-sort")).toBe("descending");
  });

  it("remembers the page size on this device", async () => {
    const client = new FakeSurveys();
    client.pages = [{ ...fourSurveys, total: 120 }];
    const { storage, onAddress } = renderList({ client });
    await screen.findByText("1–50 of 120");

    fireEvent.click(screen.getByRole("button", { name: /^Rows per page/ }));
    fireEvent.click(screen.getByRole("option", { name: "100 per page" }));

    await waitFor(() => expect(client.queries.at(-1)).toEqual({ ...firstPage, limit: 100 }));
    expect(storage.get("askwerk.grid.surveys.size")).toBe("100");
    expect(onAddress).toHaveBeenLastCalledWith("?size=100");
    cleanup();
    const again = new FakeSurveys();
    renderList({ client: again, storage });
    await waitFor(() => expect(again.queries.at(-1)).toEqual({ ...firstPage, limit: 100 }));
  });

  it("says when no survey matches, with a way to clear the search (W13 E)", async () => {
    const client = new FakeSurveys();
    client.pages = [fourSurveys, { ...fourSurveys, items: [], total: 0 }, fourSurveys];
    renderList({ client });
    await screen.findByText("Employee pulse Q4");

    fireEvent.change(screen.getByRole("searchbox", { name: "Search surveys" }), { target: { value: "pulse 2025" } });
    expect(await screen.findByText("No survey matches “pulse 2025”.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));

    expect((screen.getByRole("searchbox", { name: "Search surveys" }) as HTMLInputElement).value).toBe("");
    await waitFor(() => expect(client.queries.at(-1)).toEqual(firstPage));
  });

  it("says when the list did not load, and tries again", async () => {
    const client = new FakeSurveys();
    client.failures = 1;
    renderList({ client });

    expect((await screen.findByRole("alert")).textContent).toContain("Not loaded. The server did not answer.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Employee pulse Q4")).toBeTruthy();
  });

  it("has no axe violations with the grid", async () => {
    const { container } = renderList();
    await screen.findByText("Employee pulse Q4");

    await expectNoAxeViolations(container);
  });

  it("invites editors to create the first survey", async () => {
    const client = new FakeSurveys();
    client.pages = [empty];
    renderList({ client });

    expect(await screen.findByRole("heading", { name: "No surveys yet" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create the first survey" })).toBeTruthy();
  });

  it("tells analysts and viewers who can create one", async () => {
    const client = new FakeSurveys();
    client.pages = [empty];
    renderList({ client, me: viewer });

    expect(await screen.findByText("No surveys yet. Editors and admins of Acme GmbH can create one.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /survey/ })).toBeNull();
  });

  it("creates a survey with title and languages, then opens it", async () => {
    const { client, onOpen } = renderList({ locale: "de" });
    await screen.findByText("Employee pulse Q4");

    fireEvent.click(screen.getByRole("button", { name: "Neue Umfrage" }));
    const dialog = screen.getByRole("dialog", { name: "Neue Umfrage" });
    fireEvent.change(within(dialog).getByLabelText("Titel (intern, nicht für Teilnehmende)"), { target: { value: "Kundenzufriedenheit 2026" } });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Englisch" }));
    choose(within(dialog), "Standardsprache", "Englisch");
    fireEvent.click(within(dialog).getByRole("button", { name: "Anlegen" }));

    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("s9"));
    expect(client.created).toEqual([{ title: "Kundenzufriedenheit 2026", languages: ["de", "en"], defaultLanguage: "en" }]);
  });

  it("takes back 'Choose at least one language.' as soon as a language is ticked again (AWK-99)", async () => {
    renderList();
    await screen.findByText("Employee pulse Q4");

    fireEvent.click(screen.getByRole("button", { name: "New survey" }));
    const dialog = within(screen.getByRole("dialog", { name: "New survey" }));
    fireEvent.click(dialog.getByRole("checkbox", { name: "English" }));
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));
    const shown = dialog.queryByText("Choose at least one language.");
    fireEvent.click(dialog.getByRole("checkbox", { name: "German" }));

    expect(shown).toBeTruthy();
    expect(dialog.queryByText("Choose at least one language.")).toBeNull();
  });

  it("asks for a title", async () => {

    const client = new FakeSurveys();
    client.createAnswer = new ApiError(400, "t", "failed", { errors: { title: ["title-required"] } });
    renderList({ client });
    await screen.findByText("Employee pulse Q4");

    fireEvent.click(screen.getByRole("button", { name: "New survey" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "New survey" })).getByRole("button", { name: "Create" }));

    expect(await screen.findByText("Enter a title.")).toBeTruthy();
  });

  it("starts a survey from one of Askwerk's templates, which brings its languages", async () => {
    const { client, onOpen } = renderList();
    await screen.findByText("Employee pulse Q4");

    fireEvent.click(screen.getByRole("button", { name: "New survey" }));
    const dialog = within(screen.getByRole("dialog", { name: "New survey" }));
    fireEvent.click(dialog.getByRole("radio", { name: "Start from a kit" }));
    const templates = within(await dialog.findByRole("radiogroup", { name: "Kit" }));
    expect(templates.getAllByRole("radio").map((radio) => radio.closest("label")?.textContent)).toEqual([
      "Customer satisfaction20 questions · DE EN",
      "NPS, short3 questions · DE EN",
      "Acme check-in14 questions · DE",
    ]);
    fireEvent.click(templates.getByRole("radio", { name: /NPS, short/ }));
    expect(dialog.queryByRole("group", { name: "Languages" })).toBeNull();
    fireEvent.change(dialog.getByLabelText("Title (internal, not shown to respondents)"), { target: { value: "NPS Q4" } });
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));

    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("s9"));
    expect(client.created).toEqual([{ title: "NPS Q4", languages: [], defaultLanguage: "", templateId: "askwerk:nps-short" }]);
  });

  it("has no accessibility violations with the templates shown", async () => {
    const { container } = renderList();
    await screen.findByText("Employee pulse Q4");
    fireEvent.click(screen.getByRole("button", { name: "New survey" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "New survey" })).getByRole("radio", { name: "Start from a kit" }));
    await screen.findByRole("radiogroup", { name: "Kit" });

    await expectNoAxeViolations(container);
  });

  it("does not offer New survey to viewers", async () => {
    renderList({ me: viewer });
    await screen.findByText("Employee pulse Q4");

    expect(screen.queryByRole("button", { name: "New survey" })).toBeNull();
  });

  it("has no accessibility violations", async () => {
    const { container } = renderList();
    await screen.findByText("Employee pulse Q4");

    await expectNoAxeViolations(container);
  });
});

describe("Surveys as List or Cards (W32)", () => {
  it("switches to Cards, drawing each survey's front page, and remembers the choice for the person", async () => {
    const client = new FakeSurveys();
    const storage = new MemoryStorage();
    const { onOpen, container } = renderList({ client, storage });
    await screen.findByRole("link", { name: "Customer satisfaction 2026" });

    fireEvent.click(screen.getByRole("button", { name: "▦ Cards" }));

    const cards = within(await screen.findByRole("list", { name: "Surveys" }));
    expect(screen.getByRole("list", { name: "Surveys" }).children).toHaveLength(4);
    expect(client.queries.at(-1)?.cards).toBe(true);
    expect(cards.getByText("Welcome to Customer satisfaction 2026")).toBeTruthy();
    expect(cards.getByText("Published · v3")).toBeTruthy();
    // What it is and asks, how answering goes, and its facts (W32 card A).
    const first = within(screen.getByRole("list", { name: "Surveys" }).children[0] as HTMLElement);
    expect(first.getByText("12 questions")).toBeTruthy();
    expect(first.getByText("How satisfied are you?")).toBeTruthy();
    expect(first.getByText("+ 11 more · 5 choices · 4 ratings · 3 texts")).toBeTruthy();
    expect(first.getByText("81 % complete · last 2 hours ago")).toBeTruthy();
    expect(first.getByText("Published 2 Oct")).toBeTruthy();
    expect(first.getByText("/s/s1code")).toBeTruthy();
    // The strip names the look; no internal-name kicker and no Results link (W32).
    expect(first.getByText("Werkstatt")).toBeTruthy();
    expect(first.queryByText("Customer satisfaction 2026")).toBeNull();
    expect(first.queryByRole("button", { name: "Results" })).toBeNull();
    // A draft card says how answers come.
    const draft = within(screen.getByRole("list", { name: "Surveys" }).children[1] as HTMLElement);
    expect(draft.getByText("No answers yet · publish to collect")).toBeTruthy();
    expect(storage.values.get(`askwerk.view.surveys.${anna.id}`)).toBe("cards");
    await expectNoAxeViolations(container);
    fireEvent.click(cards.getByRole("button", { name: "Open Employee pulse Q4" }));
    expect(onOpen).toHaveBeenCalledWith("s2");

    cleanup();
    renderList({ client, storage });
    expect(await screen.findByRole("list", { name: "Surveys" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "▦ Cards" }).getAttribute("aria-pressed")).toBe("true");
  });
});

describe("Cards show the key result (W38)", () => {
  it("shows each survey's key result, steps through several, and remembers the choice", async () => {
    const storage = new MemoryStorage();
    const { container } = renderList({ storage });
    await screen.findByRole("link", { name: "Customer satisfaction 2026" });
    fireEvent.click(screen.getByRole("button", { name: "▦ Cards" }));
    await screen.findByRole("list", { name: "Surveys" });

    fireEvent.click(screen.getByRole("button", { name: "Key result" }));

    const first = within(screen.getByRole("list", { name: "Surveys" }).children[0] as HTMLElement);
    expect(first.getByText("Would you recommend us?")).toBeTruthy();
    expect(first.getByText("+34")).toBeTruthy();
    // Everyone answered it: responses and the share complete (W38).
    expect(first.getByText("248 responses · 81 % complete")).toBeTruthy();
    fireEvent.click(first.getByRole("button", { name: "Next key question" }));
    expect(first.getByText("How satisfied are you?")).toBeTruthy();
    expect(first.getByText("of 5")).toBeTruthy();
    expect(first.getByText("198 answers")).toBeTruthy();
    expect(storage.values.get(`askwerk.view.surveys-show.${anna.id}`)).toBe("key");
    // A draft says what will show.
    const draft = within(screen.getByRole("list", { name: "Surveys" }).children[1] as HTMLElement);
    expect(draft.getByText("Not published yet. Once answers come in, the result shows here.")).toBeTruthy();
    await expectNoAxeViolations(container);
  });
});

// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type BridgeItem, type BridgeMappingDetail, type BridgeMappingItem, type BridgeMappingRequest, type BridgePreview, type BridgeRecipe, type BridgeSettings, type BridgesClient, type ConnectionsClient, type SurveyList } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ConnectionsPage } from "./ConnectionsPage";
import { FailureProvider } from "../shell/failure";
import { diffLines, guessSource, readRecipeFile, starter, stepLines } from "./bridgeSteps";

afterEach(cleanup);

const headOffice: BridgeItem = {
  id: "b1",
  name: "Head office",
  version: "0.1.0",
  lastSeenAt: "2026-11-27T08:59:40Z",
  running: true,
  reportedAt: "2026-11-27T08:59:40Z",
  customSql: false,
  folders: [{ name: "drop", kind: "folder", reachable: true, error: null }],
  connections: [
    {
      name: "crm",
      provider: "sqlserver",
      version: "16.0",
      reachable: true,
      error: null,
      tables: [
        {
          name: "dbo.answer",
          columns: [
            { name: "id", type: "number", required: false, generated: true },
            { name: "response_id", type: "text", required: true, generated: false },
            { name: "person_nr", type: "text", required: false, generated: false },
            { name: "question", type: "text", required: true, generated: false },
            { name: "value", type: "text", required: false, generated: false },
            { name: "source", type: "text", required: true, generated: false },
          ],
        },
        { name: "dbo.person", columns: [{ name: "id", type: "number", required: false, generated: true }, { name: "number", type: "text", required: true, generated: false }] },
        {
          name: "dbo.contact",
          columns: [
            { name: "id", type: "number", required: false, generated: true },
            { name: "person_id", type: "number", required: true, generated: false },
            { name: "type", type: "number", required: true, generated: false },
          ],
        },
        {
          name: "dbo.contacts",
          columns: [
            { name: "person_no", type: "text", required: false, generated: false },
            { name: "first_name", type: "text", required: false, generated: false },
            { name: "last_name", type: "text", required: false, generated: false },
            { name: "list_no", type: "number", required: true, generated: false },
            { name: "contact_no", type: "number", required: false, generated: false },
          ],
        },
      ],
    },
  ],
};

const settingsOne = (from = "answer.value"): BridgeSettings => ({ recipe: "one-table", onChange: "replace", steps: [{ kind: "each-answer", name: "answers", table: "dbo.answer", columns: [{ column: "response_id", from: "response.id" }, { column: "value", from }] }] });

const peopleRuns: BridgeMappingDetail["runs"] = [
  { at: "2026-12-09T14:05:00Z", status: "warning", test: false, written: 412, failed: 1, message: "413 rows match: 410 invited, 2 updated, 1 refused.", version: 1, people: { matched: 413, invited: 410, updated: 2, refused: [{ row: 17, code: "external-id-required" }], sample: null } },
  {
    at: "2026-12-09T14:01:00Z",
    status: "ok",
    test: true,
    written: 0,
    failed: 0,
    message: "Test: 412 rows match.",
    version: 1,
    people: {
      matched: 412,
      invited: 410,
      updated: 2,
      refused: [],
      sample: [
        { externalId: "100482", firstName: "Anna", lastName: "Berger", email: null, fields: { contact_no: "880112" } },
        { externalId: "100517", firstName: "Josef", lastName: "Huber", email: null, fields: { contact_no: "880113" } },
      ],
    },
  },
];

class FakeBridges implements BridgesClient {
  bridges: BridgeItem[] = [headOffice];
  mappings: BridgeMappingItem[] = [];
  paired: [string, string][] = [];
  created: BridgeMappingRequest[] = [];
  previews: BridgeSettings[] = [];
  recipesKept: BridgeRecipe[] = [];
  tests = 0;
  replays = 0;
  runs = 0;
  restored: number[] = [];

  list = () => Promise.resolve({ bridges: this.bridges, mappings: this.mappings });
  pair = (code: string, name: string) => {
    this.paired.push([code, name]);
    const bridge = { ...headOffice, id: "b2", name, reportedAt: null, connections: [], folders: [], lastSeenAt: null, running: false };
    this.bridges = [...this.bridges, bridge];

    return Promise.resolve(bridge);
  };
  rename = (_id: string, name: string) => Promise.resolve({ ...headOffice, name });
  remove = () => Promise.resolve();
  mapping = (id: string): Promise<BridgeMappingDetail> =>
    Promise.resolve({
      mapping: this.mappings.find((mapping) => mapping.id === id)!,
      runs: this.mappings.find((mapping) => mapping.id === id)?.settings.recipe === "people" ? peopleRuns : [{ at: "2026-11-27T09:00:00Z", status: "warning", test: false, written: 1, failed: 1, message: "1 response written, 1 skipped.", version: 2 }],
      writes: [
        { responseId: "r1", surveyId: "s1", surveyTitle: "Spring donor survey", name: "Erika Muster", externalId: "100200", email: null, completedAt: "2026-11-27T09:00:00Z", status: "written", message: null, rows: 5, version: 2, at: "2026-11-27T09:00:00Z" },
        { responseId: "r2", surveyId: "s1", surveyTitle: "Spring donor survey", name: null, externalId: "999999", email: null, completedAt: "2026-11-27T08:52:00Z", status: "skipped", message: "no row in dbo.person with number 999999", rows: 0, version: 2, at: "2026-11-27T09:00:00Z" },
      ],
      stats: { writtenToday: 128, waiting: 0, skipped: 1, failed: 0, lastRunAt: "2026-11-27T09:01:00Z" },
      versions: [
        { number: 2, name: "Answers", connection: "crm", settings: settingsOne("answer.label"), surveyIds: ["s1"], note: "", savedBy: "Anna Berger", savedAt: "2026-11-27T09:00:00Z" },
        { number: 1, name: "Answers", connection: "crm", settings: settingsOne(), surveyIds: ["s1"], note: "from the recipe One table, one row per answer", savedBy: "Anna Berger", savedAt: "2026-11-26T09:00:00Z" },
      ],
    });
  createMapping = (request: BridgeMappingRequest) => {
    this.created.push(request);
    const mapping: BridgeMappingItem = { id: "m1", bridgeId: request.bridgeId, name: request.name, connection: request.connection, settings: request.settings, surveys: [{ id: "s1", title: "Spring donor survey" }], paused: false, testWaiting: false, lastRunAt: null, lastStatus: null, lastMessage: null, version: 2, replayWaiting: false, runWaiting: false };
    this.mappings = [mapping];

    return Promise.resolve(mapping);
  };
  changeMapping = (_id: string, request: BridgeMappingRequest) => this.createMapping(request);
  restoreVersion = (_id: string, number: number) => {
    this.restored.push(number);

    return Promise.resolve(this.mappings[0]!);
  };
  pauseMapping = (_id: string, paused: boolean) => Promise.resolve({ ...this.mappings[0]!, paused });
  testMapping = () => {
    this.tests++;

    return Promise.resolve();
  };
  replayMapping = () => {
    this.replays++;

    return Promise.resolve();
  };
  runMapping = () => {
    this.runs++;

    return Promise.resolve();
  };
  removeMapping = () => Promise.resolve();
  preview = ({ settings }: { settings: BridgeSettings }) => {
    this.previews.push(settings);
    const step = settings.steps[0]!;
    const mapped = step.columns ?? [];
    const preview: BridgePreview = {
      response: { id: "0199f1c2-0000-7000-8000-0000000000aa", externalId: "100200", email: null, completedAt: "2026-11-27T08:00:00Z" },
      completed: 2,
      tables: step.table ? [{ step: step.name, kind: "insert", table: step.table, columns: mapped.map((column) => column.column), rows: [mapped.map((column) => (column.from === "answer.question" ? "SAT" : column.from === "answer.value" ? "9" : column.from === "participant.externalId" ? "100200" : "x"))] }] : [],
      problems: step.table === "dbo.answer" && !mapped.some((column) => column.column === "source") ? [{ field: "answers.source", code: "column-required" }] : [],
      unmapped: { answers: ["NEW_1"] },
      questions: ["SAT", "NEW_1"],
      fields: ["client", "contact"],
    };

    return Promise.resolve(preview);
  };
  recipes = () => Promise.resolve(this.recipesKept);
  createRecipe = (name: string, settings: BridgeSettings) => {
    const recipe = { id: `r${this.recipesKept.length + 1}`, name, settings, createdAt: "2026-11-30T09:00:00Z" };
    this.recipesKept = [recipe, ...this.recipesKept];

    return Promise.resolve(recipe);
  };
  removeRecipe = () => Promise.resolve();
}

const connections = { list: () => Promise.resolve([]) } as unknown as ConnectionsClient;
const surveys = { list: () => Promise.resolve({ items: [{ id: "s1", title: "Spring donor survey" }] } as unknown as SurveyList) };

function show(bridges = new FakeBridges(), saved: [string, string][] = []) {
  render(
    <FailureProvider locale="en">
      <ConnectionsPage
        client={connections}
        bridges={bridges}
        surveys={surveys}
        initialTab="bridges"
        locale="en"
        onNavigate={() => undefined}
        writeClipboard={() => Promise.resolve()}
        now={() => new Date("2026-11-27T09:00:00Z")}
        saveFile={(name, text) => saved.push([name, text])}
      />
    </FailureProvider>,
  );

  return bridges;
}

async function newMapping(recipe: string) {
  await screen.findByRole("table", { name: "Bridges" });
  fireEvent.click(screen.getByRole("button", { name: "Open: Head office" }));
  expect(await screen.findByText("password kept on the bridge")).toBeTruthy();
  expect(screen.getByText(/drop · folder/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "+ New mapping" }));
  fireEvent.click(await screen.findByText(recipe, { selector: "b" }));
  fireEvent.click(screen.getByRole("button", { name: `Start with ${recipe}` }));
}

describe("Connections → Bridges (W50, W51)", () => {
  it("lists bridges with what they reach and whether they run", async () => {
    show();

    const list = await screen.findByRole("table", { name: "Bridges" });
    const row = within(list).getByRole("row", { name: /Head office/ });

    expect(within(row).getByText("v0.1.0 · seen 20 seconds ago")).toBeTruthy();
    expect(within(row).getByText(/SQL Server · 4 tables/)).toBeTruthy();
    expect(within(row).getByText("Running")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Bridges", selected: true })).toBeTruthy();
    await expectNoAxeViolations(document.body);
  });

  it("pairs with the code in three boxes; a pasted code fills them all", async () => {
    const bridges = show();
    await screen.findByRole("table", { name: "Bridges" });

    fireEvent.click(screen.getByRole("button", { name: "Pair a bridge" }));
    const form = await screen.findByRole("form", { name: "Pair a bridge" });
    fireEvent.change(within(form).getByRole("textbox", { name: "Code, part 1" }), { target: { value: "k7q-4wx-9p" } });
    fireEvent.change(within(form).getByRole("textbox", { name: "Name" }), { target: { value: "Branch" } });

    expect((within(form).getByRole("textbox", { name: "Code, part 2" }) as HTMLInputElement).value).toBe("4WX");
    fireEvent.click(within(form).getByRole("button", { name: "Pair" }));

    await waitFor(() => expect(bridges.paired).toEqual([["K7Q-4WX-9P", "Branch"]]));
    expect(await screen.findByText(/Waiting for the bridge to report/)).toBeTruthy();
  });

  it("says in a toast why a bridge was not paired, in the page's own words (W71)", async () => {
    const bridges = new FakeBridges();
    bridges.pair = () => Promise.reject(new ApiError(409, "0af7651916cd43dd8448eb211c80319c", "msg", { code: "bridges-too-many" }));
    show(bridges);
    await screen.findByRole("table", { name: "Bridges" });

    fireEvent.click(screen.getByRole("button", { name: "Pair a bridge" }));
    const form = await screen.findByRole("form", { name: "Pair a bridge" });
    fireEvent.change(within(form).getByRole("textbox", { name: "Code, part 1" }), { target: { value: "k7q-4wx-9p" } });
    fireEvent.change(within(form).getByRole("textbox", { name: "Name" }), { target: { value: "Branch" } });
    fireEvent.click(within(form).getByRole("button", { name: "Pair" }));

    const toast = within(await screen.findByRole("alert"));
    expect(toast.getByText("The bridge was not paired")).toBeTruthy();
    expect(toast.getByText("An organisation can have at most 10 bridges.")).toBeTruthy();
    expect(toast.getByText("0AF76519")).toBeTruthy();
    // The form stays as it was, to try again.
    expect((within(form).getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Branch");
  });

  it("starts from a recipe, guesses columns, flags a required one, adds a step and saves version 1", async () => {
    const bridges = show();
    await newMapping("One table, one row per answer");

    // The table was picked by its name, the columns guessed; the survey comes next.
    fireEvent.click(await screen.findByRole("button", { name: "Surveys Add a survey" }));
    fireEvent.click(await screen.findByRole("option", { name: "Spring donor survey" }));
    const step = screen.getByRole("region", { name: "1 For each answer: answers" });
    expect((within(step).getByRole("combobox", { name: "Table" }) as HTMLSelectElement).value).toBe("dbo.answer");
    expect((within(step).getByRole("combobox", { name: /response_id/ }) as HTMLSelectElement).value).toBe("response.id");
    expect((within(step).getByRole("combobox", { name: /person_nr/ }) as HTMLSelectElement).value).toBe("participant.externalId");
    expect(within(step).queryByRole("combobox", { name: /^id/ })).toBeNull();
    expect(await within(step).findByText("source is required: choose where its value comes from.")).toBeTruthy();
    expect(within(step).getByText("1 to fix")).toBeTruthy();

    fireEvent.change(within(step).getByRole("combobox", { name: /source/ }), { target: { value: "fixed" } });
    fireEvent.change(within(step).getByRole("textbox", { name: "source: Text" }), { target: { value: "askwerk" } });
    const preview = await screen.findByRole("region", { name: "Preview with 100200" });
    await waitFor(() => expect(within(preview).getAllByText("SAT").length).toBeGreaterThan(0));
    expect(within(preview).getByText(/1 questions are not mapped yet \(NEW_1\)/)).toBeTruthy();
    await waitFor(() => expect(within(step).getByText("1 not mapped")).toBeTruthy());

    // The person's fields (AWK-110): a second key a lead system sent with them is a value, too.
    const person = within(step).getByRole("combobox", { name: /person_nr/ });
    expect(within(person).getByRole("group", { name: "The person's fields" })).toBeTruthy();
    fireEvent.change(person, { target: { value: "field:contact" } });
    expect((person as HTMLSelectElement).selectedOptions[0]!.textContent).toBe("Field · contact");

    // A Translate step, from the vocabulary; later steps see its value.
    fireEvent.click(screen.getByRole("button", { name: "+ Add step" }));
    fireEvent.click(screen.getByRole("button", { name: /^Translate/ }));
    expect(screen.getByRole("region", { name: "2 Translate: values" })).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Line 1: from" }) as HTMLInputElement).value).toBe("Ja");

    fireEvent.click(screen.getByRole("button", { name: "Save version 1" }));
    await waitFor(() => expect(bridges.created).toHaveLength(1));
    const saved = bridges.created[0]!;
    expect(saved.settings.steps[0]!.columns).toContainEqual({ column: "source", from: "fixed", text: "askwerk" });
    expect(saved.settings.steps[1]).toMatchObject({ kind: "translate", name: "values", of: "answer.label" });
    expect(saved.surveyIds).toEqual(["s1"]);
    expect(saved.note).toBe("from the recipe One table, one row per answer");
  });

  it("shows each response's fate, writes the skipped again, and goes back to a version", async () => {
    const bridges = new FakeBridges();
    await bridges.createMapping({ bridgeId: "b1", name: "Answers", connection: "crm", settings: settingsOne(), surveyIds: ["s1"] });
    const saved: [string, string][] = [];
    show(bridges, saved);
    await screen.findByRole("table", { name: "Bridges" });
    fireEvent.click(screen.getByRole("button", { name: "Open: Head office" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open: Answers" }));

    const page = await screen.findByRole("region", { name: "Answers" });
    const responses = await within(page).findByRole("table", { name: "Responses" });
    expect(within(responses).getByText("Erika Muster")).toBeTruthy();
    expect(within(responses).getByText("no row in dbo.person with number 999999")).toBeTruthy();
    expect(within(responses).getByText("External ID 999999")).toBeTruthy();
    expect(within(page).getByText("128")).toBeTruthy();

    fireEvent.click(within(page).getByRole("button", { name: "Write the 1 skipped and failed again" }));
    await waitFor(() => expect(bridges.replays).toBe(1));

    fireEvent.click(within(page).getByRole("tab", { name: "Versions" }));
    expect(within(page).getByText("compared with v1")).toBeTruthy();
    expect(within(page).getByText(/\+ step 1 · answers \(each-answer\) · value ← answer.label/)).toBeTruthy();
    expect(within(page).getByText(/− step 1 · answers \(each-answer\) · value ← answer.value/)).toBeTruthy();
    fireEvent.click(within(page).getByRole("button", { name: "Go back" }));
    const dialog = await screen.findByRole("dialog", { name: "Go back to version 1?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Go back" }));
    await waitFor(() => expect(bridges.restored).toEqual([1]));

    fireEvent.click(within(page).getByRole("button", { name: "Export as a file" }));
    expect(saved[0]![0]).toBe("answers.askwerk-recipe.json");
    expect(readRecipeFile(saved[0]![1])?.settings.recipe).toBe("own");
  });

  it("starts CRM style: the person's key flows into the contact", () => {
    const settings = starter("crm", headOffice.connections[0]!.tables, headOffice.folders);

    expect(settings.steps.map((step) => `${step.kind}:${step.name}`)).toEqual(["find:person", "create:contact", "create:head", "each-answer:rows"]);
    expect(settings.steps[0]).toMatchObject({ table: "dbo.person", where: [{ column: "number", from: "participant.externalId" }], missing: "skip", key: "id" });
    expect(settings.steps[1]!.columns).toContainEqual({ column: "person_id", from: "step:person.id" });
    expect(settings.steps[1]!.key).toBe("id");
  });

  it("guesses sources from usual column names, and diffs versions line by line", () => {
    const earlier = [{ kind: "create" as const, name: "head", key: "id" }];

    expect(guessSource("head_id", { answers: true, earlier })).toBe("step:head.id");
    expect(guessSource("ResponseId", { answers: false, earlier: [] })).toBe("response.id");
    expect(guessSource("spender_nr", { answers: false, earlier: [] })).toBe("participant.externalId");
    expect(guessSource("completed_on", { answers: false, earlier: [] })).toBe("response.completedAt");
    expect(guessSource("question_text", { answers: true, earlier: [] })).toBe("answer.questionText");
    expect(guessSource("free_text", { answers: true, earlier: [] })).toBe("answer.text");
    expect(guessSource("sat", { answers: false, earlier: [], questions: ["SAT"] })).toBe("question:SAT");
    expect(guessSource("value", { answers: false, earlier: [] })).toBe("");

    const changes = diffLines(stepLines(settingsOne()), stepLines(settingsOne("answer.label"))).filter((line) => line.kind !== "same");
    expect(changes.map((line) => line.kind)).toEqual(["removed", "added"]);
  });

  it("fetches people from a table into one survey (W62): conditions, who is who, fields, Run now", async () => {
    const bridges = show();
    await screen.findByRole("table", { name: "Bridges" });
    fireEvent.click(screen.getByRole("button", { name: "Open: Head office" }));
    expect(await screen.findByRole("heading", { name: "Whom it fetches" })).toBeTruthy();
    expect(screen.getByText("No one is fetched yet.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "+ Fetch people" }));

    const form = await screen.findByRole("form", { name: "Fetch people · Head office" });
    fireEvent.change(within(form).getByRole("textbox", { name: "Name" }), { target: { value: "Donor survey 2026 · contacts" } });
    fireEvent.change(within(form).getByRole("combobox", { name: "Table or view" }), { target: { value: "dbo.contacts" } });
    fireEvent.click(within(form).getByRole("button", { name: "+ Condition" }));
    fireEvent.change(within(form).getByRole("combobox", { name: "Column of condition 1" }), { target: { value: "list_no" } });
    fireEvent.change(within(form).getByRole("textbox", { name: "Values of condition 1" }), { target: { value: "4, 5" } });
    fireEvent.change(await within(form).findByRole("combobox", { name: "Survey" }), { target: { value: "s1" } });
    fireEvent.change(within(form).getByRole("combobox", { name: "External ID" }), { target: { value: "person_no" } });
    fireEvent.change(within(form).getByRole("combobox", { name: "First name" }), { target: { value: "first_name" } });
    fireEvent.change(within(form).getByRole("combobox", { name: "Last name" }), { target: { value: "last_name" } });
    fireEvent.click(within(form).getByRole("checkbox", { name: "contact_no" }));
    expect(within(form).getByRole("button", { name: "Links only (letter, print shop)", pressed: true })).toBeTruthy();
    expect(within(form).getByRole("button", { name: "Only with Run now", pressed: true })).toBeTruthy();
    expect(within(form).getByText(/add a Personal links file delivery for this survey/)).toBeTruthy();
    await expectNoAxeViolations(document.body);

    fireEvent.click(within(form).getByRole("button", { name: "Run now" }));
    await waitFor(() => expect(bridges.runs).toBe(1));
    expect(bridges.created[0]).toEqual({
      bridgeId: "b1",
      name: "Donor survey 2026 · contacts",
      connection: "crm",
      surveyIds: ["s1"],
      settings: {
        recipe: "people",
        onChange: "replace",
        steps: [],
        people: { table: "dbo.contacts", where: [{ column: "list_no", values: ["4", "5"] }], externalId: "person_no", firstName: "first_name", lastName: "last_name", email: null, language: null, token: null, fields: [{ column: "contact_no", name: "contact_no" }], send: false, schedule: "manual", at: null },
      },
    });

    // The mapping's page: the counts of a run, why a row was refused, and the test's first rows.
    const page = await screen.findByRole("region", { name: "Donor survey 2026 · contacts" });
    expect(within(page).getByText("410 invited · 2 updated · 1 refused")).toBeTruthy();
    expect(within(page).getByText("row 17: no External ID")).toBeTruthy();
    const sample = within(page).getByRole("table", { name: "First rows of the test" });
    expect(within(sample).getByRole("row", { name: "100482 Anna Berger — 880112" })).toBeTruthy();
    expect(within(sample).getByRole("columnheader", { name: "contact_no" })).toBeTruthy();
    fireEvent.click(within(page).getByRole("button", { name: "Run now" }));
    await waitFor(() => expect(bridges.runs).toBe(2));
  });

  it("asks once before fetching every row of a table", async () => {
    const bridges = show();
    await screen.findByRole("table", { name: "Bridges" });
    fireEvent.click(screen.getByRole("button", { name: "Open: Head office" }));
    fireEvent.click(await screen.findByRole("button", { name: "+ Fetch people" }));
    const form = await screen.findByRole("form", { name: "Fetch people · Head office" });
    fireEvent.change(within(form).getByRole("textbox", { name: "Name" }), { target: { value: "Everyone" } });
    fireEvent.change(within(form).getByRole("combobox", { name: "Table or view" }), { target: { value: "dbo.contacts" } });
    fireEvent.change(await within(form).findByRole("combobox", { name: "Survey" }), { target: { value: "s1" } });
    fireEvent.change(within(form).getByRole("combobox", { name: "External ID" }), { target: { value: "person_no" } });
    fireEvent.click(within(form).getByRole("button", { name: "Every day at" }));
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));

    const dialog = await screen.findByRole("dialog", { name: "Fetch every row?" });
    expect(bridges.created).toEqual([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Fetch every row" }));
    await waitFor(() => expect(bridges.created[0]?.settings.people).toMatchObject({ where: [], schedule: "daily", at: "06:00" }));
  });
});

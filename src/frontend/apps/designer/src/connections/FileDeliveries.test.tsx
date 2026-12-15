// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type ConnectionsClient, type FileDeliveriesClient, type FileDeliveryItem, type FileDeliveryRequest, type FileDeliveryRun, type ParticipantList, type PeopleTable, type SurveyList } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { ConnectionsPage } from "./ConnectionsPage";
import { FailureProvider } from "../shell/failure";

afterEach(cleanup);

// The shell's toasts (W71) around every page.
const Toasted = ({ children }: { children: ReactNode }) => <FailureProvider locale="en">{children}</FailureProvider>;

const daily: FileDeliveryItem = {
  id: "d1",
  name: "Answers to the fundraising office",
  kind: "answers",
  surveyId: "s1",
  surveyTitle: "Spring donor survey",
  format: "excel",
  layout: "wide",
  values: "labels",
  language: null,
  sendInvitations: false,
  target: "sftp",
  sftpHost: "sftp.acme.at",
  sftpPort: 22,
  sftpUser: "askwerk",
  sftpFolder: "/inbox",
  hasSecret: true,
  hostKey: "SHA256-first-key",
  emailTo: null,
  schedule: "daily",
  dailyAt: "06:00",
  paused: false,
  nextRunAt: "2026-11-28T05:00:00Z",
  lastRunAt: "2026-11-27T05:00:00Z",
  lastStatus: "ok",
  lastMessage: "128 answers in spring-donor-survey-20261127-060000.xlsx.",
  linksFile: null,
  linkColumns: [],
  separator: null,
  headingRow: true,
};

class FakeDeliveries implements FileDeliveriesClient {
  items: FileDeliveryItem[] = [daily];
  runs: FileDeliveryRun[] = [{ at: "2026-11-27T05:00:00Z", status: "ok", test: false, rows: 128, fileName: "spring.xlsx", message: "128 answers in spring.xlsx." }];
  created: FileDeliveryRequest[] = [];
  tests = 0;

  list = () => Promise.resolve(this.items);
  get = (id: string) => Promise.resolve({ delivery: this.items.find((item) => item.id === id)!, runs: this.runs });
  create = (request: FileDeliveryRequest) => {
    this.created.push(request);
    const item = { ...daily, id: "d2", name: request.name, kind: request.kind, target: request.target, schedule: request.schedule, dailyAt: request.dailyAt ?? null, hostKey: null, lastStatus: null, lastMessage: null };
    this.items = [item, ...this.items];

    return Promise.resolve(item);
  };
  change = (_id: string, request: FileDeliveryRequest) => Promise.resolve({ ...daily, name: request.name });
  test = () => {
    this.tests++;
    this.runs = [{ at: "2026-11-27T10:00:00Z", status: "ok", test: true, rows: 128, fileName: "spring.xlsx", message: "128 answers in spring.xlsx." }, ...this.runs];

    return Promise.resolve();
  };
  run = () => Promise.resolve();
  pause = (_id: string, paused: boolean) => Promise.resolve({ ...daily, paused });
  trustNewKey = () => Promise.resolve(daily);
  remove = () => Promise.resolve();
  uploaded: string[] = [];
  uploadList = (_id: string, file: File) => {
    this.uploaded.push(file.name);

    if (file.name.endsWith(".pdf")) {
      return Promise.reject(new ApiError(400, undefined, "file-type", { code: "file-type" } as never));
    }

    if (file.name === "while-paused.csv") {
      return Promise.reject(new ApiError(409, "0af7651916cd43dd8448eb211c80319c", "msg", { code: "paused" }));
    }

    this.runs = [{ at: "2026-12-14T16:40:00Z", status: "ok", test: false, rows: 2, fileName: file.name, message: "2 people from 1 list." }, ...this.runs];

    return Promise.resolve({ status: "ok" as const, people: 2, message: "2 people from 1 list." });
  };
}

const connections = { list: () => Promise.resolve([]) } as unknown as ConnectionsClient;
const surveys = { list: () => Promise.resolve({ items: [{ id: "s1", title: "Spring donor survey" }] } as unknown as SurveyList) };

const participants = { list: () => Promise.resolve({ items: [], total: 2, counts: {}, reminderAt: null, fieldKeys: ["client_no", "contact_no"] } as ParticipantList) };

function show(deliveries = new FakeDeliveries()) {
  render(<ConnectionsPage client={connections} fileDeliveries={deliveries} surveys={surveys} participants={participants} initialTab="files" locale="en" onNavigate={() => undefined} writeClipboard={() => Promise.resolve()} />, { wrapper: Toasted });

  return deliveries;
}

describe("Connections → File deliveries (W49, AWK-105)", () => {
  it("lists deliveries with what, where, when and the last run, beside the Systems tab", async () => {
    show();

    const list = await screen.findByRole("table", { name: "File deliveries" });

    expect(screen.getByRole("tab", { name: "File deliveries" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "Systems" })).toBeTruthy();
    expect(within(list).getByText("Answers · Spring donor survey · SFTP sftp.acme.at/inbox")).toBeTruthy();
    expect(within(list).getByText("Every day at 06:00")).toBeTruthy();
    expect(within(list).getByText("Delivered")).toBeTruthy();
    await expectNoAxeViolations(document.body);
  });

  it("creates an SFTP delivery: what, survey, format, where with a password, and when", async () => {
    const deliveries = show();
    fireEvent.click(await screen.findByRole("button", { name: "+ New file delivery" }));
    const form = within(screen.getByRole("form", { name: "New file delivery" }));

    fireEvent.click(form.getByText("Personal links"));
    fireEvent.click(form.getByRole("button", { name: /^Survey/ }));
    fireEvent.click(await screen.findByRole("option", { name: "Spring donor survey" }));
    fireEvent.change(form.getByLabelText("Server"), { target: { value: "sftp.acme.at" } });
    fireEvent.change(form.getByLabelText("User name"), { target: { value: "askwerk" } });
    fireEvent.change(form.getByLabelText("Folder"), { target: { value: "/print" } });
    fireEvent.change(form.getByLabelText(/^Password or private key/), { target: { value: "s3cret" } });
    fireEvent.click(form.getByRole("button", { name: "Soon after something new" }));
    fireEvent.click(form.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(deliveries.created).toHaveLength(1));
    expect(deliveries.created[0]).toMatchObject({ name: "Personal links · Spring donor survey", kind: "links", format: "csv", target: "sftp", sftpHost: "sftp.acme.at", sftpFolder: "/print", secret: "s3cret", schedule: "soon" });
    // Saved: the new delivery opens with its actions.
    expect(await screen.findByRole("button", { name: "Send a test file now" })).toBeTruthy();
  });

  it("sends personal links as a CSV with the columns chosen, ordered and named once (W63, AWK-111)", async () => {
    const deliveries = show();
    fireEvent.click(await screen.findByRole("button", { name: "+ New file delivery" }));
    const form = within(screen.getByRole("form", { name: "New file delivery" }));
    fireEvent.click(form.getByText("Personal links"));
    fireEvent.click(form.getByRole("button", { name: /^Survey/ }));
    fireEvent.click(await screen.findByRole("option", { name: "Spring donor survey" }));

    // A ZIP with QR codes, as before, until CSV is chosen.
    expect(form.getByRole("button", { name: "ZIP with QR codes" }).getAttribute("aria-pressed")).toBe("true");
    expect(form.queryByRole("table", { name: "Columns" })).toBeNull();
    fireEvent.click(form.getByRole("button", { name: "CSV" }));
    const columns = within(form.getByRole("table", { name: "Columns" }));

    // The ZIP list's columns are ticked; the person's fields are offered too.
    expect(columns.getByRole("checkbox", { name: "External ID" })).toHaveProperty("checked", true);
    expect(columns.getByRole("checkbox", { name: "Link" })).toHaveProperty("checked", true);
    expect(columns.getByRole("checkbox", { name: "Token" })).toHaveProperty("checked", false);
    fireEvent.click(columns.getByRole("checkbox", { name: "Name" }));
    fireEvent.click(columns.getByRole("checkbox", { name: "Email" }));
    fireEvent.click(await columns.findByRole("checkbox", { name: "Field · contact_no" }));
    fireEvent.click(columns.getByRole("checkbox", { name: "Token" }));
    fireEvent.change(columns.getByRole("textbox", { name: "Heading of External ID" }), { target: { value: "person_no" } });
    fireEvent.change(columns.getByRole("textbox", { name: "Heading of Token" }), { target: { value: "access_code" } });
    // Field · contact_no moves up before Link.
    fireEvent.click(columns.getByRole("button", { name: "Move up: Field · contact_no" }));
    fireEvent.click(form.getByRole("button", { name: "Email" }));
    fireEvent.change(form.getByLabelText("Email address"), { target: { value: "print@acme.at" } });
    fireEvent.click(form.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(deliveries.created).toHaveLength(1));
    expect(deliveries.created[0]).toMatchObject({
      kind: "links",
      linksFile: "csv",
      separator: ";",
      headingRow: true,
      target: "email",
      linkColumns: [
        { source: "externalId", heading: "person_no" },
        { source: "field:contact_no", heading: "contact_no" },
        { source: "link", heading: "link" },
        { source: "token", heading: "access_code" },
      ],
    });
    await expectNoAxeViolations(document.body);
  });

  it("fetches people with columns set by hand from a sample file; only what differs from the guess is kept (W69, AWK-127)", async () => {
    const deliveries = new FakeDeliveries();
    const sample: PeopleTable = {
      fileName: "people.csv",
      columns: ["briefanrede", "firstname", "personnr", "kdnr", "Telefon"],
      guesses: ["field", "firstName", "externalId", "field", "field"],
      rows: [["Sehr geehrte Frau Müller", "Jördis", "4711", "1", "01 234"]],
    };
    const read: File[] = [];
    const withTable = { ...participants, table: (_survey: string, file: File | string) => (read.push(file as File), Promise.resolve(sample)) };
    render(<ConnectionsPage client={connections} fileDeliveries={deliveries} surveys={surveys} participants={withTable} initialTab="files" locale="en" onNavigate={() => undefined} writeClipboard={() => Promise.resolve()} />, { wrapper: Toasted });
    fireEvent.click(await screen.findByRole("button", { name: "+ New file delivery" }));
    const form = within(screen.getByRole("form", { name: "New file delivery" }));
    fireEvent.click(form.getByText("Fetch people"));
    fireEvent.click(form.getByRole("button", { name: /^Survey/ }));
    fireEvent.click(await screen.findByRole("option", { name: "Spring donor survey" }));

    expect(form.getByText(/Lists come from the SFTP folder, or you upload them/)).toBeTruthy();
    fireEvent.change(form.getByLabelText("Show the columns of a sample file…"), { target: { files: [new File(["x"], "people.csv")] } });
    const columns = within(await form.findByRole("table", { name: "Columns" }));
    expect(read).toHaveLength(1);
    expect(form.getByText("people.csv · 1 people")).toBeTruthy();
    expect(columns.getByText("Jördis")).toBeTruthy();
    expect(columns.getByRole("combobox", { name: "Read personnr as" })).toHaveProperty("value", "externalId");
    expect(document.querySelectorAll(".fd-badge")).toHaveLength(0);

    fireEvent.change(columns.getByRole("combobox", { name: "Read kdnr as" }), { target: { value: "customerId" } });
    fireEvent.change(columns.getByRole("textbox", { name: "Field name for briefanrede" }), { target: { value: "letter_salutation" } });
    fireEvent.change(columns.getByRole("combobox", { name: "Read Telefon as" }), { target: { value: "skip" } });
    // Back to the guess: not kept.
    fireEvent.change(columns.getByRole("combobox", { name: "Read firstname as" }), { target: { value: "name" } });
    fireEvent.change(columns.getByRole("combobox", { name: "Read firstname as" }), { target: { value: "firstName" } });
    expect(document.querySelectorAll(".fd-badge")).toHaveLength(3);
    await expectNoAxeViolations(document.body);

    fireEvent.change(form.getByLabelText("Server"), { target: { value: "sftp.acme.at" } });
    fireEvent.change(form.getByLabelText("User name"), { target: { value: "askwerk" } });
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(deliveries.created).toHaveLength(1));
    expect(deliveries.created[0]).toMatchObject({
      kind: "people",
      peopleColumns: [
        { header: "kdnr", role: "customerId" },
        { header: "briefanrede", role: "field", field: "letter_salutation" },
        { header: "Telefon", role: "skip" },
      ],
    });
  });

  it("takes lists by upload only: no server, no time, an upload button and the API address (W70, AWK-127)", async () => {
    const deliveries = new FakeDeliveries();
    const copied: string[] = [];
    render(<ConnectionsPage client={connections} fileDeliveries={deliveries} surveys={surveys} participants={participants} initialTab="files" locale="en" onNavigate={() => undefined} writeClipboard={(text) => (copied.push(text), Promise.resolve())} baseUrl="https://surveys.example.org" />, { wrapper: Toasted });
    fireEvent.click(await screen.findByRole("button", { name: "+ New file delivery" }));
    const form = within(screen.getByRole("form", { name: "New file delivery" }));
    fireEvent.click(form.getByText("Fetch people"));
    fireEvent.click(form.getByRole("button", { name: /^Survey/ }));
    fireEvent.click(await screen.findByRole("option", { name: "Spring donor survey" }));
    fireEvent.click(form.getByText("Upload only"));

    expect(form.queryByLabelText("Server")).toBeNull();
    expect(form.queryByText("When")).toBeNull();
    expect(form.getByText(/No server, nothing runs on its own/)).toBeTruthy();
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(deliveries.created).toHaveLength(1));
    expect(deliveries.created[0]).toMatchObject({ kind: "people", target: "upload", schedule: "soon" });
    expect(deliveries.created[0]).not.toHaveProperty("sftpHost");

    const panel = within(await screen.findByRole("region", { name: deliveries.created[0]!.name }));
    expect(panel.queryByRole("button", { name: "Run now" })).toBeNull();
    fireEvent.change(panel.getByLabelText("Upload a list…"), { target: { files: [new File(["x"], "people-2027-01.csv")] } });
    // Taken in: a short toast that goes away (W71).
    expect(within(await screen.findByRole("status")).getByText("people-2027-01.csv: 2 people from 1 list.")).toBeTruthy();
    expect(deliveries.uploaded).toEqual(["people-2027-01.csv"]);
    // Refused: a toast says what failed and why, with the page's own sentence for the code.
    fireEvent.change(panel.getByLabelText("Upload a list…"), { target: { files: [new File(["x"], "people.pdf")] } });
    const refused = within(await screen.findByRole("alert"));
    expect(refused.getByText("The list was not uploaded")).toBeTruthy();
    expect(refused.getByText("Upload a CSV or Excel file (.csv, .txt or .xlsx).")).toBeTruthy();
    fireEvent.click(refused.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    // With the reference people give their administrator: the start of the request's trace.
    fireEvent.change(panel.getByLabelText("Upload a list…"), { target: { files: [new File(["x"], "while-paused.csv")] } });
    const paused = within(await screen.findByRole("alert"));
    expect(paused.getByText("Paused: lists are not taken in until it runs again.")).toBeTruthy();
    expect(paused.getByText("0AF76519")).toBeTruthy();
    fireEvent.click(paused.getByRole("button", { name: "Close" }));

    expect(panel.getByText("POST https://surveys.example.org/api/v1/file-deliveries/d2/lists")).toBeTruthy();
    fireEvent.click(panel.getByRole("button", { name: "Copy address" }));
    await waitFor(() => expect(copied).toEqual(["https://surveys.example.org/api/v1/file-deliveries/d2/lists"]));
    await expectNoAxeViolations(document.body);
  });

  it("checks before sending: a survey, a server and a user", async () => {
    const deliveries = show();
    fireEvent.click(await screen.findByRole("button", { name: "+ New file delivery" }));
    const form = within(screen.getByRole("form", { name: "New file delivery" }));

    fireEvent.click(form.getByRole("button", { name: "Save" }));

    expect(form.getByText("Choose a survey.")).toBeTruthy();
    expect(form.getByText("Enter the server's name.")).toBeTruthy();
    expect(form.getByText("Enter the user name.")).toBeTruthy();
    expect(deliveries.created).toHaveLength(0);
  });

  it("opens a delivery: its server key, next run, a test and the activity", async () => {
    const deliveries = new FakeDeliveries();
    render(<ConnectionsPage client={connections} fileDeliveries={deliveries} surveys={surveys} initialTab="files" locale="en" onNavigate={() => undefined} writeClipboard={() => Promise.resolve()} />, { wrapper: Toasted });
    fireEvent.click(await screen.findByRole("button", { name: "Open: Answers to the fundraising office" }));
    const panel = within(await screen.findByRole("region", { name: "Answers to the fundraising office" }));

    expect(panel.getByText("SHA256-first-key")).toBeTruthy();
    expect(panel.getByText(/Next run/)).toBeTruthy();
    fireEvent.click(panel.getByRole("button", { name: "Send a test file now" }));

    await waitFor(() => expect(within(panel.getByRole("list", { name: "Activity" })).getAllByRole("listitem")).toHaveLength(2), { timeout: 5000 });
    expect(deliveries.tests).toBe(1);
    expect(panel.getByText("Test")).toBeTruthy();
  });
});

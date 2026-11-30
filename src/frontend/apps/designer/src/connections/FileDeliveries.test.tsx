// SPDX-License-Identifier: AGPL-3.0-only
import type { ConnectionsClient, FileDeliveriesClient, FileDeliveryItem, FileDeliveryRequest, FileDeliveryRun, SurveyList } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ConnectionsPage } from "./ConnectionsPage";

afterEach(cleanup);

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
}

const connections = { list: () => Promise.resolve([]) } as unknown as ConnectionsClient;
const surveys = { list: () => Promise.resolve({ items: [{ id: "s1", title: "Spring donor survey" }] } as unknown as SurveyList) };

function show(deliveries = new FakeDeliveries()) {
  render(<ConnectionsPage client={connections} fileDeliveries={deliveries} surveys={surveys} initialTab="files" locale="en" onNavigate={() => undefined} writeClipboard={() => Promise.resolve()} />);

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
    render(<ConnectionsPage client={connections} fileDeliveries={deliveries} surveys={surveys} initialTab="files" locale="en" onNavigate={() => undefined} writeClipboard={() => Promise.resolve()} />);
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

// SPDX-License-Identifier: AGPL-3.0-only
import type { Diagnostics, DiagnosticsClient, RequestError } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DiagnosticsPage } from "./DiagnosticsPage";

afterEach(cleanup);

const twelve = (last: number) => [...Array<number>(11).fill(0), last];

const sample: Diagnostics = {
  version: "0.2.0",
  startedAt: "2026-12-06T06:30:00Z",
  now: "2026-12-09T10:42:18Z",
  issues: 2,
  parts: {
    database: { state: "ok", milliseconds: 3 },
    jobs: { state: "ok", lastRound: "2026-12-09T10:42:10Z" },
    email: { state: "warn", configured: true, total: 412, failed: 2 },
    storage: { state: "ok", freeBytes: 38 * 1024 ** 3 },
    monitoring: { state: "off", endpoint: null },
  },
  lastHour: {
    stepMinutes: 5,
    requests: twelve(2830),
    medianMs: 38,
    slowestMs: 410,
    serverErrors: twelve(3),
    responsesStarted: twelve(207),
    responsesFinished: twelve(184),
    signInFailures: twelve(6),
    lockouts: twelve(0),
    designerErrors: twelve(1),
    runnerErrors: twelve(1),
  },
  work: [
    { key: "invitations", waiting: 14, oldestSeconds: 40, done: 1260, failed: 2, lastFailureAt: "2026-12-09T10:31:00Z", lastFailure: "Mailbox unavailable: <[email]>" },
    { key: "nightly", waiting: null, oldestSeconds: null, done: 3, failed: 0, lastFailureAt: null, lastFailure: null },
  ],
  errors: [{ at: "2026-12-09T09:12:30Z", where: "POST /api/app/surveys/{id}/publish", what: "Unhandled error", detail: "System.InvalidOperationException · Sequence contains no elements", traceId: "b7ad6b7169203331" }],
};

const refused: RequestError = {
  at: "2026-12-15T11:04:00Z",
  actorKind: "user",
  actor: "Max Huber",
  organisation: "Acme GmbH",
  method: "POST",
  route: "api/app/surveys/{surveyId}/invitations",
  action: "Participants.Invite",
  subject: "Customer survey 2027",
  status: 409,
  code: "not-published",
  traceId: "588b5aecb0ee17007702156e83a0a7b6",
  detail: null,
};

function client(data: Diagnostics = sample, found: readonly RequestError[] = [refused]) {
  const get = vi.fn(() => Promise.resolve(data));
  const errors = vi.fn((search?: string) => Promise.resolve({ items: search === undefined || search === "" || search.toLowerCase() === "588b5aec" ? found : [] }));

  return { client: { get, errors } satisfies DiagnosticsClient, get, errors };
}

describe("Diagnostics (W66, AWK-119)", () => {
  it("sums it up, shows the parts, the last hour, background work and recent errors, and copies a reference", async () => {
    const { client: diagnostics, get } = client();
    const copy = vi.fn(() => Promise.resolve());
    const { container } = render(<DiagnosticsPage client={diagnostics} locale="en" copy={copy} />);

    expect((await screen.findByRole("status")).textContent).toBe("Working, with 2 things to look at");
    expect(screen.getByText("Version 0.2.0 · running for 3 days 4 h")).toBeTruthy();
    const parts = within(screen.getByRole("region", { name: "Parts" }));
    expect(parts.getByText("Ready · answers in 3 ms")).toBeTruthy();
    expect(parts.getByText("Last round 8 s ago")).toBeTruthy();
    expect(parts.getByText("2 of 412 failed in 24 h")).toBeTruthy();
    expect(parts.getByText("38 GB free")).toBeTruthy();
    expect(parts.getByText("None: logs go to the console")).toBeTruthy();
    const hour = within(screen.getByRole("region", { name: "Last hour" }));
    expect(hour.getByText("2,830")).toBeTruthy();
    expect(hour.getByText("median 38 ms · slowest 5 % over 410 ms")).toBeTruthy();
    expect(hour.getByText("0.1 % of requests")).toBeTruthy();
    expect(hour.getByText("started · 184 finished")).toBeTruthy();
    expect(hour.getByText("designer 1 · surveys 1")).toBeTruthy();
    const work = within(screen.getByRole("table", { name: "Background work" }));
    expect(work.getByRole("row", { name: /Invitations and reminders/ }).textContent).toContain("14");
    expect(work.getByText(/Mailbox unavailable/)).toBeTruthy();
    expect(work.getByRole("rowheader", { name: "Nightly: retention, audit check, backup" })).toBeTruthy();
    const errors = within(screen.getByRole("table", { name: "Errors in the log" }));
    expect(errors.getByText("POST /api/app/surveys/{id}/publish")).toBeTruthy();
    await expectNoAxeViolations(container);

    fireEvent.click(errors.getByRole("button", { name: "Copy reference b7ad6b7169203331" }));
    await waitFor(() => expect(errors.getByRole("button", { name: "Copy reference b7ad6b7169203331" }).textContent).toBe("Copied"));
    expect(copy).toHaveBeenCalledWith("b7ad6b7169203331");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  });

  it("says everything is working, in German, with no errors", async () => {
    const quiet: Diagnostics = { ...sample, issues: 0, errors: [], parts: { ...sample.parts, email: { state: "off", configured: false, total: 0, failed: 0 }, monitoring: { state: "ok", endpoint: "http://collector:4317" } } };
    render(<DiagnosticsPage client={client(quiet, []).client} locale="de" />);

    expect((await screen.findByRole("status")).textContent).toBe("Alles läuft");
    expect(screen.getByText("Nicht eingerichtet")).toBeTruthy();
    expect(screen.getByText("Sendet an http://collector:4317")).toBeTruthy();
    expect(screen.getByText("Keine Fehler seit dem Start von Askwerk.")).toBeTruthy();
    expect(await screen.findByText("In den letzten 30 Tagen wurde nichts abgelehnt und nichts ist fehlgeschlagen.")).toBeTruthy();
  });

  it("finds a refusal by the reference from an error toast, with who, what and why (W71)", async () => {
    const { client: diagnostics, errors: search } = client();
    const copy = vi.fn(() => Promise.resolve());
    const { container } = render(<DiagnosticsPage client={diagnostics} locale="en" copy={copy} />);

    const recent = within(await screen.findByRole("table", { name: "Recent errors" }));
    const row = within(recent.getAllByRole("row")[1]!);
    expect(row.getByText("Max Huber")).toBeTruthy();
    expect(row.getByText("Acme GmbH")).toBeTruthy();
    expect(row.getByText("Participants · Invite · Customer survey 2027")).toBeTruthy();
    expect(row.getByText("This survey is still a draft. Publish it first (Settings → Status), then try again. (not-published)")).toBeTruthy();
    expect(row.getByText("588B5AEC")).toBeTruthy();
    await expectNoAxeViolations(container);

    fireEvent.change(screen.getByRole("searchbox", { name: "Search" }), { target: { value: "nobody" } });
    expect(await screen.findByText("Nothing found for “nobody”.")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search" }), { target: { value: "588B5AEC" } });
    expect(await screen.findByRole("table", { name: "Recent errors" })).toBeTruthy();
    expect(search).toHaveBeenLastCalledWith("588B5AEC");
    fireEvent.click(screen.getByRole("button", { name: "Copy reference 588B5AEC" }));
    expect(copy).toHaveBeenCalledWith("588B5AEC");
  });
});

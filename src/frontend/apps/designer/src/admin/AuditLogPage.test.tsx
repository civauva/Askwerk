// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type AuditCheck, type AuditClient, type AuditFilter, type AuditItem, type AuditPage } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuditLogPage, details } from "./AuditLogPage";
import { FailureProvider } from "../shell/failure";

afterEach(cleanup);

const now = new Date(2026, 11, 9, 15, 0);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();

const entry = (sequence: number, overrides: Partial<AuditItem>): AuditItem => ({
  sequence,
  occurredAt: at(9, 14, 30),
  actorKind: "user",
  actorId: "u1",
  actorName: "Anna Berger",
  actorEmail: "anna@example.org",
  action: "survey.published",
  what: "Published a survey",
  kind: "surveys",
  entityType: "Survey",
  entityId: "s1",
  item: "Customer satisfaction 2027",
  diff: null,
  traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
  ...overrides,
});

const items: AuditItem[] = [
  entry(8, { occurredAt: at(9, 14, 32) }),
  entry(7, { action: "survey.closing-date-set", what: "Set a survey's closing date", diff: JSON.stringify({ closesAt: { from: "31 Jan 2027", to: "28 Feb 2027" } }) }),
  entry(6, { occurredAt: at(9, 4), actorKind: "job", actorId: "closing-dates", actorName: null, actorEmail: null, action: "survey.closed", what: "Closed a survey", item: "Onboarding check Q4" }),
  entry(5, { occurredAt: at(8, 17, 48), actorKind: "apiKey", actorId: "k1", actorName: "CRM sync", actorEmail: null, action: "participants.invited", what: "Invited people", kind: "surveys" }),
  entry(4, { occurredAt: at(8, 16, 12), action: "member.role-changed", what: "Changed a member's role", kind: "people", entityType: "Membership", item: "Ben Krause", diff: JSON.stringify({ user: "u2", from: "editor", to: "admin" }) }),
];

const intact: AuditCheck = { checkedAt: at(9, 3, 30), intact: true, entries: 1207, brokenAt: null };

function auditClient(page: Partial<AuditPage> = {}, verified: AuditCheck = intact) {
  const pages: { filter: AuditFilter; before: number | undefined; language: string }[] = [];
  let verifies = 0;
  let check = intact;
  const client: AuditClient = {
    page: (filter, language, before) => {
      pages.push({ filter, before, language });

      return Promise.resolve(
        before === undefined
          ? { items, total: 214, next: 4, check, actors: [{ key: "user:u1", kind: "user", name: "Anna Berger" }, { key: "job:closing-dates", kind: "job", name: "closing-dates" }], ...page }
          : { items: [entry(3, { occurredAt: at(8, 9, 20), action: "user.signed-in", what: "Signed in", kind: "people", entityType: "User", item: "Cleo Novak", actorName: "Cleo Novak" })], total: 214, next: null, check: intact, actors: [] },
      );
    },
    exportUrl: (format, filter, language) => `/api/app/audit/export?format=${format}&lang=${language}${filter.kind === undefined ? "" : `&kind=${filter.kind}`}`,
    verify: () => (verifies++, (check = verified), Promise.resolve(verified)),
  };

  return { client, pages, verifies: () => verifies };
}

const renderPage = (client: AuditClient, scope: "organisation" | "installation" = "organisation", onNavigate = vi.fn()) =>
  render(
    <FailureProvider locale="en">
      <AuditLogPage client={client} locale="en" scope={scope} onNavigate={onNavigate} now={() => now} />
    </FailureProvider>,
  );

describe("AuditLogPage (W64, AWK-112)", () => {
  it("says what the log is, lists entries newest first with who, what and item, and tags jobs and API keys (W64 A)", async () => {
    const { client, pages } = auditClient();
    const { container } = renderPage(client);

    const grid = await screen.findByRole("grid", { name: "Audit log" });
    const rows = within(grid).getAllByRole("row").slice(1);

    expect(screen.getByText(/Everything people, API keys and Askwerk itself did in this organisation/)).toBeTruthy();
    expect(within(rows[0]!).getAllByRole("gridcell").map((cell) => cell.textContent)).toEqual(["today 14:32", "Anna Berger", "Published a survey", "Customer satisfaction 2027"]);
    expect(within(rows[2]!).getAllByRole("gridcell")[1]!.textContent).toBe("Askwerkjob");
    expect(within(rows[3]!).getAllByRole("gridcell").map((cell) => cell.textContent).slice(0, 2)).toEqual(["yesterday 17:48", "CRM syncAPI key"]);
    expect(screen.getByRole("status").textContent).toContain("Intact");
    expect(screen.getByRole("status").textContent).toContain("checked today 03:30");
    expect(screen.getByText("214 entries in the last 30 days")).toBeTruthy();
    expect(pages[0]!.language).toBe("en");
    expect(pages[0]!.filter.from).toBe(new Date(now.getTime() - 30 * 86_400_000).toISOString());
    await expectNoAxeViolations(container);
  });

  it("opens an entry beside the list with what changed from what to what, and opens its survey (W64 B)", async () => {
    const { client } = auditClient();
    const navigate = vi.fn();
    renderPage(client, "organisation", navigate);

    fireEvent.click(await screen.findByText("Set a survey's closing date"));
    const panel = screen.getByRole("complementary", { name: "Set a survey's closing date" });

    expect(within(panel).getByText("What changed")).toBeTruthy();
    expect(within(panel).getByText("Closes at").nextSibling?.textContent).toBe("31 Jan 2027 → 28 Feb 2027");
    expect(within(panel).getByText("anna@example.org", { exact: false })).toBeTruthy();
    expect(within(panel).getByText("Entry 7 of the organisation's log")).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "Item" })).toBeNull();
    fireEvent.click(within(panel).getByRole("link", { name: "Open the survey" }));
    expect(navigate).toHaveBeenCalledWith("/surveys/s1");
    fireEvent.click(within(panel).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("filters by kind and period, searches after a pause, shows more, and exports what is shown", async () => {
    const { client, pages } = auditClient();
    renderPage(client);
    await screen.findByRole("grid", { name: "Audit log" });

    fireEvent.click(screen.getByRole("button", { name: /^Kind/ }));
    fireEvent.click(screen.getByRole("option", { name: "People and sign-in" }));
    await waitFor(() => expect(pages.at(-1)!.filter.kind).toBe("people"));
    fireEvent.click(screen.getByRole("button", { name: /^Period/ }));
    fireEvent.click(screen.getByRole("option", { name: "All time" }));
    await waitFor(() => expect(pages.at(-1)!.filter.from).toBeUndefined());
    fireEvent.change(screen.getByRole("searchbox", { name: "Search names and items" }), { target: { value: " ben " } });
    await waitFor(() => expect(pages.at(-1)!.filter.q).toBe("ben"));
    fireEvent.click(await screen.findByRole("button", { name: "Show more" }));
    await screen.findByText("Signed in");
    fireEvent.click(screen.getByRole("button", { name: /^Export/ }));

    expect(pages.at(-1)!.before).toBe(4);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    expect(screen.getByRole("menuitem", { name: /^CSV/ }).getAttribute("href")).toBe("/api/app/audit/export?format=csv&lang=en&kind=people");
    expect(screen.getByRole("menuitem", { name: /^CSV/ }).textContent).toContain("the 214 entries shown");
  });

  it("verifies now, and shows a broken log with its banner and the changed entry marked (W64 C)", async () => {
    const broken: AuditCheck = { checkedAt: at(9, 15), intact: false, entries: 1207, brokenAt: 4 };
    const { client, verifies } = auditClient({}, broken);
    renderPage(client, "installation");
    await screen.findByRole("grid", { name: "Audit log" });

    fireEvent.click(screen.getByRole("button", { name: "Verify now" }));

    expect(await screen.findByText("Entry 4 was changed or removed in the database.")).toBeTruthy();
    expect(verifies()).toBe(1);
    expect(screen.getByRole("status").textContent).toContain("Broken");
    expect(screen.getByText("changed afterwards").closest("tr")?.textContent).toContain("Changed a member's role");
    expect(screen.getByText(/Everything about this Askwerk as a whole/)).toBeTruthy();
  });
});

describe("AuditLogPage failures (W71)", () => {
  it("says why the check did not run, with the reference", async () => {
    const { client } = auditClient();
    client.verify = () => Promise.reject(new ApiError(403, "0af7651916cd43dd8448eb211c80319c", "msg", { code: "role-not-allowed" }));
    renderPage(client);
    await screen.findByRole("grid", { name: "Audit log" });

    fireEvent.click(screen.getByRole("button", { name: "Verify now" }));

    const toast = await screen.findByRole("alert");
    expect(toast.querySelector("strong")?.textContent).toBe("The log was not checked");
    expect(toast.textContent).toContain("Your role does not allow this.");
    expect(toast.textContent).toContain("Reference 0AF76519");
  });

  it("says why the log did not load, in place of the list", async () => {
    const { client } = auditClient();
    client.page = () => Promise.reject(new ApiError(500, "0af7651916cd43dd8448eb211c80319c", "msg"));
    renderPage(client);

    const failed = await screen.findByRole("alert");
    expect(failed.textContent).toContain("The audit log did not load");
    expect(failed.textContent).toContain("0AF76519");
  });
});

describe("details: an entry's stored JSON in words", () => {
  it("reads from → to on the whole entry and per field, plain values, and text that is not JSON", () => {
    expect(details(JSON.stringify({ user: "u2", from: "editor", to: "admin" }), "Change")).toEqual([
      { label: "Change", from: "editor", to: "admin" },
      { label: "User", value: "u2" },
    ]);
    expect(details(JSON.stringify({ smtpHost: { before: null, after: "mail.acme.at" }, passwordChanged: true }), "Change")).toEqual([
      { label: "Smtp host", from: "—", to: "mail.acme.at" },
      { label: "Password changed", value: "true" },
    ]);
    expect(details("not json", "Change")).toEqual([{ label: "Change", value: "not json" }]);
    expect(details(null, "Change")).toEqual([]);
  });
});

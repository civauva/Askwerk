// SPDX-License-Identifier: AGPL-3.0-only
import { dataGridTexts } from "@askwerk/ui";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MembersPage } from "./MembersPage";
import { ApiError, type PartnerTeam } from "@askwerk/app-client";
import { FailureProvider } from "../shell/failure";
import { FakePartnerClient } from "../partners/testing";
import { FakeMembersClient, sampleMembers } from "./testing";

afterEach(cleanup);

async function shown(client = new FakeMembersClient(), locale: "de" | "en" = "en", writeClipboard = vi.fn(() => Promise.resolve())) {
  const view = render(
    <FailureProvider locale={locale}>
      <MembersPage client={client} locale={locale} organisation="Acme GmbH" writeClipboard={writeClipboard} timeZone="UTC" now={() => new Date("2026-10-15T12:00:00Z")} />
    </FailureProvider>,
  );
  await screen.findByRole("grid", { name: locale === "de" ? "Mitglieder" : "Members" });
  await act(async () => {});

  return { client, writeClipboard, ...view };
}

const dataGridRetry = dataGridTexts("de").retry;
const row = (name: string) => within(screen.getByRole("row", { name: new RegExp(name) }));

describe("Members (AWK-30, W18 A)", () => {
  it("lists the members with their role, two-factor and last sign-in, and the open invitations", async () => {
    const { container } = await shown();

    expect(screen.getByText("4 members · 1 invitation open")).toBeTruthy();
    expect(row("Dražan Kosić").queryByRole("button", { name: /^Role of/ })).toBeNull();
    expect(row("Dražan Kosić").getByText("Owner")).toBeTruthy();
    expect(row("Ben Huber").getByRole("button", { name: /^Role of Ben Huber/ }).textContent).toContain("Editor");
    expect(row("Ben Huber").getByText("Off")).toBeTruthy();
    expect(row("Josef Huber").getByText("never")).toBeTruthy();
    const invitations = within(screen.getByRole("region", { name: "Invitations open" }));
    expect(invitations.getByText("eva@acme.at")).toBeTruthy();
    expect(invitations.getByText("Anna Berger · 15 Oct · valid 7 more days")).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it("locks members a host system manages (AWK-12, W22)", async () => {
    const client = new FakeMembersClient();
    client.page = { ...sampleMembers, members: sampleMembers.members.map((member) => (member.id === "u3" ? { ...member, managedBy: "HR Suite" } : member)) };
    await shown(client);

    expect(row("Ben Huber").getByText("Managed by HR Suite")).toBeTruthy();
    expect(row("Ben Huber").queryByRole("button", { name: /^Role of/ })).toBeNull();
    expect(row("Ben Huber").queryByRole("button", { name: /^Remove/ })).toBeNull();
  });

  it("changes a role from the row", async () => {
    const { client } = await shown();

    fireEvent.click(row("Ben Huber").getByRole("button", { name: /^Role of Ben Huber/ }));
    fireEvent.click(screen.getByRole("option", { name: "Viewer" }));

    await waitFor(() => expect(client.calls).toContainEqual(["changeRole", "u3", "viewer"]));
    expect(client.calls.filter(([name]) => name === "list")).toHaveLength(2);
  });

  it("leaves owners to owners: an admin cannot change or remove them, nor give the owner role", async () => {
    const client = new FakeMembersClient();
    client.page = { ...sampleMembers, canManageOwners: false, members: sampleMembers.members.map((member) => ({ ...member, you: member.id === "u2" })) };
    await shown(client);

    expect(row("Dražan Kosić").queryByRole("button", { name: /^Role of/ })).toBeNull();
    expect(row("Dražan Kosić").queryByRole("button", { name: /^Remove/ })).toBeNull();
    fireEvent.click(row("Ben Huber").getByRole("button", { name: /^Role of Ben Huber/ }));
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Admin", "Editor", "Analyst", "Viewer"]);
  });

  it("removes a member after asking", async () => {
    const { client } = await shown();

    fireEvent.click(row("Ben Huber").getByRole("button", { name: "Remove Ben Huber…" }));
    const ask = within(screen.getByRole("dialog", { name: "Remove member" }));
    expect(ask.getByText("Remove Ben Huber from Acme GmbH? Their surveys and results stay.")).toBeTruthy();
    fireEvent.click(ask.getByRole("button", { name: "Remove" }));

    await waitFor(() => expect(client.calls).toContainEqual(["remove", "u3"]));
  });

  it("says why a member was not removed, with the reference (W71)", async () => {
    const client = new FakeMembersClient();
    client.remove = () => Promise.reject(new ApiError(409, "0af7651916cd43dd8448eb211c80319c", "msg", { code: "last-owner" }));
    await shown(client);

    fireEvent.click(row("Ben Huber").getByRole("button", { name: "Remove Ben Huber…" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Remove member" })).getByRole("button", { name: "Remove" }));

    const toast = await screen.findByRole("alert");
    expect(toast.querySelector("strong")?.textContent).toBe("The member was not removed");
    expect(toast.textContent).toContain("There must always be an owner. Make someone else owner first.");
    expect(toast.textContent).toContain("Reference 0AF76519");
  });

  it("says why the members did not load, and loads them again", async () => {
    const client = new FakeMembersClient();
    const list = client.list;
    client.list = () => Promise.reject(new ApiError(500, "0af7651916cd43dd8448eb211c80319c", "msg"));
    render(
      <FailureProvider locale="de">
        <MembersPage client={client} locale="de" organisation="Acme GmbH" />
      </FailureProvider>,
    );

    const failed = await screen.findByRole("alert");
    expect(failed.textContent).toContain("Die Mitglieder wurden nicht geladen");
    expect(failed.textContent).toContain("0AF76519");
    client.list = list;
    fireEvent.click(screen.getByRole("button", { name: dataGridRetry }));
    await screen.findByRole("grid", { name: "Mitglieder" });
  });

  it("copies an invitation's link and revokes one", async () => {
    const { client, writeClipboard } = await shown();
    const invitations = within(screen.getByRole("region", { name: "Invitations open" }));

    fireEvent.click(invitations.getByRole("button", { name: "Copy link for eva@acme.at" }));
    await waitFor(() => expect(writeClipboard).toHaveBeenCalledWith("https://surveys.acme.at/join/abc"));
    expect(invitations.queryByRole("button", { name: /^Send again/ })).toBeNull();
    fireEvent.click(invitations.getByRole("button", { name: "Revoke invitation for eva@acme.at" }));
    // Asks first; Cancel keeps it.
    fireEvent.click(within(screen.getByRole("dialog", { name: "Revoke invitation" })).getByRole("button", { name: "Cancel" }));
    expect(client.calls).not.toContainEqual(["revoke", "i1"]);
    fireEvent.click(invitations.getByRole("button", { name: "Revoke invitation for eva@acme.at" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Revoke invitation" })).getByRole("button", { name: "Revoke" }));

    await waitFor(() => expect(client.calls).toContainEqual(["revoke", "i1"]));
  });

  it("tells editors, analysts and viewers who manages members", async () => {
    const client = new FakeMembersClient();
    client.refuse = true;
    render(<MembersPage client={client} locale="en" organisation="Acme GmbH" />);

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Only owners and admins manage members.");
  });
});

describe("Invite members (AWK-30, W18 B)", () => {
  it("checks the addresses as you type and gives the links to copy without email", async () => {
    const { client, writeClipboard } = await shown(new FakeMembersClient(), "de");

    fireEvent.click(screen.getByRole("button", { name: "Mitglieder einladen…" }));
    const dialog = within(screen.getByRole("dialog", { name: "Mitglieder einladen" }));
    fireEvent.change(dialog.getByRole("textbox", { name: "E-Mail-Adressen, eine pro Zeile" }), { target: { value: "eva@acme.at\ntom@partner.example\nben@acme.at\nnot-an-address" } });
    expect(dialog.getByText("2 neu · schon Mitglied: ben@acme.at · keine Adresse: not-an-address")).toBeTruthy();
    expect(dialog.getByRole("button", { name: /^Rolle/ }).textContent).toContain("Bearbeiten (Editor)");
    fireEvent.click(dialog.getByRole("button", { name: "2 einladen" }));

    await waitFor(() => expect(client.calls).toContainEqual(["invite", ["eva@acme.at", "tom@partner.example"], "editor"]));
    expect(await dialog.findByText("E-Mail ist noch nicht eingerichtet. Kopieren Sie die Links und geben Sie sie weiter.")).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Link für eva@acme.at kopieren" }));
    await waitFor(() => expect(writeClipboard).toHaveBeenCalledWith("https://surveys.acme.at/join/token0"));
  });

  it("sends the invitations when email is set up, and says so", async () => {
    const client = new FakeMembersClient();
    client.page = { ...sampleMembers, emailReady: true };
    await shown(client);

    fireEvent.click(screen.getByRole("button", { name: "Invite members…" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Email addresses, one per line" }), { target: { value: "eva@acme.at" } });
    fireEvent.click(screen.getByRole("button", { name: "Invite 1" }));

    expect((await screen.findByText("1 invitation sent.")).closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("Members of a partner and of a customer (W52, AWK-85)", () => {
  const team: PartnerTeam = {
    members: [
      { id: "u1", name: "Dražan Kosić", roleHere: "owner", mode: "all", role: "admin", exceptions: [] },
      { id: "u2", name: "Anna Berger", roleHere: "admin", mode: "all", role: "editor", exceptions: [{ customerId: "c2", customerName: "Nordmark Bank", role: "viewer" }] },
      { id: "u3", name: "Ben Huber", roleHere: "editor", mode: "chosen", role: null, exceptions: [{ customerId: "c1", customerName: "Acme Insurance", role: "editor" }] },
    ],
    customers: [
      { id: "c1", name: "Acme Insurance", slug: "acme" },
      { id: "c2", name: "Nordmark Bank", slug: "nordmark" },
    ],
  };

  it("shows a partner's team with its role in customers and the exceptions, and changes them", async () => {
    const partner = new FakePartnerClient();
    partner.teamAnswer = team;
    const { container } = render(<MembersPage client={new FakeMembersClient()} locale="en" organisation="Northwind Partners GmbH" timeZone="UTC" partner={partner} isPartner />);
    await screen.findByRole("button", { name: "Roles of Anna Berger in customers" });

    expect(row("Dražan Kosić").getByRole("button", { name: "Roles of Dražan Kosić in customers" }).textContent).toBe("Admin in all");
    expect(row("Anna Berger").getByText("Nordmark Bank: Viewer")).toBeTruthy();
    expect(row("Ben Huber").getByRole("button", { name: "Roles of Ben Huber in customers" }).textContent).toBe("Only chosen: 1");
    expect(row("Ben Huber").getByText("Acme Insurance")).toBeTruthy();
    await expectNoAxeViolations(container);
    fireEvent.click(row("Anna Berger").getByRole("button", { name: "Roles of Anna Berger in customers" }));
    const dialog = within(screen.getByRole("dialog", { name: "Anna Berger in customers" }));
    fireEvent.click(dialog.getByRole("radio", { name: /Only chosen customers/ }));
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(partner.calls).toContainEqual(["changeAccess", "u2", { mode: "chosen", role: null, exceptions: [{ customerId: "c2", role: "viewer" }] }]));
  });

  it("marks the partner's people in a customer, who cannot be changed there, and lets the owner end the partnership", async () => {
    const client = new FakeMembersClient();
    client.page = {
      ...sampleMembers,
      partner: { id: "p1", name: "Northwind Partners GmbH", canEnd: true },
      members: [...sampleMembers.members, { id: "u9", name: "Paul Wagner", email: "paul@northwind.example", role: "admin", twoFactor: true, lastSignInAt: null, you: false, fromPartner: "Northwind Partners GmbH" }],
    };
    const partner = new FakePartnerClient();
    const ended = vi.fn();
    render(<MembersPage client={client} locale="en" organisation="Acme Insurance" timeZone="UTC" partner={partner} onPartnershipEnded={ended} />);
    await screen.findByText("from Northwind Partners GmbH");

    expect(row("Paul Wagner").queryByRole("button", { name: /^Role of/ })).toBeNull();
    expect(row("Paul Wagner").queryByRole("button", { name: /Remove/ })).toBeNull();
    expect(screen.getByText(/^Supported by Northwind Partners GmbH\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "End partnership" }));
    const dialog = within(screen.getByRole("dialog", { name: "End the partnership with Northwind Partners GmbH?" }));
    expect(dialog.getByText(/loses access to Acme Insurance at once/)).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "End partnership" }));

    await waitFor(() => expect(ended).toHaveBeenCalled());
    expect(partner.calls).toContainEqual(["endPartnership"]);
  });

  it("shows the partnership without End to the customer's admins", async () => {
    const client = new FakeMembersClient();
    client.page = { ...sampleMembers, partner: { id: "p1", name: "Northwind Partners GmbH", canEnd: false } };
    render(<MembersPage client={client} locale="de" organisation="Acme Insurance" timeZone="UTC" partner={new FakePartnerClient()} />);

    expect(await screen.findByText(/^Betreut von Northwind Partners GmbH\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Partnerschaft beenden" })).toBeNull();
  });
});

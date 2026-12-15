// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError } from "@askwerk/app-client";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FakeContactsClient, FakeParticipantsClient } from "../participants/testing";
import { FailureProvider } from "../shell/failure";
import { ContactsPage } from "./ContactsPage";

afterEach(cleanup);

const surveys = { list: () => Promise.resolve({ items: [{ id: "s1", title: "Customer satisfaction 2026", status: "published" as const, publishedVersion: 1, hasChanges: false, languages: ["de"], createdBy: "Anna", updatedAt: "2026-10-01T00:00:00Z", responses: 3 }], counts: { all: 1, draft: 0, published: 1, closed: 0 }, total: 1 }) };

function show(client = new FakeContactsClient(), participants = new FakeParticipantsClient()) {
  render(
    <FailureProvider locale="en">
      <ContactsPage client={client} participants={participants} surveys={surveys} locale="en" canEdit canErase />
    </FailureProvider>,
  );

  return client;
}

describe("Contacts: what failed and why (W71, AWK-129)", () => {
  it("says in a toast that the contacts were not removed, why, and the reference", async () => {
    const client = new FakeContactsClient();
    client.remove = () => Promise.reject(new ApiError(409, "0af7651916cd43dd8448eb211c80319c", "msg", { code: "contacts-off" }));
    show(client);

    fireEvent.click(await screen.findByRole("checkbox", { name: "Select: lena@acme.at" }));
    const bar = within(screen.getByRole("region", { name: "1 chosen" }));
    fireEvent.click(bar.getByRole("button", { name: "Remove" }));
    fireEvent.click(bar.getByRole("button", { name: "Yes, remove" }));

    const toast = within(await screen.findByRole("alert"));
    expect(toast.getByText("The contacts were not removed")).toBeTruthy();
    expect(toast.getByText("Contacts are switched off for this organisation.")).toBeTruthy();
    expect(toast.getByText("0AF76519")).toBeTruthy();
  });

  it("keeps the page's own sentence when an invitation cannot be sent", async () => {
    const participants = new FakeParticipantsClient();
    participants.invite = () => Promise.reject(new ApiError(409, "0af7651916cd43dd8448eb211c80319c", "msg", { code: "email-not-set-up" }));
    show(new FakeContactsClient(), participants);

    fireEvent.click(await screen.findByRole("checkbox", { name: "Select: lena@acme.at" }));
    fireEvent.click(within(screen.getByRole("region", { name: "1 chosen" })).getByRole("button", { name: "Invite to a survey…" }));
    fireEvent.click(await screen.findByRole("button", { name: "Invite 1" }));

    const toast = within(await screen.findByRole("alert"));
    expect(toast.getByText("The contacts were not invited")).toBeTruthy();
    expect(toast.getByText("Email is not set up yet. Download the links and share them another way.")).toBeTruthy();
  });

  it("says an erase is done in a short toast, and why a look-up did not work in place", async () => {
    const client = new FakeContactsClient();
    show(client);
    await screen.findByText("CRM-10442");

    fireEvent.click(screen.getByRole("button", { name: "Erase a person…" }));
    const dialog = within(screen.getByRole("dialog", { name: "Erase a person's data" }));
    fireEvent.change(dialog.getByRole("textbox", { name: "Email or External ID" }), { target: { value: "CRM-10442" } });
    fireEvent.click(await dialog.findByRole("button", { name: "Erase 2 responses and the contact" }));
    expect(within(await screen.findByRole("status")).getByText("Erased. 2 responses are gone.")).toBeTruthy();

    client.erasePreview = () => Promise.reject(new ApiError(0, undefined, "offline"));
    fireEvent.click(screen.getByRole("button", { name: "Erase a person…" }));
    const again = within(screen.getByRole("dialog", { name: "Erase a person's data" }));
    fireEvent.change(again.getByRole("textbox", { name: "Email or External ID" }), { target: { value: "lena@acme.at" } });
    const failed = await again.findByRole("alert");
    expect(failed.textContent).toContain("Askwerk cannot be reached");
    expect(failed.textContent).toContain("Check your connection; nothing was saved.");
  });
});

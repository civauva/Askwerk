// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContactsPage } from "../contacts/ContactsPage";
import { groupOf, ImportDialog } from "./ImportDialog";
import { ParticipantsPanel } from "./ParticipantsPanel";
import { FailureProvider } from "../shell/failure";
import { dayTimeText, fieldLabel, shortLink } from "./peopleFormat";
import { PersonPanel } from "./PersonPanel";
import { FakeContactsClient, FakeParticipantsClient, sampleDetail, sampleList } from "./testing";

afterEach(cleanup);

/** Picks an option of a shared combo box: open it by its label, then click the option. */
function choose(scope: { getByRole: typeof screen.getByRole }, label: string, option: string) {
  fireEvent.click(scope.getByRole("button", { name: new RegExp(`^${label}( |$)`) }));
  fireEvent.click(screen.getByRole("option", { name: option }));
}

describe("The W35 formats", () => {
  it("writes dates as the mockup does, field names with a capital, links without the protocol, groups after the file", () => {
    expect(dayTimeText("en", "2026-10-02T09:14:00Z", "UTC")).toBe("2 Oct 09:14");
    expect(fieldLabel("customer_no")).toBe("Customer no");
    expect(shortLink("https://surveys.acme.at/s/k7m2pqzr?t=4hX")).toBe("surveys.acme.at/s/k7m2pqzr?t=4hX");
    expect(groupOf("customers-q4.csv")).toBe("Customers Q4");
  });
});

describe("Participants page (W35 a)", () => {
  it("shows statuses with page progress, what happened last, a Fix email for bounced people, and a boxed bar for the chosen", async () => {
    const client = new FakeParticipantsClient();
    const { container } = render(<ParticipantsPanel client={client} surveyId="s1" locale="en" timeZone="UTC" now={() => new Date("2026-10-17T12:00:00Z")} />);
    const grid = within(await screen.findByRole("grid", { name: "Participants" }));

    expect(await grid.findByText("Started · page 2 of 4")).toBeTruthy();
    expect(grid.getByText("answered 15 Oct")).toBeTruthy();
    expect(grid.getByText("mailbox full · 14 Oct")).toBeTruthy();
    expect(grid.getByText("1 · 21 Oct")).toBeTruthy();
    expect(grid.getByRole("columnheader", { name: "Department" })).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "Search name, email, field…" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bounced 1" })).toBeTruthy();
    expect(screen.getByText("bounced").parentElement?.textContent).toBe("1 bounced");
    expect(screen.getByText("1–3 of 3")).toBeTruthy();
    await expectNoAxeViolations(container);

    fireEvent.click(grid.getByRole("button", { name: "Fix email" }));
    expect(await screen.findByRole("dialog", { name: "Josef Huber" })).toBeTruthy();
  });

  it("says what the chosen are of, and clears them with the bar's box", async () => {
    const client = new FakeParticipantsClient();
    render(
      <FailureProvider locale="en">
        <ParticipantsPanel client={client} surveyId="s1" locale="en" timeZone="UTC" />
      </FailureProvider>,
    );
    const grid = within(await screen.findByRole("grid", { name: "Participants" }));

    fireEvent.click(await grid.findByRole("checkbox", { name: "Select: josef@acme.at" }));
    const bar = screen.getByRole("region", { name: "1 chosen" });
    expect(bar.textContent).toContain("1 chosen· of 1 not answered");
    expect(within(bar).getByRole("button", { name: "Remind now" })).toBeTruthy();
    fireEvent.click(within(bar).getByRole("checkbox", { name: "Clear" }));
    expect(screen.queryByRole("region", { name: "1 chosen" })).toBeNull();
  });

  it("puts the automatic reminders in one sentence and the field filter's count by the pager", async () => {
    const client = new FakeParticipantsClient();
    render(
      <FailureProvider locale="en">
        <ParticipantsPanel client={client} surveyId="s1" locale="en" timeZone="UTC" />
      </FailureProvider>,
    );
    expect((await screen.findByRole("switch", { name: "Automatic reminders" })).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("button", { name: /^Automatic reminders after 7 days/ })).toBeTruthy();
    expect(screen.getByText("next: 23 Oct, 08:00 to 2 people")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "+ Filter" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Value" }), { target: { value: "Sales" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("1–3 of 3 · Department: 3")).toBeTruthy();
  });
});

describe("Ways out (AWK-99)", () => {
  it("closes the filter editor with Cancel or Escape, and gives the focus back to + Filter", async () => {
    render(<ParticipantsPanel client={new FakeParticipantsClient()} surveyId="s1" locale="en" timeZone="UTC" />);

    fireEvent.click(await screen.findByRole("button", { name: "+ Filter" }));
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Value" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("textbox", { name: "Value" })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "+ Filter" })));

    fireEvent.click(screen.getByRole("button", { name: "+ Filter" }));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Value" }), { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Value" })).toBeNull();
  });

  it("has a ✕ and Cancel on the import's second step, and marks check and invite as the step you are on", async () => {
    const client = new FakeParticipantsClient();
    const onClose = vi.fn();
    render(<ImportDialog locale="en" mode="participants" read={(source) => client.table("s1", source)} check={(people) => client.checkPeople("s1", people)} onImport={() => Promise.resolve("")} onClose={onClose} />);

    fireEvent.change(screen.getByRole("textbox", { name: "or paste a table from Excel, the header first" }), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Import people" }));
    await dialog.findByRole("table", { name: "Which column is what" });

    expect(dialog.getAllByRole("listitem").map((step) => step.className)).toEqual(["import-steps__done", "import-steps__on", "import-steps__on", "import-steps__on"]);
    expect(dialog.getByRole("button", { name: "Close" })).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledWith();
  });

  it("closes the person panel with ✕, asks before Remove, and tells the list about a save", async () => {
    const client = new FakeParticipantsClient();
    const onClose = vi.fn();
    const onRemove = vi.fn();
    const onChanged = vi.fn();
    render(<PersonPanel client={client} surveyId="s1" participantId="p2" locale="en" timeZone="UTC" statusText="Started" writeClipboard={() => Promise.resolve()} onClose={onClose} onRemove={onRemove} onChanged={onChanged} />);
    const panel = within(await screen.findByRole("dialog", { name: "Josef Huber" }));

    fireEvent.click(panel.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    fireEvent.click(panel.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledWith(true);

    fireEvent.click(panel.getByRole("button", { name: "Remove" }));
    expect(panel.getByText("Remove 1 participant? Their link stops working.")).toBeTruthy();
    expect(onRemove).not.toHaveBeenCalled();
    fireEvent.click(panel.getByRole("button", { name: "Keep" }));
    fireEvent.click(panel.getByRole("button", { name: "Remove" }));
    fireEvent.click(panel.getByRole("button", { name: "Yes, remove" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("gives read-only viewers a way out of the person panel", async () => {
    const onClose = vi.fn();
    render(<PersonPanel client={new FakeParticipantsClient()} surveyId="s1" participantId="p2" locale="de" statusText="Gestartet" writeClipboard={() => Promise.resolve()} onClose={onClose} onRemove={() => undefined} readOnly />);
    const panel = within(await screen.findByRole("dialog", { name: "Josef Huber" }));

    expect(panel.queryByRole("button", { name: "Speichern" })).toBeNull();
    fireEvent.click(panel.getAllByRole("button", { name: "Schließen" }).at(-1)!);
    expect(onClose).toHaveBeenCalledWith(false);
  });
});

describe("Import people (W35 b)", () => {
  it("on a draft says so first, and a refused import says why with a reference and keeps the step (W71)", async () => {
    const client = new FakeParticipantsClient();
    const onImport = vi.fn(() => Promise.reject(new ApiError(409, "0af7651916cd43dd8448eb211c80319c", "refused", { code: "not-published" })));
    const onClose = vi.fn();
    const onOpenStatus = vi.fn();
    render(
      <FailureProvider locale="en" writeClipboard={() => Promise.resolve()}>
        <ImportDialog locale="en" mode="participants" draft onOpenStatus={onOpenStatus} read={(source) => client.table("s1", source)} check={(people) => client.checkPeople("s1", people)} onImport={onImport} onClose={onClose} />
      </FailureProvider>,
    );

    expect(screen.getByRole("note").textContent).toBe("This survey is a draft. People can be added once it is published.Go to Status");
    fireEvent.change(screen.getByRole("textbox", { name: "or paste a table from Excel, the header first" }), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Import people" }));
    await waitFor(() => expect((dialog.getByRole("button", { name: /^Import \d/ }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(dialog.getByRole("button", { name: /^Import \d/ }));

    const toast = within(await screen.findByRole("alert"));
    expect(toast.getByText("The people were not added")).toBeTruthy();
    expect(toast.getByText("This survey is still a draft. Publish it, then import again: your columns are kept.")).toBeTruthy();
    expect(toast.getByText("0AF76519")).toBeTruthy();
    // The dialog stays on the step with the columns, so after publishing one click imports.
    expect(screen.getByRole("table", { name: "Which column is what" })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(toast.getByRole("button", { name: "Go to Status" }));
    expect(onOpenStatus).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reads a pasted table, maps the columns, checks them on the same step and invites with External ID and fields", async () => {
    const client = new FakeParticipantsClient();
    const onImport = vi.fn(() => Promise.resolve("2 added."));
    const onClose = vi.fn();
    const { container } = render(
      <ImportDialog locale="en" mode="participants" knownFields={[]} read={(source) => client.table("s1", source)} check={(people) => client.checkPeople("s1", people)} onImport={onImport} onClose={onClose} />,
    );

    fireEvent.change(screen.getByRole("textbox", { name: "or paste a table from Excel, the header first" }), { target: { value: "E-Mail-Adresse\tVorname\nlena@acme.at\tLena" } });
    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    const map = within(await screen.findByRole("table", { name: "Which column is what" }));
    const dialog = within(screen.getByRole("dialog", { name: "Import people" }));

    expect(dialog.getAllByRole("listitem").map((step) => step.textContent)).toEqual(["✓ File", "2 Columns", "3 Check", "4 Invite"]);
    expect(dialog.getByText("customers.csv · 3 rows")).toBeTruthy();
    expect(map.getByRole("button", { name: /^Kundennummer External Person ID/ })).toBeTruthy();
    expect(map.getByRole("button", { name: /^Abteilung Field: Abteilung \(new\)/ })).toBeTruthy();
    expect(map.getByText("lena@acme.at, thomas@acme.at, broken, …")).toBeTruthy();
    await waitFor(() => expect(dialog.getByText("already invited (same External ID or email) · skipped").textContent).toBe("1already invited (same External ID or email) · skipped"));
    expect(dialog.getByText("unsubscribed earlier · skipped").textContent).toBe("0unsubscribed earlier · skipped");
    fireEvent.click(dialog.getByRole("button", { name: "show" }));
    expect(dialog.getByText("broken")).toBeTruthy();
    expect(dialog.getByText(/^Fields become placeholders: \{abteilung\}/)).toBeTruthy();
    await expectNoAxeViolations(container);
    fireEvent.click(dialog.getByRole("checkbox", { name: "Also save them in Contacts" }));
    expect((dialog.getByRole("textbox", { name: "Group" }) as HTMLInputElement).value).toBe("Customers");
    fireEvent.change(dialog.getByRole("textbox", { name: "Group" }), { target: { value: "Customers Q4" } });
    fireEvent.click(dialog.getByRole("button", { name: "Import 1 person" }));

    await waitFor(() => expect(onClose).toHaveBeenCalledWith("2 added."));
    expect(onImport).toHaveBeenCalledWith([{ email: "thomas@acme.at", name: null, firstName: "Thomas", lastName: "Huber", birthdate: null, street: null, zip: null, city: null, language: null, externalId: "10871", customerId: null, token: null, fields: { Abteilung: "Service" } }], { sendNow: true, saveToContacts: true, group: "Customers Q4", fileName: "customers.csv" });
  });

  it("says who is left out without names or with a used token, and leaves Contacts out when they are off (W59)", async () => {
    const client = new FakeParticipantsClient();
    render(
      <ImportDialog
        locale="en"
        mode="participants"
        contacts={false}
        read={(source) => client.table("s1", source)}
        check={() => Promise.resolve({ participants: [], duplicates: 0, alreadyInvited: 0, unsubscribed: 0, invalid: [], missingNames: 2, tokensTaken: 1, badBirthdates: 3 })}
        onImport={() => Promise.resolve("")}
        onClose={() => undefined}
      />,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "or paste a table from Excel, the header first" }), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Import people" }));

    expect((await dialog.findByText("without first or last name · skipped")).textContent).toBe("2without first or last name · skipped");
    expect(dialog.getByText("link token not valid or already used · skipped").textContent).toBe("1link token not valid or already used · skipped");
    expect(dialog.getByText("birthdates not readable · added without").textContent).toBe("3birthdates not readable · added without");
    expect(dialog.queryByRole("checkbox", { name: "Also save them in Contacts" })).toBeNull();
  });

  it("asks for an email column instead of the check", async () => {
    const client = new FakeParticipantsClient();
    render(<ImportDialog locale="en" mode="contacts" read={(source) => client.table("s1", source)} onImport={() => Promise.resolve("")} onClose={() => undefined} />);
    fireEvent.change(screen.getByRole("textbox", { name: "or paste a table from Excel, the header first" }), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    const map = within(await screen.findByRole("table", { name: "Which column is what" }));

    choose(map, "E-Mail-Adresse", "Leave out");

    expect(screen.getByRole("alert").textContent).toBe("Choose which column is the email.");
    expect((screen.getByRole("button", { name: "Import 0 contacts" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("One person (W35 c)", () => {
  it("shows the details and history, changes them, says when an address is taken, and turns reminders off", async () => {
    const client = new FakeParticipantsClient();
    const { container } = render(
      <FailureProvider locale="en">
        <PersonPanel client={client} surveyId="s1" participantId="p2" locale="en" timeZone="UTC" status="started" statusText="Started" writeClipboard={() => Promise.resolve()} onClose={() => undefined} onRemove={() => undefined} />
      </FailureProvider>,
    );
    const panel = within(await screen.findByRole("dialog", { name: "Josef Huber" }));

    expect(panel.getAllByRole("textbox").map((box) => (box as HTMLInputElement).value)).toEqual(["josef@acme.at", "Josef", "Huber", "", "", "", "CRM-2", "", "Sales"]);
    expect(panel.getByText("Own token")).toBeTruthy();
    expect((panel.getByRole("textbox", { name: "Department" }) as HTMLInputElement).value).toBe("Sales");
    // The personal link is hidden until Show (AWK-102): it lets anyone answer as this person.
    expect(panel.queryByText("surveys.acme.at/s/kz26b7mq?t=bbb")).toBeNull();
    expect(panel.queryByRole("button", { name: "Copy" })).toBeNull();
    fireEvent.click(panel.getByRole("button", { name: "Show" }));
    expect(panel.getByText("surveys.acme.at/s/kz26b7mq?t=bbb")).toBeTruthy();
    expect(panel.getByRole("button", { name: "Copy" }).getAttribute("aria-describedby")).toBeTruthy();
    expect(panel.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Added by import “customers-q4.csv”14 Oct 07:59",
      "Invitation sent14 Oct 08:00",
      "Reminder 1 sent (automatic)21 Oct 08:00",
      "Next: reminder 2 (automatic)28 Oct 08:00",
    ]);
    await expectNoAxeViolations(container);
    fireEvent.change(panel.getByRole("textbox", { name: "Email" }), { target: { value: "taken@acme.at" } });
    fireEvent.click(panel.getByRole("button", { name: "Save" }));
    expect(await panel.findByText("Someone else in this survey has this address.")).toBeTruthy();
    fireEvent.change(panel.getByRole("textbox", { name: "Email" }), { target: { value: "josef.huber@acme.at" } });
    fireEvent.click(panel.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    fireEvent.click(panel.getByRole("button", { name: "No more reminders" }));

    await waitFor(() => expect(client.calls).toContainEqual(["setRemindersOff", "s1", "p2", true]));
    expect(client.calls).toContainEqual(["change", "s1", "p2", { email: "josef.huber@acme.at", name: null, firstName: "Josef", lastName: "Huber", birthdate: null, street: null, zip: null, city: null, customerId: null, language: "de", externalId: "CRM-2", fields: { department: "Sales" } }]);
  });
});

describe("Reminders and invitations say what really goes out (AWK-100)", () => {
  it("counts only who gets mail, in the singular for one, and names who was left out", async () => {
    const client = new FakeParticipantsClient();
    client.sending = { sending: 1, unsubscribed: 1, notSent: 1 };
    render(
      <FailureProvider locale="en">
        <ParticipantsPanel client={client} surveyId="s1" locale="en" timeZone="UTC" />
      </FailureProvider>,
    );
    const grid = within(await screen.findByRole("grid", { name: "Participants" }));

    fireEvent.click(await grid.findByRole("checkbox", { name: "Select: josef@acme.at" }));
    fireEvent.click(within(screen.getByRole("region", { name: "1 chosen" })).getByRole("button", { name: "Remind now" }));
    expect(within(await screen.findByRole("status")).getByText("Reminder on its way to 1 person. 1 unsubscribed, so left out. 1 not sent the invitation yet, so left out.")).toBeTruthy();

    client.sending = { sending: 0, unsubscribed: 1 };
    fireEvent.click(await grid.findByRole("checkbox", { name: "Select: josef@acme.at" }));
    fireEvent.click(within(screen.getByRole("region", { name: "1 chosen" })).getByRole("button", { name: "Send invitation again" }));
    expect(await screen.findByText("No invitation sent. 1 unsubscribed, so left out.")).toBeTruthy();
  });

  it("counts everyone the invitation went to as sent, says when a waiting one goes out, and says Send for people never sent anything", async () => {
    const client = new FakeParticipantsClient();
    const waiting = { id: "p4", email: "ida@acme.at", name: "Ida Later", language: null, status: "waiting" as const, sentAt: null, reminders: 0, link: "https://surveys.acme.at/s/kz26b7mq?t=ddd", invitedAt: "2026-10-14T07:59:00Z", lastActivity: "2026-10-14T07:59:00Z", lastActivityKind: "invited" as const, sendAt: "2026-10-25T16:43:00Z" };
    client.list = (surveyId) => (client.calls.push(["list", surveyId]), Promise.resolve({ ...sampleList, items: [...sampleList.items, waiting], total: 4, matching: 4, counts: { ...sampleList.counts, waiting: 1 }, sent: 3 }));
    render(<ParticipantsPanel client={client} surveyId="s1" locale="en" timeZone="UTC" now={() => new Date("2026-10-17T12:00:00Z")} />);
    const grid = within(await screen.findByRole("grid", { name: "Participants" }));

    expect(await grid.findByText("Goes out 25 Oct, 16:43")).toBeTruthy();
    expect(grid.getByText("added 14 Oct")).toBeTruthy();
    expect(screen.getByText("sent · 75 %")).toBeTruthy();
    fireEvent.click(grid.getByRole("checkbox", { name: "Select: ida@acme.at" }));
    expect(within(screen.getByRole("region", { name: "1 chosen" })).getByRole("button", { name: "Send invitation" })).toBeTruthy();
  });

  it("offers Send reminder now only to people who got the invitation", async () => {
    const client = new FakeParticipantsClient();
    render(<PersonPanel client={client} surveyId="s1" participantId="p2" locale="en" timeZone="UTC" status="link-only" statusText="Link only" writeClipboard={() => Promise.resolve()} onClose={() => undefined} onRemove={() => undefined} />);
    const panel = within(await screen.findByRole("dialog", { name: "Josef Huber" }));

    expect(panel.queryByRole("button", { name: "Send reminder now" })).toBeNull();
    cleanup();

    render(
      <FailureProvider locale="en">
        <PersonPanel client={client} surveyId="s1" participantId="p2" locale="en" timeZone="UTC" status="sent" statusText="Sent" writeClipboard={() => Promise.resolve()} onClose={() => undefined} onRemove={() => undefined} />
      </FailureProvider>,
    );
    const sent = within(await screen.findByRole("dialog", { name: "Josef Huber" }));
    fireEvent.click(sent.getByRole("button", { name: "Send reminder now" }));
    expect(within(await screen.findByRole("status")).getByText("Reminder on its way to 1 person.")).toBeTruthy();
  });
});

describe("Contacts (W35 d)", () => {
  const surveys = { list: () => Promise.resolve({ items: [{ id: "s1", title: "Customer satisfaction 2026", status: "published" as const, publishedVersion: 1, hasChanges: false, languages: ["de"], createdBy: "Anna", updatedAt: "2026-10-01T00:00:00Z", responses: 3 }], counts: { all: 1, draft: 0, published: 1, closed: 0 }, total: 1 }) };

  it("lists contacts with groups, External ID and who can be invited, and invites the chosen to a survey", async () => {
    const client = new FakeContactsClient();
    const participants = new FakeParticipantsClient();
    const onCount = vi.fn();
    const { container } = render(<ContactsPage client={client} participants={participants} surveys={surveys} locale="en" canEdit onCount={onCount} />);
    const grid = within(await screen.findByRole("grid", { name: "Contacts" }));

    expect(await grid.findByText("CRM-10442")).toBeTruthy();
    expect(grid.getByText("No · unsubscribed 4 Oct")).toBeTruthy();
    expect(grid.getByRole("columnheader", { name: "Department" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("true");
    const groups = within(screen.getByRole("navigation", { name: "Groups" }));
    expect(groups.getByRole("button", { name: /^Key accounts/ })).toBeTruthy();
    expect(groups.getByText("External Person ID")).toBeTruthy();
    await waitFor(() => expect(onCount).toHaveBeenCalledWith(2));
    await expectNoAxeViolations(container);
    fireEvent.click(grid.getByRole("checkbox", { name: "Select: lena@acme.at" }));
    const bar = within(screen.getByRole("region", { name: "1 chosen" }));
    fireEvent.click(bar.getByRole("button", { name: "Export" }));
    await waitFor(() => expect(client.calls).toContainEqual(["exportChosen", ["c1"]]));
    fireEvent.click(bar.getByRole("button", { name: "Invite to a survey…" }));
    fireEvent.click(await screen.findByRole("button", { name: "Invite 1" }));

    await waitFor(() => expect(participants.calls.find(([name]) => name === "invite")).toEqual(["invite", "s1", { participants: [], contactIds: ["c1"] }]));
  });

  it("erases a person found by External ID, with the contact, after naming what goes (W65, AWK-113)", async () => {
    const client = new FakeContactsClient();
    render(
      <FailureProvider locale="en">
        <ContactsPage client={client} participants={new FakeParticipantsClient()} surveys={surveys} locale="en" canEdit canErase />
      </FailureProvider>,
    );
    await screen.findByText("CRM-10442");

    fireEvent.click(screen.getByRole("button", { name: "Erase a person…" }));
    const dialog = within(screen.getByRole("dialog", { name: "Erase a person's data" }));
    expect((dialog.getByRole("button", { name: "Remove the contact" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(dialog.getByRole("textbox", { name: "Email or External ID" }), { target: { value: "nobody@acme.at" } });
    expect(await dialog.findByText("Nothing found for this email or ID.")).toBeTruthy();
    fireEvent.change(dialog.getByRole("textbox", { name: "Email or External ID" }), { target: { value: "CRM-10442" } });
    const found = within(await dialog.findByRole("list", { name: "What Askwerk holds about them" }));
    expect(found.getByText("Customer satisfaction 2026")).toBeTruthy();
    expect(found.getByText("1 response · 1 file")).toBeTruthy();
    expect(found.getByText("Invitations to 3 surveys")).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Erase 2 responses and the contact" }));

    expect(await screen.findByText("Erased. 2 responses are gone.")).toBeTruthy();
    expect(client.calls).toContainEqual(["erase", "CRM-10442", true]);
  });

  it("offers no erasing to people who are not owners or admins", async () => {
    render(<ContactsPage client={new FakeContactsClient()} participants={new FakeParticipantsClient()} surveys={surveys} locale="en" canEdit />);
    await screen.findByText("CRM-10442");

    expect(screen.queryByRole("button", { name: "Erase a person…" })).toBeNull();
  });

  it("filters by group, makes a new group, and adds a contact with an External ID", async () => {
    const client = new FakeContactsClient();
    render(<ContactsPage client={client} participants={new FakeParticipantsClient()} surveys={surveys} locale="en" canEdit />);
    await screen.findByText("CRM-10442");
    const groups = within(screen.getByRole("navigation", { name: "Groups" }));

    fireEvent.click(groups.getByRole("button", { name: /^Key accounts/ }));
    await waitFor(() => expect(client.calls.at(-1)).toEqual(["list", { group: "Key accounts", search: "", offset: 0, limit: 50 }]));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select: lena@acme.at" }));
    expect(screen.getByRole("region", { name: "1 chosen" }).textContent).toContain("1 chosen· group Key accounts");
    fireEvent.click(screen.getByRole("checkbox", { name: "Clear" }));
    fireEvent.click(groups.getByRole("button", { name: "+ New group" }));
    fireEvent.change(groups.getByRole("textbox", { name: "Group" }), { target: { value: "Event Vienna 2026" } });
    fireEvent.submit(groups.getByRole("textbox", { name: "Group" }));
    await waitFor(() => expect(client.calls).toContainEqual(["group", [], "Event Vienna 2026", undefined]));
    expect((await groups.findByRole("button", { name: /^Event Vienna 2026/ })).getAttribute("aria-current")).toBe("true");
    expect(screen.getByText("Nobody is in this group yet: choose contacts and use “Add to group”.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete group" }));
    await waitFor(() => expect(client.calls).toContainEqual(["deleteGroup", "Event Vienna 2026"]));
    await waitFor(() => expect(groups.queryByRole("button", { name: /^Event Vienna 2026/ })).toBeNull());
    expect(groups.getByRole("button", { name: /^All/ }).getAttribute("aria-current")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "+ Add contact" }));
    const dialog = within(screen.getByRole("dialog", { name: "Add contact" }));
    fireEvent.change(dialog.getByRole("textbox", { name: "Email" }), { target: { value: "sarah@acme.at" } });
    fireEvent.change(dialog.getByRole("textbox", { name: "External Person ID" }), { target: { value: "CRM-11003" } });
    fireEvent.change(dialog.getByRole("textbox", { name: "Groups" }), { target: { value: "Key accounts, Event" } });
    fireEvent.click(dialog.getByRole("button", { name: "+ Field" }));
    expect(dialog.getByRole("textbox", { name: "Field name" })).toBeTruthy();
    expect(dialog.getByRole("textbox", { name: "Field value" })).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(client.calls.find(([name]) => name === "create")).toEqual(["create", { email: "sarah@acme.at", name: null, language: null, externalId: "CRM-11003", fields: {}, groups: ["Key accounts", "Event"] }]));
  });
});

describe("Clear the list, choose only what is shown, test a person's link (AWK-130, W73)", () => {
  const renderPanel = (client: FakeParticipantsClient) =>
    render(
      <FailureProvider locale="en">
        <ParticipantsPanel client={client} surveyId="s1" locale="en" timeZone="UTC" />
      </FailureProvider>,
    );

  it("More → Remove everyone… counts first, then removes only who has not answered", async () => {
    const client = new FakeParticipantsClient();
    client.total = 4439;
    renderPanel(client);
    await screen.findByRole("grid", { name: "Participants" });

    fireEvent.click(await screen.findByRole("button", { name: /^More/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Remove everyone…/ }));
    const dialog = within(await screen.findByRole("dialog", { name: "Remove people from this survey?" }));

    expect(client.calls).toContainEqual(["remove", "s1", { all: true }, { check: true }]);
    expect(dialog.getByText("4,438")).toBeTruthy();
    expect(dialog.getByText("have answered")).toBeTruthy();
    expect(dialog.getAllByRole("button").map((button) => button.textContent)).toEqual(["Cancel", "Remove all 4,439", "Remove only unanswered (4,438)"]);
    expect(document.activeElement?.textContent).toBe("Cancel");
    fireEvent.click(dialog.getByRole("button", { name: "Remove only unanswered (4,438)" }));

    await waitFor(() => expect(client.calls).toContainEqual(["remove", "s1", { all: true }, { answered: false }]));
    expect(await screen.findByText("4,438 removed. 1 kept, because they have responded.")).toBeTruthy();
  });

  it("Remove all takes those who answered too and says their responses stay; Cancel removes nobody", async () => {
    const client = new FakeParticipantsClient();
    renderPanel(client);
    await screen.findByRole("grid", { name: "Participants" });

    fireEvent.click(await screen.findByRole("button", { name: /^More/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Remove everyone…/ }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(client.calls.filter(([name, , , options]) => name === "remove" && options !== undefined && !("check" in (options as object)))).toEqual([]);

    fireEvent.click(await screen.findByRole("button", { name: /^More/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Remove everyone…/ }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove all 3" }));

    await waitFor(() => expect(client.calls).toContainEqual(["remove", "s1", { all: true }, { answered: true }]));
    expect(await screen.findByText("3 removed. 1 response stays in Results without the person.")).toBeTruthy();
  });

  it("Select all with a search sends the search along, so nobody outside it is reached", async () => {
    const client = new FakeParticipantsClient();
    client.total = 640;
    renderPanel(client);
    await screen.findByRole("grid", { name: "Participants" });

    fireEvent.change(await screen.findByRole("searchbox", { name: "Search name, email, field…" }), { target: { value: "huber" } });
    await waitFor(() => expect(client.calls).toContainEqual(["list", "s1", expect.objectContaining({ search: "huber" })]));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select this page" }));
    fireEvent.click(screen.getByRole("button", { name: "Select all 640" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, remove" }));

    await waitFor(() => expect(client.calls).toContainEqual(["remove", "s1", { all: true, search: "huber" }]));
  });

  it("opens the person's link to test it, on this address, in their language", async () => {
    render(<PersonPanel client={new FakeParticipantsClient()} surveyId="s1" participantId="p2" locale="en" timeZone="UTC" statusText="Started" writeClipboard={() => Promise.resolve()} onClose={() => undefined} onRemove={() => undefined} />);
    const panel = within(await screen.findByRole("dialog", { name: "Josef Huber" }));
    const test = panel.getByRole("link", { name: "Test as this person ↗" });

    expect(test.getAttribute("href")).toBe("/s/s1?t=bbb&test&lang=de");
    expect(test.getAttribute("target")).toBe("_blank");
  });
});

describe("A person's answers (AWK-136, W75)", () => {
  const response = {
    id: "r1",
    status: "complete" as const,
    version: 2,
    language: "en",
    startedAt: "2026-12-21T13:37:00Z",
    completedAt: "2026-12-21T13:40:00Z",
    durationSeconds: 180,
    answers: [
      { id: "q1", variable: "Q1", text: "How clean was the branch?", value: "4" },
      { id: "q2", variable: "Q2", text: "How likely would you recommend us?", value: "9" },
      { id: "q3", variable: "Q3", text: "Your phone number", value: "0664/5512090" },
      { id: "q4", variable: "Q4", text: "What should your branch do next?", value: "More evenings" },
      { id: "q5", variable: "Q5", text: "Anything else?", value: null },
    ],
    person: { participantId: "p2", name: "Josef Huber", email: "josef@acme.at" },
  };

  it("shows the answers in short, folds the details away, and See all answers opens the response", async () => {
    const client = new FakeParticipantsClient();
    client.detail = () => Promise.resolve({ ...sampleDetail, responseId: "r1", anonymous: false });
    const onSeeAnswers = vi.fn();
    render(<PersonPanel client={client} surveyId="s1" participantId="p2" locale="en" timeZone="UTC" status="answered" statusText="Answered" writeClipboard={() => Promise.resolve()} onClose={() => undefined} onRemove={() => undefined} loadResponse={() => Promise.resolve(response)} onSeeAnswers={onSeeAnswers} />);
    const answers = within(await screen.findByRole("region", { name: "Answers" }));

    expect(answers.getByText(/Complete/).closest("p")?.textContent).toContain("4 of 5 questions · 3 min");
    expect(answers.getByText("Version 2")).toBeTruthy();
    expect(answers.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["How clean was the branch?4", "How likely would you recommend us?9", "Your phone number0664/5512090"]);
    expect(answers.getByText("and 1 more")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Email" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Email, name, address/ }));
    expect(screen.getByRole("textbox", { name: "Email" })).toBeTruthy();

    fireEvent.click(answers.getByRole("button", { name: "See all answers →" }));
    expect(onSeeAnswers).toHaveBeenCalledWith("r1");
    await expectNoAxeViolations(document.body);
  });

  it("offers the answers so far to someone who started, and says an anonymous survey shows none", async () => {
    const client = new FakeParticipantsClient();
    client.detail = () => Promise.resolve({ ...sampleDetail, responseId: "r1", anonymous: false });
    const { unmount } = render(<PersonPanel client={client} surveyId="s1" participantId="p2" locale="de" timeZone="UTC" status="started" statusText="Gestartet" writeClipboard={() => Promise.resolve()} onClose={() => undefined} onRemove={() => undefined} loadResponse={() => Promise.resolve({ ...response, status: "partial" as const, completedAt: null })} onSeeAnswers={() => undefined} />);
    const answers = within(await screen.findByRole("region", { name: "Antworten" }));
    expect(answers.getByText(/Nicht fertig/).closest("p")?.textContent).toContain("bisher 4 von 5 Fragen");
    expect(answers.getByRole("button", { name: "Bisherige Antworten ansehen →" })).toBeTruthy();
    // Someone who started still has their details open.
    expect(screen.getByRole("textbox", { name: "E-Mail" })).toBeTruthy();
    unmount();

    client.detail = () => Promise.resolve({ ...sampleDetail, responseId: null, anonymous: true });
    render(<PersonPanel client={client} surveyId="s1" participantId="p2" locale="en" timeZone="UTC" status="answered" statusText="Answered" writeClipboard={() => Promise.resolve()} onClose={() => undefined} onRemove={() => undefined} loadResponse={() => Promise.resolve(response)} onSeeAnswers={() => undefined} />);
    expect((await screen.findByRole("region", { name: "Answers" })).textContent).toContain("This survey is anonymous");
  });

  it("opens the person's panel from Open in Participants, and See all answers goes to Results", async () => {
    const client = new FakeParticipantsClient();
    client.detail = (_surveyId: string, participantId: string) => Promise.resolve({ ...sampleDetail, id: participantId, email: "anna@acme.at", responseId: "r1", anonymous: false });
    const onSeeAnswers = vi.fn();
    render(<ParticipantsPanel client={client} surveyId="s1" locale="en" timeZone="UTC" initialPerson="p1" loadResponse={() => Promise.resolve(response)} onSeeAnswers={onSeeAnswers} />);
    const dialog = await screen.findByRole("dialog");

    expect(client.calls).toContainEqual(["list", "s1", { search: "anna@acme.at", limit: 50 }]);
    fireEvent.click(await within(dialog).findByRole("button", { name: "See all answers →" }));
    expect(onSeeAnswers).toHaveBeenCalledWith("p1", "r1");
  });

  it("shows no answers to someone who has not started", async () => {
    render(<PersonPanel client={new FakeParticipantsClient()} surveyId="s1" participantId="p2" locale="en" timeZone="UTC" status="sent" statusText="Sent" writeClipboard={() => Promise.resolve()} onClose={() => undefined} onRemove={() => undefined} loadResponse={() => Promise.resolve(response)} onSeeAnswers={() => undefined} />);
    await screen.findByRole("textbox", { name: "Email" });

    expect(screen.queryByRole("region", { name: "Answers" })).toBeNull();
  });
});

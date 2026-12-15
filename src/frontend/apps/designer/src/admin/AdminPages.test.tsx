// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type InstallationClient, type OrganisationClient } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render as renderPlain, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdministratorsPage, InstallationPage, OrganisationPage, OrganisationsPage } from "./AdminPages";
import { TemplatesPage } from "./TemplatesPage";
import { FailureProvider } from "../shell/failure";

// Every page here runs in the shell, which shows toasts (W71).
const render = (ui: ReactElement<{ locale?: "de" | "en" }>) => renderPlain(<FailureProvider locale={ui.props.locale ?? "en"}>{ui}</FailureProvider>);

afterEach(cleanup);

const trace = "4bf92f3577b34da6a3ce929d0e0e4736";
const rejected = (error: ApiError) => {
  const answer = Promise.reject(error);
  answer.catch(() => undefined);
  return answer;
};

function organisationClient(role = "owner", contacts: { contactsOn?: boolean; contactsSetBy?: string | null; isPartner?: boolean; members?: number; surveys?: number; logo?: string | null } = {}) {
  const calls: unknown[][] = [];
  let logo = contacts.logo ?? null;
  const client: OrganisationClient = {
    get: () => Promise.resolve({ id: "t1", name: "Acme GmbH", slug: "acme", createdAt: "2026-10-12T10:00:00Z", members: 12, surveys: 24, role, timeZone: "Europe/Vienna", contactsOn: true, contactsSetBy: null, isPartner: false, ...contacts, logo }),
    uploadLogo: (file) => (calls.push(["uploadLogo", file.name]), file.name === "huge.png" ? rejected(new ApiError(400, trace, "invalid", { errors: { file: ["file-too-large"] } })) : ((logo = "a1"), Promise.resolve())),
    removeLogo: () => (calls.push(["removeLogo"]), (logo = null), Promise.resolve()),
    setContacts: (on) => (calls.push(["contacts", on]), Promise.resolve()),
    change: (name, slug) => (calls.push(["change", name, slug]), slug === "taken" ? rejected(new ApiError(400, trace, "invalid", { errors: { slug: ["slug-taken"] } })) : Promise.resolve()),
    transfer: (userId) => (calls.push(["transfer", userId]), Promise.resolve()),
    remove: () => (calls.push(["remove"]), Promise.resolve()),
    previewRetention: (months) => (calls.push(["previewRetention", months]), Promise.resolve({ responses: months === 6 ? 132 : 0, surveys: 4, files: 9 })),
    setRetention: (months) => (calls.push(["setRetention", months]), Promise.resolve()),
  };

  return { client, calls };
}

const members = { list: () => Promise.resolve({ members: [{ id: "u1", name: "Anna Berger", email: "anna@acme.at", role: "owner" as const, twoFactor: true, lastSignInAt: null, you: true }, { id: "u2", name: "Ben Huber", email: "ben@acme.at", role: "editor" as const, twoFactor: false, lastSignInAt: null, you: false }], invitations: [], canManageOwners: true, emailReady: false }) };

describe("Organisation page (AWK-38, W29)", () => {
  it("keeps responses for a period: a shorter one asks what goes tonight, a longer one just saves (W65, AWK-113)", async () => {
    const { client, calls } = organisationClient();
    const { container } = render(<OrganisationPage client={client} members={members} locale="en" onDeleted={vi.fn()} />);
    const privacy = within(await screen.findByRole("region", { name: "Privacy" }));
    const pick = (option: string) => {
      const button = privacy.getByRole("button", { name: /^Keep responses( |$)/ });
      expect(button.getAttribute("aria-haspopup")).toBe("listbox");
      fireEvent.click(button);
      fireEvent.click(screen.getByRole("option", { name: option }));
    };

    pick("1 year");
    await waitFor(() => expect(calls).toContainEqual(["setRetention", 12]));
    pick("6 months");
    const ask = within(await privacy.findByRole("group", { name: "Delete 132 responses tonight?" }));
    expect(ask.getByText("They are from 4 surveys and older than 6 months, with 9 uploaded files. This cannot be undone.")).toBeTruthy();
    await expectNoAxeViolations(container);
    fireEvent.click(ask.getByRole("button", { name: "Cancel" }));
    expect(calls).not.toContainEqual(["setRetention", 6]);
    pick("6 months");
    fireEvent.click(await privacy.findByRole("button", { name: "Keep 6 months and delete them" }));
    await waitFor(() => expect(calls).toContainEqual(["setRetention", 6]));
    expect(calls.filter(([name]) => name === "previewRetention")).toEqual([["previewRetention", 12], ["previewRetention", 6], ["previewRetention", 6]]);
  });

  it("shows the retention period read-only to admins", async () => {
    const { client } = organisationClient("admin", { keepResponsesMonths: 24 } as never);
    render(<OrganisationPage client={client} members={members} locale="de" onDeleted={vi.fn()} />);
    const privacy = within(await screen.findByRole("region", { name: "Datenschutz" }));

    expect(privacy.getByText("2 Jahre")).toBeTruthy();
    expect(privacy.queryByRole("button", { name: /Antworten aufbewahren/ })).toBeNull();
  });

  it("uploads, replaces and removes the logo, says when a file does not fit, and the sidebar follows (AWK-102)", async () => {
    const { client, calls } = organisationClient();
    const changed = vi.fn();
    const { container } = render(<OrganisationPage client={client} members={members} locale="en" onDeleted={vi.fn()} onRenamed={changed} />);
    const logo = within(await screen.findByRole("region", { name: "Logo" }));

    expect(logo.getByText("No logo yet")).toBeTruthy();
    fireEvent.change(logo.getByLabelText("Upload logo…"), { target: { files: [new File(["x"], "huge.png", { type: "image/png" })] } });
    expect(await logo.findByText("This file is too large: up to 5 MB.")).toBeTruthy();
    fireEvent.change(logo.getByLabelText("Upload logo…"), { target: { files: [new File(["x"], "acme.png", { type: "image/png" })] } });

    expect(await logo.findByRole("img", { name: "Logo of Acme GmbH" })).toBeTruthy();
    expect((logo.getByRole("img", { name: "Logo of Acme GmbH" }) as HTMLImageElement).getAttribute("src")).toBe("/api/app/organisation/logos/t1?v=a1");
    expect(logo.getByLabelText("Replace…")).toBeTruthy();
    await waitFor(() => expect(changed).toHaveBeenCalled());
    await expectNoAxeViolations(container);
    fireEvent.click(logo.getByRole("button", { name: "Remove" }));
    expect(await logo.findByText("No logo yet")).toBeTruthy();
    expect(calls).toEqual([["uploadLogo", "huge.png"], ["uploadLogo", "acme.png"], ["removeLogo"]]);
  });

  it("shows the logo read-only to people who may not change it", async () => {
    render(<OrganisationPage client={organisationClient("editor", { logo: "a1" }).client} members={members} locale="en" onDeleted={vi.fn()} />);
    const logo = within(await screen.findByRole("region", { name: "Logo" }));

    expect(logo.getByRole("img", { name: "Logo of Acme GmbH" })).toBeTruthy();
    expect(logo.queryByLabelText("Replace…")).toBeNull();
    expect(logo.queryByRole("button", { name: "Remove" })).toBeNull();
  });

  it("renames the organisation, explains a taken short name, and shows the time zone", async () => {
    const { client, calls } = organisationClient();
    const renamed = vi.fn();
    const { container } = render(<OrganisationPage client={client} members={members} locale="en" onDeleted={vi.fn()} onRenamed={renamed} />);
    const name = await screen.findByRole("textbox", { name: "Name" });

    expect(screen.getByText("Acme GmbH · since 12 Oct 2026 · 12 members · 24 surveys")).toBeTruthy();
    expect(screen.getByText("Europe/Vienna")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Short name" }), { target: { value: "taken" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Another organisation uses this short name.")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Short name" }), { target: { value: "acme" } });
    fireEvent.change(name, { target: { value: "Acme Holding" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(calls).toContainEqual(["change", "Acme Holding", "acme"]));
    // The sidebar reads the new name (AWK-99).
    await waitFor(() => expect(renamed).toHaveBeenCalled());
    await expectNoAxeViolations(container);
  });

  it("counts one member and one survey in the singular", async () => {
    render(<OrganisationPage client={organisationClient("owner", { members: 1, surveys: 1 }).client} members={members} locale="en" onDeleted={vi.fn()} />);

    expect(await screen.findByText("Acme GmbH · since 12 Oct 2026 · 1 member · 1 survey")).toBeTruthy();
  });

  it("switches Contacts off, and a partner decides it for its customers (W59)", async () => {
    const { client, calls } = organisationClient("owner", { isPartner: true });
    const changed = vi.fn();
    const { container } = render(<OrganisationPage client={client} members={members} locale="en" onDeleted={vi.fn()} onContactsChanged={changed} />);

    fireEvent.click(await screen.findByRole("checkbox", { name: /Contacts/ }));

    expect(screen.getByText("Also applies to your customers.")).toBeTruthy();
    await waitFor(() => expect(calls).toContainEqual(["contacts", false]));
    expect(changed).toHaveBeenCalled();
    await expectNoAxeViolations(container);
    cleanup();

    render(<OrganisationPage client={organisationClient("owner", { contactsOn: false, contactsSetBy: "Northwind Partners" }).client} members={members} locale="en" onDeleted={vi.fn()} />);
    const box = (await screen.findByRole("checkbox", { name: /Contacts/ })) as HTMLInputElement;

    expect([box.checked, box.disabled]).toEqual([false, true]);
    expect(screen.getByText("Set by Northwind Partners")).toBeTruthy();
    expect(screen.getByText("Your partner decides this for you.")).toBeTruthy();
  });

  it("hands ownership to another member and deletes the organisation, for owners only", async () => {
    const { client, calls } = organisationClient();
    const onDeleted = vi.fn();
    render(<OrganisationPage client={client} members={members} locale="en" onDeleted={onDeleted} />);

    fireEvent.click(await screen.findByRole("button", { name: "Transfer…" }));
    const dialog = within(screen.getByRole("dialog", { name: "Transfer ownership" }));
    fireEvent.click(dialog.getByRole("button", { name: /^New owner/ }));
    fireEvent.click(await screen.findByRole("option", { name: "Ben Huber" }));
    fireEvent.click(dialog.getByRole("button", { name: "Transfer" }));
    await waitFor(() => expect(calls).toContainEqual(["transfer", "u2"]));
    fireEvent.click(screen.getByRole("button", { name: "Delete…" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Delete organisation" })).getByRole("button", { name: "Delete organisation" }));

    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    cleanup();
    render(<OrganisationPage client={organisationClient("admin").client} members={members} locale="en" onDeleted={vi.fn()} />);
    await screen.findByRole("textbox", { name: "Name" });
    expect(screen.queryByRole("button", { name: "Delete…" })).toBeNull();
  });
});

function installationClient() {
  const calls: unknown[][] = [];
  const client: InstallationClient = {
    info: () =>
      Promise.resolve({ name: "Acme Surveys", baseAddress: "https://surveys.acme.at", defaultLanguage: "de", timeZone: "Europe/Vienna", emailConfigured: true, version: "1.4.0", smtpHost: "smtp.acme.at", smtpPort: 587, smtpUserName: "surveys@acme.at", smtpPasswordSet: true, smtpSender: "surveys@acme.at", smtpPlain: false, locked: ["baseAddress", "timeZone"] }),
    organisations: () =>
      Promise.resolve({
        items: [
          { id: "t1", name: "Acme GmbH", slug: "acme", owner: "Anna Berger", members: 12, surveys: 24, responses: 1790, createdAt: "2026-10-12T10:00:00Z", status: "active" as const },
          { id: "t2", name: "Test lab", slug: "test", owner: null, members: 0, surveys: 0, responses: 0, createdAt: "2026-10-15T10:00:00Z", status: "suspended" as const },
          { id: "t5", name: "Northwind Partners GmbH", slug: "northwind", owner: "Anna Berger", members: 3, surveys: 2, responses: 10, createdAt: "2026-10-02T10:00:00Z", status: "active" as const, isPartner: true, customers: 1 },
          { id: "t6", name: "Acme Insurance", slug: "acme-insurance", owner: "Maria Huber", members: 3, surveys: 4, responses: 612, createdAt: "2026-10-03T10:00:00Z", status: "active" as const, partnerId: "t5", partnerName: "Northwind Partners GmbH" },
          { id: "t4", name: "Old lab", slug: "old", owner: "Anna Berger", members: 6, surveys: 4, responses: 0, createdAt: "2026-10-01T10:00:00Z", status: "deleted" as const, removesAt: new Date(Date.now() + 28.5 * 86_400_000).toISOString() },
        ],
        members: 12,
        surveys: 24,
        recentResponses: 3412,
      }),
    createOrganisation: (name, slug, owner) => (calls.push(["create", name, slug, owner]), Promise.resolve({ id: "t3", ownerJoined: false, invitationLink: "https://surveys.acme.at/join/abc", invitationSent: false })),
    suspend: (id) => (calls.push(["suspend", id]), Promise.resolve()),
    resume: (id) => (calls.push(["resume", id]), Promise.resolve()),
    deleteOrganisation: (id) => (calls.push(["delete", id]), Promise.resolve()),
    restore: (id) => (calls.push(["restore", id]), Promise.resolve()),
    removal: () => Promise.resolve({ surveys: 4, responses: 0, members: 6, other: 3 }),
    removeData: (id, slug) => (calls.push(["removeData", id, slug]), Promise.resolve()),
    change: (settings) => (calls.push(["change", settings]), Promise.resolve()),
    testEmail: (email) => (calls.push(["test", email]), Promise.resolve("anna@acme.at")),
    administrators: () => Promise.resolve([{ id: "u1", name: "Anna Berger", email: "anna@acme.at", me: true }]),
    addAdministrator: (email) => (calls.push(["add", email]), email === "nobody@acme.at" ? rejected(new ApiError(404, trace, "user-not-found", { code: "user-not-found" })) : Promise.resolve()),
    removeAdministrator: (userId) => (calls.push(["remove", userId]), rejected(new ApiError(409, trace, "last-admin", { code: "last-admin" }))),
    markPartner: (id, isPartner) => (calls.push(["markPartner", id, isPartner]), id === "t5" && !isPartner ? rejected(new ApiError(409, trace, "has-customers", { code: "has-customers" })) : Promise.resolve()),
    supportedBy: (id, partnerId) => (calls.push(["supportedBy", id, partnerId]), Promise.resolve()),
  };

  return { client, calls };
}

describe("This Askwerk (AWK-38, W29)", () => {
  it("marks partners and chooses who supports an organisation (W52, AWK-85)", async () => {
    const { client, calls } = installationClient();
    render(<OrganisationsPage client={client} locale="en" />);
    const grid = within(await screen.findByRole("grid", { name: "Organisations" }));

    expect(grid.getByRole("switch", { name: "Partner: Northwind Partners GmbH" }).getAttribute("aria-checked")).toBe("true");
    expect(grid.getByRole("switch", { name: "Partner: Acme Insurance" }).hasAttribute("disabled")).toBe(true);
    expect(grid.getByText("1 customer")).toBeTruthy();
    expect(grid.getByRole("button", { name: /^Supported by, for Acme Insurance/ }).textContent).toContain("Northwind Partners GmbH");
    fireEvent.click(grid.getByRole("switch", { name: "Partner: Test lab" }));
    await waitFor(() => expect(calls).toContainEqual(["markPartner", "t2", true]));
    fireEvent.click(grid.getByRole("button", { name: /^Supported by, for Acme GmbH/ }));
    fireEvent.click(await screen.findByRole("option", { name: "Northwind Partners GmbH" }));
    await waitFor(() => expect(calls).toContainEqual(["supportedBy", "t1", "t5"]));
    fireEvent.click(grid.getByRole("switch", { name: "Partner: Northwind Partners GmbH" }));

    expect(await screen.findByText("A partner with customers stays one. End its partnerships first.")).toBeTruthy();
  });

  it("lists every organisation with totals, creates one and gives the owner's link, suspends and resumes", async () => {
    const { client, calls } = installationClient();
    const { container } = render(<OrganisationsPage client={client} locale="en" />);
    const grid = within(await screen.findByRole("grid", { name: "Organisations" }));

    expect(grid.getByText("Acme GmbH")).toBeTruthy();
    expect(grid.getByText("Invited")).toBeTruthy();
    // The same initials as the sidebar (AWK-100).
    expect(grid.getByText("AG")).toBeTruthy();
    expect(screen.getByText("3,412")).toBeTruthy();
    await expectNoAxeViolations(container);
    fireEvent.click(screen.getByRole("button", { name: "New organisation" }));
    const dialog = within(screen.getByRole("dialog", { name: "New organisation" }));
    fireEvent.change(dialog.getByRole("textbox", { name: "Name" }), { target: { value: "Falke & Co" } });
    // The short name fills in while typing (AWK-100), and a hand-typed one stays.
    expect((dialog.getByRole("textbox", { name: "Short name" }) as HTMLInputElement).value).toBe("falke-co");
    fireEvent.change(dialog.getByRole("textbox", { name: "Short name" }), { target: { value: "falke" } });
    fireEvent.change(dialog.getByRole("textbox", { name: "Name" }), { target: { value: "Falke & Co" } });
    fireEvent.change(dialog.getByRole("textbox", { name: /First owner/ }), { target: { value: "clara@falke.at" } });
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));
    expect(await screen.findByText("https://surveys.acme.at/join/abc")).toBeTruthy();
    expect(calls).toContainEqual(["create", "Falke & Co", "falke", "clara@falke.at"]);
    fireEvent.click(grid.getByRole("button", { name: "Resume: Test lab" }));

    await waitFor(() => expect(calls).toContainEqual(["resume", "t2"]));
  });

  it("adds administrators by email, says when there is no such account, and keeps the last", async () => {
    const { client, calls } = installationClient();
    render(<AdministratorsPage client={client} locale="en" />);
    await screen.findByText("anna@acme.at");

    fireEvent.change(screen.getByRole("textbox", { name: "Email of an existing account" }), { target: { value: "nobody@acme.at" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText("No account with this email. They need to join an organisation first.")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: /^Remove: / })[0]!);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" }));

    expect(await screen.findByText("The last administrator stays.")).toBeTruthy();
    expect(calls).toContainEqual(["add", "nobody@acme.at"]);
    const toast = screen.getAllByRole("alert").find((each) => each.textContent?.includes("The administrator was not removed"))!;
    expect(toast.textContent).toContain("Reference 4BF92F35");
  });

  it("says why the organisations did not load, and tries again", async () => {
    const { client } = installationClient();
    const organisations = client.organisations;
    client.organisations = () => rejected(new ApiError(500, trace, "boom"));
    render(<OrganisationsPage client={client} locale="de" />);

    const failed = await screen.findByRole("alert");
    expect(failed.textContent).toContain("Die Organisationen wurden nicht geladen");
    expect(failed.textContent).toContain("4BF92F35");
    client.organisations = organisations;
    fireEvent.click(screen.getByRole("button", { name: "Erneut versuchen" }));
    await screen.findByRole("grid", { name: "Organisationen" });
  });

  it("keeps a deleted organisation 30 days: restores it, or removes its data once the short name is typed (AWK-39)", async () => {
    const { client, calls } = installationClient();
    render(<OrganisationsPage client={client} locale="en" />);
    const grid = within(await screen.findByRole("grid", { name: "Organisations" }));

    expect(grid.getByText("Deleted")).toBeTruthy();
    expect(grid.getByText("29 days left")).toBeTruthy();
    fireEvent.click(grid.getByRole("button", { name: "Restore: Old lab" }));
    await waitFor(() => expect(calls).toContainEqual(["restore", "t4"]));
    fireEvent.click(grid.getByRole("button", { name: "Remove data: Old lab" }));
    const dialog = within(screen.getByRole("dialog", { name: "Remove Old lab's data now?" }));
    expect(await dialog.findByText("Members and invitations")).toBeTruthy();
    const remove = dialog.getByRole("button", { name: "Remove data" });
    expect(remove.hasAttribute("disabled")).toBe(true);
    fireEvent.change(dialog.getByRole("textbox", { name: "Type the short name old to confirm" }), { target: { value: "old" } });
    fireEvent.click(remove);

    await waitFor(() => expect(calls).toContainEqual(["removeData", "t4", "old"]));
    expect(await screen.findByText("The data of Old lab is removed.")).toBeTruthy();
  });

  it("saves the installation's settings, tests the email and shows what the configuration locks (AWK-39)", async () => {
    const { client, calls } = installationClient();
    const { container } = render(<InstallationPage client={client} locale="en" />);
    const name = await screen.findByRole("textbox", { name: "Name" });

    expect(screen.getAllByText("Set in configuration")).toHaveLength(2);
    expect(screen.getByDisplayValue("Europe/Vienna").hasAttribute("readonly")).toBe(true);
    expect(screen.getByPlaceholderText("Unchanged")).toBeTruthy();
    await expectNoAxeViolations(container);
    fireEvent.click(screen.getByRole("button", { name: "Send a test email" }));
    expect(await screen.findByText(/Sent to anna@acme\.at at/)).toBeTruthy();
    fireEvent.change(name, { target: { value: "Acme Umfragen" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(calls).toContainEqual(["change", { name: "Acme Umfragen", defaultLanguage: "de", timeZone: "Europe/Vienna", smtpHost: "smtp.acme.at", smtpPort: 587, smtpUserName: "surveys@acme.at", smtpPassword: null, smtpSender: "surveys@acme.at", smtpPlain: false }]),
    );
    expect(calls).toContainEqual(["test", { host: "smtp.acme.at", port: 587, userName: "surveys@acme.at", password: null, sender: "surveys@acme.at", plain: false }]);
    // Plain mail only when ticked (AWK-102).
    fireEvent.click(screen.getByRole("checkbox", { name: /Send without encryption/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.filter(([name]) => name === "change").at(-1)?.[1]).toMatchObject({ smtpPlain: true }));
  });

  it("turns Save off when the configuration sets everything, and notes the lock below the email fields (AWK-100)", async () => {
    const { client } = installationClient();
    const info = await client.info();
    render(<InstallationPage client={{ ...client, info: () => Promise.resolve({ ...info, locked: ["name", "defaultLanguage", "timeZone", "email", "baseAddress"] }) }} locale="en" />);
    const sender = await screen.findByRole("textbox", { name: "Sender" });

    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
    expect(sender.hasAttribute("readonly")).toBe(true);
    const notes = screen.getAllByText("Set in configuration");
    const emailNote = notes.find((note) => note.closest("section")?.contains(sender))!;
    expect(sender.compareDocumentPosition(emailNote) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("Survey kits (AWK-38, W29, W49c)", () => {
  it("shows a partner's kits read-only with its name, uses and copies them, and offers ours in a partner (W52)", async () => {
    const calls: unknown[][] = [];
    const client = {
      listTemplates: () =>
        Promise.resolve([
          { id: "k1", scope: "partner" as const, name: "Customer satisfaction", names: null, questions: 8, languages: ["de"], from: "Northwind Partners", theme: { id: "t1", name: "Panorama", accent: "#1f5f8b" } },
          { id: "k2", scope: "organisation" as const, name: "Claims follow-up", names: null, questions: 5, languages: ["de"], offered: false },
        ]),
      listSamples: () => Promise.resolve([]),
      create: (survey: unknown) => (calls.push(["create", survey]), Promise.resolve("s9")),
      createSample: () => Promise.resolve("s8"),
      deleteTemplate: () => Promise.resolve(),
      editTemplate: (id: string) => (calls.push(["edit", id]), Promise.resolve({ id, surveyId: "e1" })),
      copyTemplate: (id: string, language: string) => (calls.push(["copy", id, language]), Promise.resolve({ id: "c1", surveyId: "e2" })),
      newTemplate: () => Promise.resolve({ id: "n1", surveyId: "e3" }),
      offerTemplate: (id: string, offered: boolean) => (calls.push(["offer", id, offered]), Promise.resolve()),
    };
    const onOpen = vi.fn();
    const { container } = render(<TemplatesPage client={client} locale="en" canEdit onOpen={onOpen} organisation="Acme Insurance" />);
    const grid = within(await screen.findByRole("grid", { name: "Survey kits" }));
    const partnerRow = within(grid.getByRole("row", { name: /Customer satisfaction/ }));

    expect(partnerRow.getByText("Northwind Partners", { selector: ".partner-chip" })).toBeTruthy();
    expect(partnerRow.queryByRole("button", { name: /^Delete/ })).toBeNull();
    expect(partnerRow.queryByRole("button", { name: /^Edit/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Northwind Partners 1" })).toBeTruthy();
    await expectNoAxeViolations(container);
    fireEvent.click(partnerRow.getByRole("button", { name: "Use kit Customer satisfaction" }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("s9"));
    fireEvent.click(partnerRow.getByRole("button", { name: "Make a copy of Customer satisfaction" }));
    await waitFor(() => expect(calls).toContainEqual(["copy", "k1", "en"]));
    fireEvent.click(grid.getByRole("switch", { name: "Offer Claims follow-up to customers" }));

    await waitFor(() => expect(calls).toContainEqual(["offer", "k2", true]));
  });

  it("lists Askwerk's, the organisation's and the samples, starts a survey from one and deletes the organisation's", async () => {
    const calls: unknown[][] = [];
    const client = {
      listTemplates: () =>
        Promise.resolve([
          { id: "askwerk:nps-short", scope: "askwerk" as const, name: null, names: { en: "NPS, short", de: "NPS, kurz" }, questions: 3, languages: ["de", "en"] },
          { id: "7f1c", scope: "organisation" as const, name: "Acme check-in", names: null, questions: 14, languages: ["de"] },
        ]),
      listSamples: () => Promise.resolve([{ id: "cafe", names: { en: "Café visit" }, kind: {}, features: {}, look: "atelier", tokens: {} as never, languages: ["de", "en"], questions: 7, responses: 86, preview: { question: {}, choices: [] } }]),
      create: (survey: unknown) => (calls.push(["create", survey]), Promise.resolve("s9")),
      createSample: (id: string, title: string) => (calls.push(["sample", id, title]), Promise.resolve("s8")),
      deleteTemplate: (id: string) => (calls.push(["delete", id]), Promise.resolve()),
      editTemplate: (id: string) => (calls.push(["edit", id]), Promise.resolve({ id, surveyId: "e1" })),
      copyTemplate: (id: string, language: string) => (calls.push(["copy", id, language]), Promise.resolve({ id: "c1", surveyId: "e2" })),
      newTemplate: (name: string, language: string) => (calls.push(["new", name, language]), Promise.resolve({ id: "n1", surveyId: "e3" })),
    };
    const onOpen = vi.fn();
    render(<TemplatesPage client={client} locale="en" canEdit onOpen={onOpen} />);
    const grid = within(await screen.findByRole("grid", { name: "Survey kits" }));

    expect(grid.getByText("NPS, short")).toBeTruthy();
    fireEvent.click(grid.getByRole("button", { name: "Use kit Café visit" }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("s8"));
    fireEvent.click(grid.getByRole("button", { name: "Use kit NPS, short" }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("s9"));
    fireEvent.click(grid.getByRole("button", { name: /^Delete: / }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(calls).toContainEqual(["delete", "7f1c"]));
    expect(calls).toContainEqual(["create", { title: "NPS, short", languages: [], defaultLanguage: "", templateId: "askwerk:nps-short" }]);
  });

  it("edits our kits in the designer, copies Askwerk's to ours, and shows them as cards (W32)", async () => {
    const calls: unknown[][] = [];
    const look = (await import("@askwerk/schema")).themePresets[0]!.tokens;
    const client = {
      listTemplates: () =>
        Promise.resolve([
          { id: "askwerk:nps-short", scope: "askwerk" as const, name: null, names: { en: "NPS, short" }, questions: 3, languages: ["de", "en"], front: { title: { en: "How likely?" }, text: null, defaultLanguage: "en", look } },
          { id: "7f1c", scope: "organisation" as const, name: "Acme check-in", names: null, questions: 14, languages: ["de"], front: { title: { de: "Willkommen bei Acme" }, text: null, defaultLanguage: "de", look, lookName: "Minimal" } },
        ]),
      listSamples: () => Promise.resolve([]),
      create: () => Promise.resolve("s9"),
      createSample: () => Promise.resolve("s8"),
      deleteTemplate: () => Promise.resolve(),
      editTemplate: (id: string) => (calls.push(["edit", id]), Promise.resolve({ id, surveyId: "e1" })),
      copyTemplate: (id: string, language: string) => (calls.push(["copy", id, language]), Promise.resolve({ id: "c1", surveyId: "e2" })),
      newTemplate: (name: string, language: string) => (calls.push(["new", name, language]), Promise.resolve({ id: "n1", surveyId: "e3" })),
    };
    const onOpen = vi.fn();
    const { container } = render(<TemplatesPage client={client} locale="en" canEdit onOpen={onOpen} userId="u1" organisation="Acme GmbH" />);
    await screen.findByRole("grid", { name: "Survey kits" });

    // Without a theme of its own, ours names the default theme it draws in, like Askwerk's (AWK-99).
    expect(within(screen.getByRole("row", { name: /Acme check-in/ })).getByText("Minimal")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search kits" }), { target: { value: "zzz" } });
    expect(screen.getByText("No kit matches “zzz”.")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search kits" }), { target: { value: "" } });
    const again = within(screen.getByRole("grid", { name: "Survey kits" }));
    fireEvent.click(again.getByRole("button", { name: "Edit Acme check-in" }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("e1"));
    fireEvent.click(again.getByRole("button", { name: "Copy NPS, short to our kits" }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("e2"));
    expect(calls).toEqual([["edit", "7f1c"], ["copy", "askwerk:nps-short", "en"]]);

    fireEvent.click(screen.getByRole("button", { name: "Ours 1" }));
    fireEvent.click(screen.getByRole("button", { name: "▦ Cards" }));
    const cards = within(screen.getByRole("list", { name: "Survey kits" }));
    expect(screen.getByRole("list", { name: "Survey kits" }).children).toHaveLength(1);
    expect(cards.getByText("Willkommen bei Acme")).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it("gives each card one action, Use or Edit, after where it comes from and its size; the strip does the same (W32)", async () => {
    const look = (await import("@askwerk/schema")).themePresets[0]!.tokens;
    const contents = { questions: 7, pages: 2, minutes: 2, first: [{ text: { en: "How was the coffee?" }, type: "rating" }], types: { rating: 7 } };
    const client = {
      listTemplates: () =>
        Promise.resolve([
          { id: "askwerk:nps-short", scope: "askwerk" as const, name: null, names: { en: "NPS, short" }, questions: 3, languages: ["en"], front: { title: { en: "How likely?" }, text: null, defaultLanguage: "en", look } },
          { id: "7f1c", scope: "organisation" as const, name: "Acme check-in", names: null, questions: 14, languages: ["de"], front: { title: { de: "Willkommen" }, text: null, defaultLanguage: "de", look } },
        ]),
      listSamples: () =>
        Promise.resolve([
          { id: "cafe", names: { en: "Café visit" }, kind: {}, features: {}, look: "atelier", tokens: look, languages: ["en"], questions: 7, responses: 86, preview: { question: {}, choices: [] }, front: { title: { en: "Your visit" }, text: null, defaultLanguage: "en", look, contents, lookPreset: "atelier" } } as never,
        ]),
      create: () => Promise.resolve("s9"),
      createSample: () => Promise.resolve("s8"),
      deleteTemplate: () => Promise.resolve(),
      editTemplate: (id: string) => Promise.resolve({ id, surveyId: "e1" }),
      copyTemplate: () => Promise.resolve({ id: "c1", surveyId: "e2" }),
      newTemplate: () => Promise.resolve({ id: "n1", surveyId: "e3" }),
    };
    const onOpen = vi.fn();
    render(<TemplatesPage client={client} locale="en" canEdit onOpen={onOpen} storage={{ get: () => "cards", set: () => undefined }} />);
    const list = await screen.findByRole("list", { name: "Survey kits" });
    const [askwerk, ours, sample] = [...list.children].map((card) => within(card as HTMLElement));

    expect(askwerk!.getAllByRole("button", { name: /NPS, short/ }).length).toBe(2);
    expect(askwerk!.getByText("Askwerk")).toBeTruthy();
    expect(askwerk!.getByText("3 questions")).toBeTruthy();
    expect(askwerk!.getByText("Use kit")).toBeTruthy();
    expect(askwerk!.queryByText("Copy to our kits")).toBeNull();
    expect(ours!.getByText("Ours")).toBeTruthy();
    expect(ours!.getByText("Edit kit")).toBeTruthy();
    expect(ours!.queryByText("Delete")).toBeNull();
    // Samples show what they ask, like kits.
    expect(sample!.getByText("How was the coffee?")).toBeTruthy();
    fireEvent.click(ours!.getAllByRole("button", { name: "Edit Acme check-in" })[0]!);
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("e1"));
  });

  it("shows each kit's theme as a chip, how many surveys were made from ours and when they changed (W49c)", async () => {
    const look = (await import("@askwerk/schema")).themePresets[0]!.tokens;
    const client = {
      listTemplates: () =>
        Promise.resolve([
          { id: "askwerk:nps-short", scope: "askwerk" as const, name: null, names: { en: "NPS, short" }, questions: 3, languages: ["en"], front: { title: null, text: null, defaultLanguage: "en", look, lookPreset: "werkstatt" } },
          {
            id: "7f1c",
            scope: "organisation" as const,
            name: "Employee pulse",
            names: null,
            questions: 9,
            languages: ["en"],
            theme: { id: "th1", name: "Panorama", accent: "#1f5f8b" },
            surveysMade: 4,
            changedAt: "2026-11-02T10:00:00Z",
          },
          { id: "8a2d", scope: "organisation" as const, name: "Customer check-in", names: null, questions: 6, languages: ["en"], theme: null, surveysMade: 0, changedAt: "2026-11-12T10:00:00Z" },
        ]),
      listSamples: () => Promise.resolve([]),
      create: () => Promise.resolve("s9"),
      createSample: () => Promise.resolve("s8"),
      deleteTemplate: () => Promise.resolve(),
      editTemplate: (id: string) => Promise.resolve({ id, surveyId: "e1" }),
      copyTemplate: () => Promise.resolve({ id: "c1", surveyId: "e2" }),
      newTemplate: () => Promise.resolve({ id: "n1", surveyId: "e3" }),
    };
    const { container } = render(<TemplatesPage client={client} locale="en" canEdit onOpen={vi.fn()} organisation="Acme GmbH" />);
    const grid = within(await screen.findByRole("grid", { name: "Survey kits" }));
    const [askwerk, pulse, checkIn] = grid.getAllByRole("row").slice(1).map((row) => within(row));

    expect(screen.getByText("Ready-made surveys to start from: questions, pages and texts. How they look comes from their theme.")).toBeTruthy();
    expect(grid.getAllByRole("columnheader").map((header) => header.textContent)).toEqual(["Kit", "Theme", "Questions", "Surveys made", "Changed", "Actions"]);
    expect(askwerk!.getByText("by Askwerk")).toBeTruthy();
    expect(askwerk!.getByText("Werkstatt")).toBeTruthy();
    expect(askwerk!.getAllByText("—")).toHaveLength(2);
    expect(pulse!.getByText("by Acme GmbH")).toBeTruthy();
    expect(pulse!.getByText("Panorama")).toBeTruthy();
    expect(pulse!.getByText("4")).toBeTruthy();
    expect(pulse!.getByText("2 Nov")).toBeTruthy();
    expect(pulse!.getByRole("button", { name: "Use kit Employee pulse" }).textContent).toBe("Use kit");
    expect(checkIn!.getByText("Default theme")).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it("makes a new kit from a name and opens it (W32)", async () => {
    const calls: unknown[][] = [];
    const client = {
      listTemplates: () => Promise.resolve([]),
      listSamples: () => Promise.resolve([]),
      create: () => Promise.resolve("s9"),
      createSample: () => Promise.resolve("s8"),
      deleteTemplate: () => Promise.resolve(),
      editTemplate: (id: string) => Promise.resolve({ id, surveyId: "e1" }),
      copyTemplate: () => Promise.resolve({ id: "c1", surveyId: "e2" }),
      newTemplate: (name: string, language: string) => (calls.push(["new", name, language]), Promise.resolve({ id: "n1", surveyId: "e3" })),
    };
    const onOpen = vi.fn();
    render(<TemplatesPage client={client} locale="de" canEdit onOpen={onOpen} />);

    fireEvent.click(await screen.findByRole("button", { name: "Neues Kit" }));
    const dialog = within(screen.getByRole("dialog", { name: "Neues Kit" }));
    fireEvent.click(dialog.getByRole("button", { name: "Anlegen" }));
    expect(dialog.getByText("Geben Sie einen Namen ein.")).toBeTruthy();
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Acme check-in" } });
    fireEvent.click(dialog.getByRole("button", { name: "Anlegen" }));

    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("e3"));
    expect(calls).toEqual([["new", "Acme check-in", "de"]]);
  });
});

// SPDX-License-Identifier: AGPL-3.0-only
import type { ParticipantInput } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "@askwerk/schema";
import { AddPeopleSheet, columnOf, languageOf, pasteInto, readableDate, readyPeople, rowProblems, sheetColumns, skippedRows, type SheetRow } from "./AddPeopleSheet";
import { peopleMessages } from "./peopleMessages";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const blank = (): SheetRow => Object.fromEntries(sheetColumns.map((column) => [column, ""])) as SheetRow;
const row = (values: Partial<SheetRow>): SheetRow => ({ ...blank(), ...values });

describe("The table's rules (W60)", () => {
  it("reads birthdates as the server does", () => {
    expect(["1986-03-14", "14.03.1986", "4.3.1986", "14/03/1986", "31446"].map(readableDate)).toEqual([true, true, true, true, true]);
    expect(["31.02.1990", "soon", "1986-13-01", "1.1.1850"].map(readableDate)).toEqual([false, false, false, false]);
  });

  it("marks what a filled row lacks, and leaves an empty row alone", () => {
    expect(rowProblems(blank())).toEqual({});
    // Names are optional (AWK-102).
    expect(rowProblems(row({ firstName: "Sarah", email: "sarah@example", birthdate: "31.02.1990", token: "short" }))).toEqual({
      email: "emailNotAddress",
      birthdate: "birthdateInvalid",
      token: "tokenInvalid",
    });
  });

  it("pastes Excel rows from the cell to the right, and by their header when they have one", () => {
    const at = pasteInto([blank()], { row: 0, column: "firstName" }, "Lena\tHofer\tlena@example.at\nJakob\tWimmer\tjakob@example.at\n");
    const byHeader = pasteInto([blank()], { row: 0, column: "city" }, "E-Mail\tNachname\tVorname\tOrt\nlena@example.at\tHofer\tLena\tWien");
    const lines = pasteInto([blank()], { row: 0, column: "firstName" }, "Anna Maria Berger <anna@example.at>\nben@example.at");

    expect(at?.map((person) => [person.firstName, person.lastName, person.email])).toEqual([
      ["Lena", "Hofer", "lena@example.at"],
      ["Jakob", "Wimmer", "jakob@example.at"],
    ]);
    expect(byHeader?.[0]).toMatchObject({ firstName: "Lena", lastName: "Hofer", email: "lena@example.at", city: "Wien" });
    expect(lines?.map((person) => [person.firstName, person.lastName, person.email])).toEqual([
      ["Anna Maria", "Berger", "anna@example.at"],
      ["", "", "ben@example.at"],
    ]);
    expect(pasteInto([blank()], { row: 0, column: "city" }, "Wien")).toBeNull();
  });

  it("gives the server the rows without problems, with every field", () => {
    expect(readyPeople([row({ firstName: "Lena", lastName: "Hofer", email: "lena@example.at", city: "Wien", token: "AX-2026-00417" }), row({ firstName: "Sarah" }), blank()])).toEqual([
      { email: "lena@example.at", name: null, firstName: "Lena", lastName: "Hofer", birthdate: null, street: null, zip: null, city: "Wien", language: null, externalId: null, customerId: null, token: "AX-2026-00417" },
    ]);
  });
});

describe("The table's rules (AWK-99)", () => {
  it("knows its own column titles in both languages", () => {
    const titles = { firstName: "firstName", lastName: "lastName", email: "email", birthdate: "birthdate", street: "street", zip: "zip", city: "city", language: "language", externalId: "sheetExternalId", customerId: "sheetCustomerId", token: "sheetToken" } as const;

    for (const locale of ["en", "de"] as const) {
      const t = createTranslator(peopleMessages, locale);
      expect(sheetColumns.map((column) => columnOf(t(titles[column])))).toEqual([...sheetColumns]);
    }
  });

  it("keeps the External ID pasted under the sheet's own header", () => {
    const pasted = pasteInto([blank()], { row: 0, column: "firstName" }, "First name\tLast name\tEmail\tExt. person ID\tExt. customer ID\nRia\tRot\tria@example.test\tEXT-9\tK-1");

    expect(pasted?.[0]).toMatchObject({ firstName: "Ria", email: "ria@example.test", externalId: "EXT-9", customerId: "K-1" });
  });

  it("reads languages by name in English and German, and marks one it does not know", () => {
    expect(["en", "English", "englisch", "Deutsch", "German", "de-AT", "Klingon"].map(languageOf)).toEqual(["en", "en", "en", "de", "de", "de", null]);
    const pasted = pasteInto([blank()], { row: 0, column: "firstName" }, "Vorname\tNachname\tE-Mail\tSprache\nRia\tRot\tria@example.test\tEnglish\nUdo\tUhl\tudo@example.test\tKlingon");

    expect(pasted?.map((person) => person.language)).toEqual(["en", "Klingon"]);
    expect(rowProblems(pasted![1]!)).toEqual({ language: "languageUnknown" });
  });

  it("tells a missing address from one that is not an address", () => {
    expect(rowProblems(row({ firstName: "Ria", lastName: "Rot" })).email).toBe("emailInvalid");
    expect(rowProblems(row({ firstName: "Ria", lastName: "Rot", email: "not-an-email" })).email).toBe("emailNotAddress");
  });

  it("finds the rows the check left out", () => {
    const rows = [row({ firstName: "Ria", lastName: "Rot", email: "ria@example.test" }), row({ firstName: "Udo", lastName: "Uhl", email: "udo@example.test" }), row({ firstName: "Ria", lastName: "Rot", email: "RIA@example.test" })];

    expect(skippedRows(rows, readyPeople(rows).slice(0, 1))).toEqual([1, 2]);
  });
});

describe("Add people (W60)", () => {
  it("fills a row, marks the wrong cells, says what the check found and adds the ready people", async () => {
    const check = vi.fn((people: readonly ParticipantInput[]) => Promise.resolve({ participants: [...people], duplicates: 0, alreadyInvited: 0, unsubscribed: 0, invalid: [] }));
    const onAdd = vi.fn((_people: readonly ParticipantInput[], _sendNow: boolean) => Promise.resolve("1 added."));
    const onClose = vi.fn();
    const { container } = render(<AddPeopleSheet locale="en" check={check} onAdd={onAdd} onImportFile={() => undefined} onClose={onClose} checkDelayMs={0} />);
    const dialog = within(screen.getByRole("dialog", { name: "Add people" }));

    expect(dialog.getByRole("complementary", { name: "How to add people" })).toBeTruthy();
    fireEvent.change(dialog.getByRole("textbox", { name: "First name, Row 1" }), { target: { value: "Lena" } });
    fireEvent.change(dialog.getByRole("textbox", { name: "Last name, Row 1" }), { target: { value: "Hofer" } });
    fireEvent.change(dialog.getByRole("textbox", { name: "Email, Row 1" }), { target: { value: "lena@example.at" } });
    fireEvent.change(dialog.getByRole("textbox", { name: "First name, Row 2" }), { target: { value: "Sarah" } });

    expect(dialog.getByRole("textbox", { name: "Last name, Row 2" }).getAttribute("aria-invalid")).not.toBe("true");
    expect(dialog.getByRole("textbox", { name: "Email, Row 2" }).getAttribute("aria-invalid")).toBe("true");
    expect(dialog.getByText(/row 2: Enter an email address\./)).toBeTruthy();
    await waitFor(() => expect(check).toHaveBeenCalled());
    await expectNoAxeViolations(container);
    fireEvent.click(dialog.getByRole("radio", { name: "Add them, send later" }));
    fireEvent.click(dialog.getByRole("button", { name: "Add 1 person" }));

    await waitFor(() => expect(onClose).toHaveBeenCalledWith("1 added."));
    expect(onAdd).toHaveBeenCalledWith([expect.objectContaining({ firstName: "Lena", lastName: "Hofer", email: "lena@example.at" })], false);
  });

  it("closes with ✕ or Cancel, and asks before it throws away typed people (AWK-99)", () => {
    const onClose = vi.fn();
    render(<AddPeopleSheet locale="en" check={() => new Promise(() => undefined)} onAdd={() => Promise.resolve("")} onImportFile={() => undefined} onClose={onClose} checkDelayMs={0} />);
    const dialog = within(screen.getByRole("dialog", { name: "Add people" }));

    fireEvent.change(dialog.getByRole("textbox", { name: "First name, Row 1" }), { target: { value: "Ria" } });
    fireEvent.keyDown(dialog.getByRole("textbox", { name: "First name, Row 1" }), { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "Close without adding?" }).textContent).toContain("Discard 1 person you typed?");
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(onClose).not.toHaveBeenCalled();
    expect((dialog.getByRole("textbox", { name: "First name, Row 1" }) as HTMLInputElement).value).toBe("Ria");

    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(onClose).toHaveBeenCalledWith();
  });

  it("closes at once when nothing is typed", () => {
    const onClose = vi.fn();
    render(<AddPeopleSheet locale="de" check={() => new Promise(() => undefined)} onAdd={() => Promise.resolve("")} onImportFile={() => undefined} onClose={onClose} checkDelayMs={0} />);

    fireEvent.click(screen.getByRole("button", { name: "Schließen" }));

    expect(onClose).toHaveBeenCalledWith();
    expect(screen.queryByRole("dialog", { name: "Schließen, ohne hinzuzufügen?" })).toBeNull();
  });

  it("moves to the next row on Enter at once, so fast typing lands there (AWK-99)", () => {
    render(<AddPeopleSheet locale="en" check={() => new Promise(() => undefined)} onAdd={() => Promise.resolve("")} onImportFile={() => undefined} onClose={() => undefined} checkDelayMs={0} />);
    const city = (row: number) => screen.getByRole("textbox", { name: `City, Row ${row}` });

    fireEvent.change(city(3), { target: { value: "Linz" } });
    city(3).focus();
    fireEvent.keyDown(city(3), { key: "Enter" });

    expect(document.activeElement).toBe(city(4));
  });

  it("marks a row the check skips, and says which", async () => {
    const check = vi.fn((people: readonly ParticipantInput[]) => Promise.resolve({ participants: people.slice(0, 1), duplicates: 1, alreadyInvited: 0, unsubscribed: 0, invalid: [] }));
    render(<AddPeopleSheet locale="en" check={check} onAdd={() => Promise.resolve("")} onImportFile={() => undefined} onClose={() => undefined} checkDelayMs={0} />);

    fireEvent.paste(screen.getByRole("textbox", { name: "First name, Row 1" }), { clipboardData: { getData: () => "Ria\tRot\tria@example.test\nRia\tRot\tria@example.test" } });

    expect(await screen.findByText(/1 skipped \(row 2\): already invited/)).toBeTruthy();
    expect(screen.getAllByRole("rowheader").map((cell) => cell.textContent)).toEqual(["1", "2 Skipped: already invited, unsubscribed, twice, or the token is in use", "3"]);
  });

  it("closes the help for next time", () => {
    render(<AddPeopleSheet locale="de" check={() => Promise.reject(new Error("x"))} onAdd={() => Promise.resolve("")} onImportFile={() => undefined} onClose={() => undefined} checkDelayMs={0} />);

    fireEvent.click(screen.getByRole("button", { name: "Hilfe schließen" }));

    expect(screen.queryByRole("complementary", { name: "So fügen Sie Personen hinzu" })).toBeNull();
    expect(window.localStorage.getItem("askwerk.addPeopleHelpClosed")).toBe("1");
  });
});

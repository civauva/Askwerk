// SPDX-License-Identifier: AGPL-3.0-only
// Surveys (AWK-15 step 3, W6): create one, edit it in the designer on the real API, and find it in the list again.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { goTo, openAccountMenu } from "./nav";
import { owner, readTwoFactorKey, totp } from "./owner";
import { expectRoomInRows } from "./rows";

const text = {
  "desktop-en": {
    signIn: "Sign in",
    email: "Email",
    password: "Password",
    code: "Digit 1 of 6",
    confirm: "Confirm",
    surveys: "Surveys",
    create: /^(New survey|Create the first survey)$/,
    dialog: "New survey",
    title: "Title (internal, not shown to respondents)",
    createButton: "Create",
    outline: "Outline",
    addFirst: "Add the first question",
    single: /^Single choice/,
    saved: "Saved",
    back: "All surveys",
    search: "Search surveys",
  },
  "phone-de": {
    signIn: "Anmelden",
    email: "E-Mail",
    password: "Passwort",
    code: "Ziffer 1 von 6",
    confirm: "Bestätigen",
    surveys: "Umfragen",
    create: /^(Neue Umfrage|Erste Umfrage anlegen)$/,
    dialog: "Neue Umfrage",
    title: "Titel (intern, nicht für Teilnehmende)",
    createButton: "Anlegen",
    outline: "Gliederung",
    addFirst: "Erste Frage hinzufügen",
    single: /^Einfachauswahl/,
    saved: "Gespeichert",
    back: "Alle Umfragen",
    search: "Umfragen suchen",
  },
} as const;

test("the owner creates a survey, opens it in the designer and finds it in the list again", async ({ page }, info) => {
  const t = text[info.project.name as keyof typeof text];
  const title = `Customer satisfaction ${info.project.name}`;
  await page.goto("/");
  await page.getByLabel(t.email, { exact: true }).fill(owner.email);
  await page.getByLabel(t.password, { exact: true }).fill(owner.password);
  await page.getByRole("button", { name: t.signIn, exact: true }).click();
  await page.getByRole("textbox", { name: t.code }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: t.confirm }).click();
  await expect(page.getByRole("heading", { level: 1, name: t.surveys, exact: true })).toBeVisible();

  await page.getByRole("button", { name: t.create }).click();
  const dialog = page.getByRole("dialog", { name: t.dialog });
  // A click beside a dialog closes it; when something was entered, that click and Escape ask first.
  if (info.project.name === "desktop-en") {
    await expect(dialog).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: t.create }).click();
    await dialog.getByLabel(t.title).fill(title);
    await page.mouse.click(4, 4);
    const ask = page.getByRole("dialog", { name: "Discard your changes?" });
    await expect(ask.getByRole("button", { name: "Keep editing" })).toBeFocused();
    await page.screenshot({ path: info.outputPath("dialog-click-beside.png") });
    await ask.getByRole("button", { name: "Keep editing" }).click();
    await expect(ask).toBeHidden();
    await expect(dialog.getByLabel(t.title)).toHaveValue(title);
    // Escape asks too; Escape on the question keeps editing.
    await dialog.getByLabel(t.title).press("Escape");
    await expect(ask).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(ask).toBeHidden();
    await expect(dialog.getByLabel(t.title)).toHaveValue(title);
  } else {
    await dialog.getByLabel(t.title).fill(title);
  }
  await dialog.getByRole("button", { name: t.createButton }).click();

  await expect(page.getByRole("navigation", { name: t.outline })).toBeVisible();
  await expect(page).toHaveURL(/\/surveys\/[0-9a-f-]{36}$/);
  await expect(page.getByText(title)).toBeVisible();
  // The first question from the type menu: a click on a type adds it and it is saved. The editor is a desktop tool.
  if (info.project.name === "desktop-en") {
    await page.getByRole("button", { name: t.addFirst }).click();
    await page.getByRole("option", { name: t.single }).click();
    await expect(page.getByRole("navigation", { name: t.outline }).getByText("Q1")).toBeVisible();
    await expect(page.getByText(t.saved).first()).toBeVisible();
  }
  // Back from a survey: the first row of the sidebar (AWK-38, W29 drill-in).
  await goTo(page, t.back);

  await expect(page.getByRole("heading", { level: 1, name: t.surveys, exact: true })).toBeVisible();
  await page.getByRole("searchbox", { name: t.search }).fill(info.project.name);
  await expect(page.getByRole("link", { name: title })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await expectRoomInRows(page);
  await page.screenshot({ path: info.outputPath(`surveys-${info.project.name}.png`), fullPage: true });
});

// SPDX-License-Identifier: AGPL-3.0-only
// Participants (AWK-130, W73): a person's link opened to test it changes nothing, and More → Remove everyone… counts
// first, then removes only those who have not answered.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

const both = (de: string, en: string) => ({ de, en });

const definition = {
  schemaVersion: 1,
  languages: ["de", "en"],
  defaultLanguage: "de",
  pages: [{ id: "p1", questions: [{ id: "q1", variable: "SAT", type: "rating", text: both("Wie zufrieden sind Sie?", "How satisfied are you?"), required: true, scale: { min: 1, max: 5 } }] }],
};

test("an owner tests a person's link without opening it, then clears the list but keeps who answered", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "desktop-en", "The participants list is managed from a desktop.");
  await page.goto("/");
  await page.getByLabel(/^(Email|E-Mail)$/).fill(owner.email);
  await page.getByLabel(/^(Password|Passwort)$/).fill(owner.password);
  await page.getByRole("button", { name: /^(Sign in|Anmelden)$/ }).click();
  await page.getByRole("textbox", { name: /^(Digit 1 of 6|Ziffer 1 von 6)$/ }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: /^(Confirm|Bestätigen)$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^(Surveys|Umfragen)$/ })).toBeVisible();

  const created = await page.request.post("/api/app/surveys", { data: { title: "Clear the list", languages: ["de", "en"], defaultLanguage: "de" } });
  const { id } = (await created.json()) as { id: string };
  expect((await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition } })).ok()).toBe(true);
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);
  const people = [
    { email: "silvia.maier@acme.example", firstName: "Silvia", lastName: "Maier", language: "en" },
    { email: "karin.gruber@acme.example", firstName: "Karin", lastName: "Gruber" },
    { email: "stefan.huber@acme.example", firstName: "Stefan", lastName: "Huber" },
  ];
  expect((await page.request.post(`/api/app/surveys/${id}/invitations`, { data: { participants: people, send: false } })).ok()).toBe(true);
  const listed = (await (await page.request.get(`/api/app/surveys/${id}/participants`)).json()) as { items: { email: string; link: string }[] };
  const stefan = new URL(listed.items.find((item) => item.email === "stefan.huber@acme.example")!.link).searchParams.get("t")!;
  const context = await browser.newContext({ ...info.project.use });
  expect((await context.request.post(`/api/app/run/${id}/response`, { data: { language: "en", token: stefan } })).ok()).toBe(true);
  expect((await context.request.put(`/api/app/run/${id}/response/pages/p1`, { data: { answers: { q1: { number: 4 } } } })).ok()).toBe(true);
  expect((await context.request.post(`/api/app/run/${id}/response/complete`)).ok()).toBe(true);
  await context.close();

  // Test as this person: a new tab with the banner; the link stays unopened.
  await page.goto(`/surveys/${id}/participants`);
  const grid = page.getByRole("grid", { name: "Participants" });
  await grid.getByRole("gridcell", { name: /Silvia Maier/ }).click();
  const panel = page.getByRole("dialog", { name: "Silvia Maier" });
  await expect(panel.getByRole("link", { name: "Test as this person ↗" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("d-person-panel.png") });
  const [tab] = await Promise.all([page.waitForEvent("popup"), panel.getByRole("link", { name: "Test as this person ↗" }).click()]);
  await expect(tab.getByRole("note")).toHaveText("Test as Silvia Maier · answers are not saved and the link stays unopened · Close");
  await expect(tab.getByRole("heading", { level: 1 })).toBeVisible();
  expect((await new AxeBuilder({ page: tab }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await tab.screenshot({ path: info.outputPath("d-test-tab.png") });
  await tab.close();
  await panel.getByRole("button", { name: "Close" }).first().click();
  await page.reload();
  await expect(grid.getByRole("row", { name: /Silvia Maier/ })).not.toContainText("Opened");

  // More → Remove everyone…: the counts, three choices, the safe one removes only those who have not answered.
  await page.getByRole("button", { name: "More ▾", exact: true }).click();
  await page.screenshot({ path: info.outputPath("a-more.png") });
  await page.getByRole("menuitem", { name: /Remove everyone…/ }).click();
  const dialog = page.getByRole("dialog", { name: "Remove people from this survey?" });
  for (const name of ["Cancel", "Remove all 3", "Remove only unanswered (2)"]) {
    await expect(dialog.getByRole("button", { name })).toBeVisible();
  }
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("b-dialog.png") });
  await dialog.getByRole("button", { name: "Remove only unanswered (2)" }).click();
  await expect(page.getByRole("status").filter({ hasText: "2 removed. 1 kept, because they have responded." })).toBeVisible();
  await expect(grid).toContainText("Stefan Huber");
  await expect(grid).not.toContainText("Silvia Maier");
  await page.screenshot({ path: info.outputPath("b-done.png") });
});

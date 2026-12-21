// SPDX-License-Identifier: AGPL-3.0-only
// The Responses grid (W76, AWK-137): any column sorts on the server, responses group with counts and averages, and
// the Columns menu hides columns; all of it is kept for the person in the survey.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

const definition = {
  schemaVersion: 1,
  languages: ["en"],
  defaultLanguage: "en",
  pages: [
    {
      id: "p1",
      questions: [
        { id: "q1", variable: "CLEAN", type: "rating", text: { en: "How clean was the branch?" }, required: false, scale: { min: 1, max: 5 } },
        { id: "q2", variable: "NEXT", type: "long-text", text: { en: "What should your branch do next?" }, required: false },
      ],
    },
  ],
};

test("an editor sorts, groups and hides columns in the Responses grid, and finds them kept", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "desktop-en", "The grid's sort, groups and columns are checked on a desktop.");
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill(owner.email);
  await page.getByLabel("Password", { exact: true }).fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys", exact: true })).toBeVisible();

  const created = await page.request.post("/api/app/surveys", { data: { title: "Branch visit grid", languages: ["en"], defaultLanguage: "en" } });
  const { id } = (await created.json()) as { id: string };
  expect((await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition } })).ok()).toBe(true);
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);
  const people = [
    { firstName: "Stefan", lastName: "Huber", email: "stefan.grid@example.org", clean: 3, next: "Parking" },
    { firstName: "Karin", lastName: "Gruber", email: "karin.grid@example.org", clean: 5, next: "More evenings" },
    { firstName: "Lena", lastName: "Moser", email: "lena.grid@example.org", clean: 5, next: "Coffee" },
  ];
  expect((await page.request.post(`/api/app/surveys/${id}/invitations`, { data: { participants: people.map(({ firstName, lastName, email }) => ({ firstName, lastName, email })), send: false } })).ok()).toBe(true);
  const list = (await (await page.request.get(`/api/app/surveys/${id}/participants`)).json()) as { items: { link: string; email: string }[] };

  for (const person of people) {
    const token = new URL(list.items.find((item) => item.email === person.email)!.link).searchParams.get("t")!;
    const answering = await browser.newContext({ ...info.project.use });
    expect((await answering.request.post(`/api/app/run/${id}/response`, { data: { language: "en", token } })).ok()).toBe(true);
    expect((await answering.request.put(`/api/app/run/${id}/response/pages/p1?t=${token}`, { data: { answers: { q1: { number: person.clean }, q2: { text: person.next } } } })).ok()).toBe(true);
    expect((await answering.request.post(`/api/app/run/${id}/response/complete?t=${token}`)).ok()).toBe(true);
    await answering.close();
  }

  await page.goto(`/surveys/${id}/results`);
  await page.getByRole("tab", { name: "Responses" }).click();
  const grid = page.getByRole("grid", { name: "Responses" });
  await expect(grid.getByRole("row")).toHaveCount(4);
  await expect(grid.getByRole("columnheader", { name: /^CLEAN/ })).toContainText("How clean was the branch?");
  await expect(grid.getByRole("columnheader", { name: /^Person/ })).toBeVisible();

  // A: the first click sorts highest first, the second lowest first.
  await grid.getByRole("columnheader", { name: /^CLEAN/ }).getByRole("button").click();
  await expect(grid.getByRole("columnheader", { name: /^CLEAN/ })).toHaveAttribute("aria-sort", "descending");
  await expect(grid.getByRole("row").nth(3)).toContainText("Stefan Huber");
  await grid.getByRole("columnheader", { name: /^CLEAN/ }).getByRole("button").click();
  await expect(grid.getByRole("row").nth(1)).toContainText("Stefan Huber");

  // B: grouped by the rating in the question's order, with counts and the average; the first group is open.
  await page.getByRole("button", { name: /^Group: None/ }).click();
  await page.getByRole("group", { name: "Group by" }).getByRole("button", { name: /^CLEAN/ }).click();
  const three = grid.getByRole("button", { name: /^3 1 response/ });
  await expect(three).toHaveAttribute("aria-expanded", "true");
  await expect(grid.getByText("ø 3")).toBeVisible();
  await expect(grid.getByText("Stefan Huber")).toBeVisible();
  await expect(grid.getByText("Karin Gruber")).toHaveCount(0);
  const five = grid.getByRole("button", { name: /^5 2 responses/ });
  await expect(five).toHaveAttribute("aria-expanded", "false");
  await expect(grid.getByText("ø 5")).toBeVisible();
  await five.click();
  await expect(grid.getByText("Karin Gruber")).toBeVisible();
  await page.screenshot({ path: info.outputPath("responses-grid-grouped.png") });
  expect((await new AxeBuilder({ page }).include(".results-responses").analyze()).violations).toEqual([]);

  // C: Columns hides a column; the grid comes back as left after a reload.
  await page.getByRole("button", { name: /^Columns/ }).click();
  await page.screenshot({ path: info.outputPath("responses-grid-columns.png") });
  await page.getByRole("group", { name: "Columns" }).getByRole("checkbox", { name: /^NEXT/ }).uncheck();
  await expect(grid.getByRole("columnheader", { name: /^NEXT/ })).toHaveCount(0);
  await page.reload();
  await page.getByRole("tab", { name: "Responses" }).click();
  await expect(page.getByRole("button", { name: /^Group: CLEAN/ })).toBeVisible();
  await expect(page.getByRole("grid", { name: "Responses" }).getByRole("columnheader", { name: /^CLEAN/ })).toBeVisible();
  await expect(page.getByRole("grid", { name: "Responses" }).getByRole("columnheader", { name: /^NEXT/ })).toHaveCount(0);
});

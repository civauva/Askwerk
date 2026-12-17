// SPDX-License-Identifier: AGPL-3.0-only
// What you know about the people (AWK-132, W73): a field in a text, a rule on a field, a starting answer, and the
// fields as columns, a filter and an export choice in results; each person's link loads only their own values.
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
      title: { en: "Your year with us" },
      questions: [
        { id: "q1", variable: "Q1", type: "rating", text: { en: "How was your year with us?" }, required: false, scale: { min: 1, max: 5 } },
        { id: "q2", variable: "Q2", type: "short-text", text: { en: "Your phone number" }, required: false, startsWith: { field: "Telefonnummer" } },
      ],
    },
    {
      id: "p2",
      showWhen: { match: "all", conditions: [{ question: "person:Mannr", op: "is", value: "611" }] },
      questions: [{ id: "q3", variable: "Q3", type: "long-text", text: { en: "What should your branch do next?" }, required: false }],
    },
  ],
};

const people = [
  { firstName: "Astrid", lastName: "Kloibhofer", email: "astrid@example.org", fields: { Mannr: "611", Vbpk: "1", Telefonnummer: "0650/2101713" } },
  { firstName: "Josef", lastName: "Lechner", email: "josef@example.org", fields: { Mannr: "611", Vbpk: "2", Telefonnummer: "0316/481122" } },
  { firstName: "Maria", lastName: "Hödl", email: "maria@example.org", fields: { Mannr: "702", Vbpk: "1", Telefonnummer: "0676/3380114" } },
];

test("an editor uses the people's fields in texts, logic and a starting answer, and reads them in results", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "desktop-en", "The fields are checked on a desktop.");
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill(owner.email);
  await page.getByLabel("Password", { exact: true }).fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys", exact: true })).toBeVisible();

  const created = await page.request.post("/api/app/surveys", { data: { title: "Supporters 2027", languages: ["en"], defaultLanguage: "en" } });
  const { id } = (await created.json()) as { id: string };
  expect((await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition } })).ok()).toBe(true);
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);
  expect((await page.request.post(`/api/app/surveys/${id}/invitations`, { data: { participants: people, send: false } })).ok()).toBe(true);

  // A: Insert field offers the fields with an example; the field shows as a pill, the preview as the first person.
  await page.goto(`/surveys/${id}`);
  await page.locator("nav [data-question-id='q1']").click();
  await page.getByRole("main", { name: "Canvas" }).getByRole("button", { name: "Insert field", exact: true }).click();
  const list = page.locator(".designer-fields");
  await expect(list.getByRole("button", { name: /^Mannr/ })).toBeVisible();
  await list.getByRole("button", { name: /^First name/ }).click();
  await expect(page.locator(".designer-pill").first()).toContainText("First name");
  await expect(page.getByText(/Preview as/)).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("person-fields-texts.png") });

  // B: the page's rule names the field and its value.
  await page.getByRole("navigation", { name: "Outline" }).getByRole("button", { name: /Page 2/ }).first().click();
  await expect(page.getByText(/Mannr/).first()).toBeVisible();
  await page.screenshot({ path: info.outputPath("person-fields-logic.png") });

  // C: the starting answer names its field; the question says where its answer comes from.
  await page.locator("nav [data-question-id='q2']").click();
  const settings = page.getByRole("complementary", { name: "Question settings" });
  const more = settings.locator("[data-help='more-settings']");
  if ((await more.getAttribute("aria-expanded")) !== "true") {
    await more.click();
  }
  await expect(settings.locator("[data-help='starts-with']")).toContainText("Telefonnummer");
  await expect(page.getByRole("main", { name: "Canvas" }).getByText("Starts with Telefonnummer")).toBeVisible();
  await page.screenshot({ path: info.outputPath("person-fields-start.png") });
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);

  // Each person's link: their own values, the starting answer filled in; Astrid changes her number.
  const participants = (await (await page.request.get(`/api/app/surveys/${id}/participants`)).json()) as { items: { link: string; email: string | null }[] };
  const linkOf = (email: string) => new URL(participants.items.find((item) => item.email === email)!.link);
  const astrid = linkOf("astrid@example.org");
  const context = await browser.newContext({ ...info.project.use });
  const respondent = await context.newPage();
  await respondent.goto(`${astrid.pathname}${astrid.search}`);
  await respondent.getByRole("button", { name: "Start the survey" }).click();
  await expect(respondent.getByRole("textbox", { name: /Your phone number/ })).toHaveValue("0650/2101713");
  await expect(respondent.getByText("From your details.", { exact: false })).toBeVisible();
  await respondent.screenshot({ path: info.outputPath("person-fields-runner.png"), animations: "disabled" });
  await context.close();

  for (const [email, phone] of [
    ["astrid@example.org", "0664/5512090"],
    ["josef@example.org", "0316/481122"],
    ["maria@example.org", "0676/3380114"],
  ] as const) {
    const token = linkOf(email).searchParams.get("t")!;
    const answering = await browser.newContext({ ...info.project.use });
    expect((await answering.request.post(`/api/app/run/${id}/response`, { data: { language: "en", token } })).ok()).toBe(true);
    const saved = await answering.request.put(`/api/app/run/${id}/response/pages/p1?t=${token}`, { data: { answers: { q1: { number: 4 }, q2: { text: phone } } } });
    expect(saved.ok(), await saved.text()).toBe(true);
    // Page 2 is shown only to the people with Mannr 611 (the rule on the field).
    if (email !== "maria@example.org") {
      const next = await answering.request.put(`/api/app/run/${id}/response/pages/p2?t=${token}`, { data: { answers: { q3: { text: "More evenings like this" } } } });
      expect(next.ok(), await next.text()).toBe(true);
    }
    const done = await answering.request.post(`/api/app/run/${id}/response/complete?t=${token}`);
    expect(done.ok(), await done.text()).toBe(true);
    await answering.close();
  }

  // D: the fields the survey uses are columns; Filter narrows to one value; a changed starting answer says what it was.
  await page.goto(`/surveys/${id}/results`);
  await page.getByRole("tab", { name: "Responses" }).click();
  const grid = page.getByRole("grid", { name: "Responses" });
  await expect(grid.getByRole("columnheader", { name: "Person" })).toBeVisible();
  await expect(grid.getByRole("columnheader", { name: "Mannr" })).toBeVisible();
  await expect(grid.getByText("was 0650/2101713")).toBeVisible();
  await page.getByRole("button", { name: "Filter" }).click();
  await page.locator(".results-popup .designer-fields").getByRole("button", { name: /^Mannr/ }).click();
  await page.getByRole("listbox", { name: "Value of Mannr" }).getByRole("option", { name: /^611/ }).click();
  await expect(page.getByText("Mannr is 611")).toBeVisible();
  await expect(grid.getByText("Maria Hödl")).toHaveCount(0);
  await expect(grid.getByText("Astrid Kloibhofer")).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("person-fields-results.png") });

  // The export follows the field filter: 2 of the 3 responses, with the fields.
  await page.getByRole("button", { name: "Export" }).click();
  const exporting = page.getByRole("dialog", { name: "Export responses" });
  await expect(exporting.getByRole("checkbox", { name: /Include the person's fields/ })).toBeChecked();
  await expect(exporting.getByText("2 responses, as filtered")).toBeVisible();
  await exporting.getByRole("radio", { name: /^CSV/ }).check();
  await page.screenshot({ path: info.outputPath("person-fields-export.png") });
  const started = page.waitForResponse((response) => response.url().endsWith(`/api/app/surveys/${id}/exports`) && response.request().method() === "POST");
  await exporting.getByRole("button", { name: "Export", exact: true }).click();
  const { id: exportId } = (await (await started).json()) as { id: string };
  let item = { status: "queued", total: 0 };
  for (let tries = 0; tries < 60 && item.status !== "ready"; tries++) {
    item = (await (await page.request.get(`/api/app/exports/${exportId}`)).json()) as typeof item;
    if (item.status !== "ready") await page.waitForTimeout(250);
  }
  expect(item).toMatchObject({ status: "ready", total: 2 });
  const csv = await (await page.request.get(`/api/app/exports/${exportId}/file`)).text();
  expect(csv).toContain("p_mannr");
  expect(csv).toContain("Q2_changed");
  expect(csv).not.toContain("Hödl");
  expect(csv.trim().split("\n")).toHaveLength(3);
});

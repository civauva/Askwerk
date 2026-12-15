// SPDX-License-Identifier: AGPL-3.0-only
// W65 (AWK-113): privacy. An owner chooses how long responses are kept, erases one person's data found by their
// External ID, and makes a survey anonymous: its respondent leaves no link, and the switch locks with the first
// response. The screenshots are the documentation's and the comparison with W65.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

const both = (de: string, en: string) => ({ de, en });

const definition = {
  schemaVersion: 1,
  languages: ["de", "en"],
  defaultLanguage: "en",
  pages: [
    {
      id: "p1",
      questions: [
        { id: "q1", variable: "SAT", type: "rating", text: both("Wie zufrieden sind Sie?", "How satisfied are you?"), required: true, scale: { min: 1, max: 5 } },
        { id: "q2", variable: "EMAIL", type: "short-text", format: "email", text: both("Ihre E-Mail für die Verlosung", "Your email for the prize draw"), required: false },
      ],
    },
  ],
};

async function published(page: Page, title: string) {
  const created = await page.request.post("/api/app/surveys", { data: { title, languages: ["de", "en"], defaultLanguage: "en" } });
  const { id } = (await created.json()) as { id: string };
  expect((await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition } })).ok()).toBe(true);

  return id;
}

test("an owner keeps responses a year, erases a person by External ID and makes a survey anonymous", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "desktop-en", "Set up on a desktop.");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys" })).toBeVisible();
  const axe = async () => expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);

  // Keep responses: one period for the organisation. Nothing here is a year old, so it saves without asking.
  expect((await page.request.put("/api/app/organisation/privacy", { data: { keepMonths: null } })).ok()).toBe(true);
  await page.goto("/organisation");
  const privacy = page.getByRole("region", { name: "Privacy" });
  await privacy.getByRole("button", { name: /^Keep responses/ }).click();
  await page.getByRole("option", { name: "1 year" }).click();
  await expect(page.getByRole("status").filter({ hasText: "The period for keeping responses was saved" })).toBeVisible();
  await privacy.scrollIntoViewIfNeeded();
  await axe();
  await page.screenshot({ path: info.outputPath("privacy-retention.png") });

  // A person invited with an External ID answers through their personal link.
  const id = await published(page, "Privacy: customer survey");
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);
  const invited = await page.request.post(`/api/app/surveys/${id}/invitations`, { data: { participants: [{ email: "lena.gruber@example.org", name: "Lena Gruber", language: "en", externalId: "CRM-10442" }], send: false, saveToContacts: true } });
  expect(invited.ok()).toBe(true);
  const participants = (await (await page.request.get(`/api/app/surveys/${id}/participants`)).json()) as { items: { link: string }[] };
  const token = new URL(participants.items[0]!.link).searchParams.get("t")!;
  const context = await browser.newContext({ ...info.project.use });
  expect((await context.request.post(`/api/app/run/${id}/response`, { data: { language: "en", token } })).ok()).toBe(true);
  expect((await context.request.put(`/api/app/run/${id}/response/pages/p1`, { data: { answers: { q1: { number: 4 } } } })).ok()).toBe(true);
  expect((await context.request.post(`/api/app/run/${id}/response/complete`)).ok()).toBe(true);

  // Erase a person: found by the ID, named, erased with the contact.
  await page.goto("/contacts");
  await page.getByRole("button", { name: "Erase a person…" }).click();
  const dialog = page.getByRole("dialog", { name: "Erase a person's data" });
  await dialog.getByRole("textbox", { name: "Email or External ID" }).fill("CRM-10442");
  await expect(dialog.getByRole("list", { name: "What Askwerk holds about them" })).toContainText("Privacy: customer survey");
  await expect(dialog.getByRole("button", { name: "Erase 1 response and the contact" })).toBeEnabled();
  await axe();
  await page.screenshot({ path: info.outputPath("privacy-erase.png") });
  await dialog.getByRole("button", { name: "Erase 1 response and the contact" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Erased. 1 response is gone." })).toBeVisible();
  const after = (await (await page.request.post("/api/app/privacy/erase/preview", { data: { who: "CRM-10442" } })).json()) as { person: unknown; surveys: unknown[] };
  expect(after).toMatchObject({ person: null, surveys: [] });

  // Anonymous responses: switched on before the first response, named email question, then locked.
  const anonymous = await published(page, "Privacy: anonymous pulse");
  await page.goto(`/surveys/${anonymous}/survey-settings`);
  const section = page.getByRole("region", { name: "Privacy" });
  await section.getByRole("switch", { name: "Anonymous responses" }).click();
  await expect(section.getByRole("status")).toHaveText("Saved");
  await expect(section.getByText("The question “Your email for the prize draw” asks for an email address.", { exact: false })).toBeVisible();
  await section.scrollIntoViewIfNeeded();
  await axe();
  await page.screenshot({ path: info.outputPath("privacy-anonymous.png") });
  expect((await page.request.post(`/api/app/surveys/${anonymous}/publish`)).ok()).toBe(true);
  expect((await context.request.post(`/api/app/run/${anonymous}/response`, { data: { language: "en" } })).ok()).toBe(true);
  expect((await context.request.put(`/api/app/run/${anonymous}/response/pages/p1`, { data: { answers: { q1: { number: 5 } } } })).ok()).toBe(true);
  expect((await context.request.post(`/api/app/run/${anonymous}/response/complete`)).ok()).toBe(true);
  await context.close();
  await page.reload();
  await expect(section.getByText("Locked: 1 response is in. Duplicate the survey to change it.")).toBeVisible();
  await expect(section.getByRole("switch", { name: "Anonymous responses" })).toBeDisabled();
  await section.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("privacy-anonymous-locked.png") });

  // Back to keeping responses as long as the survey exists, for the flows after this one.
  expect((await page.request.put("/api/app/organisation/privacy", { data: { keepMonths: null } })).ok()).toBe(true);
});

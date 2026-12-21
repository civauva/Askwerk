// SPDX-License-Identifier: AGPL-3.0-only
// A person's answers (W75, AWK-136): their panel in Participants shows the answers in short; See all answers opens
// their response in Results, narrowed to them; Open in Participants goes back to their panel.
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
        { id: "q2", variable: "NPS", type: "number", text: { en: "How likely would you recommend us?" }, required: false },
        { id: "q3", variable: "PHONE", type: "short-text", text: { en: "Your phone number" }, required: false },
        { id: "q4", variable: "NEXT", type: "long-text", text: { en: "What should your branch do next?" }, required: false },
      ],
    },
  ],
};

test("an editor sees what a person answered, opens it in Results, and goes back to the person", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "desktop-en", "The way between Participants and Results is checked on a desktop.");
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill(owner.email);
  await page.getByLabel("Password", { exact: true }).fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys", exact: true })).toBeVisible();

  const created = await page.request.post("/api/app/surveys", { data: { title: "Branch visit answers", languages: ["en"], defaultLanguage: "en" } });
  const { id } = (await created.json()) as { id: string };
  const saved = await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition } });
  expect(saved.ok(), await saved.text()).toBe(true);
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);
  const people = [
    { firstName: "Stefan", lastName: "Huber", email: "stefan.huber@example.org" },
    { firstName: "Karin", lastName: "Gruber", email: "karin.gruber@example.org" },
  ];
  expect((await page.request.post(`/api/app/surveys/${id}/invitations`, { data: { participants: people, send: false } })).ok()).toBe(true);
  const list = (await (await page.request.get(`/api/app/surveys/${id}/participants`)).json()) as { items: { link: string; email: string }[] };
  const tokenOf = (email: string) => new URL(list.items.find((item) => item.email === email)!.link).searchParams.get("t")!;

  for (const email of ["stefan.huber@example.org", "karin.gruber@example.org"]) {
    const token = tokenOf(email);
    const answering = await browser.newContext({ ...info.project.use });
    expect((await answering.request.post(`/api/app/run/${id}/response`, { data: { language: "en", token } })).ok()).toBe(true);
    const answered = await answering.request.put(`/api/app/run/${id}/response/pages/p1?t=${token}`, { data: { answers: { q1: { number: 4 }, q2: { number: 9 }, q3: { text: "0664/5512090" }, q4: { text: "More evenings like the last one." } } } });
    expect(answered.ok(), await answered.text()).toBe(true);
    const done = await answering.request.post(`/api/app/run/${id}/response/complete?t=${token}`);
    expect(done.ok(), await done.text()).toBe(true);
    await answering.close();
  }

  // A: the panel of someone who answered shows the answers first; the details fold away.
  await page.goto(`/surveys/${id}/participants`);
  await page.getByText("stefan.huber@example.org").click();
  const panel = page.getByRole("dialog");
  const answers = panel.getByRole("region", { name: "Answers" });
  await expect(answers).toContainText("Complete");
  await expect(answers).toContainText("4 of 4 questions");
  await expect(answers.getByRole("listitem")).toHaveCount(3);
  await expect(answers).toContainText("and 1 more");
  await expect(panel.getByRole("button", { name: /Email, name, address/ })).toBeVisible();
  expect((await new AxeBuilder({ page }).include(".person-panel").analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("see-answers-panel.png"), animations: "disabled" });

  // C: Results, narrowed to the person, their response open; the address can be shared.
  await answers.getByRole("button", { name: "See all answers →" }).click();
  await expect(page).toHaveURL(/\/results\?person=[^&]+&response=/);
  const response = page.getByRole("complementary", { name: "Response" });
  await expect(response.getByRole("heading", { name: "Stefan Huber" })).toBeVisible();
  await expect(response).toContainText("stefan.huber@example.org");
  await expect(response).toContainText("More evenings like the last one.");
  await expect(page.getByText("Person: Stefan Huber")).toBeVisible();
  await expect(page.getByText("Only Stefan Huber's response")).toBeVisible();
  await expect(page.getByRole("grid", { name: "Responses" }).getByRole("row")).toHaveCount(2);
  await page.screenshot({ path: info.outputPath("see-answers-results.png"), animations: "disabled" });

  // A reload keeps the person; Show all lifts the filter and keeps the response open.
  await page.reload();
  await expect(page.getByRole("complementary", { name: "Response" }).getByRole("heading", { name: "Stefan Huber" })).toBeVisible();
  await page.getByRole("button", { name: "Show all 2" }).click();
  await expect(page.getByText("Person: Stefan Huber")).toHaveCount(0);
  await expect(page.getByRole("grid", { name: "Responses" }).getByRole("row")).toHaveCount(3);
  await expect(page).toHaveURL(/\/results$/);

  // Back to the person's panel.
  await page.getByRole("complementary", { name: "Response" }).getByRole("button", { name: "Open in Participants" }).click();
  await expect(page).toHaveURL(/\/participants\?person=/);
  await expect(page.getByRole("dialog").getByRole("region", { name: "Answers" })).toBeVisible();
});

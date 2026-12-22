// SPDX-License-Identifier: AGPL-3.0-only
// A response as the person saw it (W77, AWK-139): the pane switches to the survey's own pages, read-only, with the
// answers chosen; a page the logic skipped says why; Full size goes page by page on a computer or a phone.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

const en = (text: string) => ({ en: text });

const definition = {
  schemaVersion: 1,
  languages: ["en"],
  defaultLanguage: "en",
  pages: [
    {
      id: "p1",
      title: en("Your visit"),
      questions: [
        { id: "q1", variable: "WHEN", type: "date", text: en("When did you last visit us?"), required: false },
        { id: "q2", variable: "BRANCH", type: "single", text: en("Which branch did you visit?"), required: false, options: [{ code: "1", label: en("Graz Center") }, { code: "2", label: en("Linz") }, { code: "3", label: en("Salzburg") }] },
      ],
    },
    {
      id: "p2",
      title: en("Cleanliness"),
      questions: [
        { id: "q3", variable: "CLEAN", type: "rating", text: en("How clean was the branch?"), required: false, scale: { min: 1, max: 5 } },
        { id: "q4", variable: "CAR", type: "yes-no", text: en("Did you come by car?"), required: false },
        { id: "q5", variable: "BETTER", type: "long-text", text: en("Anything we should do better?"), required: false },
      ],
    },
    {
      id: "p3",
      title: en("Parking"),
      showWhen: { match: "all", conditions: [{ question: "q4", op: "is", value: "1" }] },
      questions: [{ id: "q6", variable: "PARK", type: "yes-no", text: en("Was it easy to park?"), required: false }],
    },
  ],
};

test("an editor sees a response as the person saw it, and page by page at full size", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "desktop-en", "The Results pane is checked on a desktop.");
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill(owner.email);
  await page.getByLabel("Password", { exact: true }).fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys", exact: true })).toBeVisible();

  const created = await page.request.post("/api/app/surveys", { data: { title: "Branch visits seen", languages: ["en"], defaultLanguage: "en" } });
  const { id } = (await created.json()) as { id: string };
  const saved = await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition } });
  expect(saved.ok(), await saved.text()).toBe(true);
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);

  const answering = await browser.newContext({ ...info.project.use });
  expect((await answering.request.post(`/api/app/run/${id}/response`, { data: { language: "en" } })).ok()).toBe(true);
  expect((await answering.request.put(`/api/app/run/${id}/response/pages/p1`, { data: { answers: { q1: { date: "2026-12-02" }, q2: { option: "2" } } } })).ok()).toBe(true);
  const second = await answering.request.put(`/api/app/run/${id}/response/pages/p2`, { data: { answers: { q3: { number: 4 }, q4: { option: "0" }, q5: { text: "More evenings like the last one." } } } });
  expect(second.ok(), await second.text()).toBe(true);
  expect((await answering.request.post(`/api/app/run/${id}/response/complete`)).ok()).toBe(true);
  await answering.close();

  // A: the pane switches to the pages as they were shown, read-only, as tall as they are.
  await page.goto(`/surveys/${id}/results`);
  await page.getByRole("tab", { name: "Responses" }).click();
  await page.getByRole("grid", { name: "Responses" }).getByRole("row").nth(1).click();
  const pane = page.getByRole("complementary", { name: "Response" });
  await expect(pane).toContainText("More evenings like the last one.");
  await page.screenshot({ path: info.outputPath("answers-pane.png"), animations: "disabled" });
  await pane.getByRole("tab", { name: "As they saw it" }).click();
  const seen = pane.frameLocator("iframe[title='The response as the person saw it']");
  await expect(seen.getByText("Your visit")).toBeVisible();
  await expect(seen.getByRole("radio", { name: "Linz" })).toBeChecked();
  await expect(seen.getByRole("radio", { name: "Linz" })).toBeDisabled();
  await expect(seen.getByText(/Page 1 of 3 · seen \d\d:\d\d$/)).toBeVisible();
  await expect(seen.getByText(/Page 3 · “Parking” was not shown: /)).toBeVisible();
  await expect(seen.getByRole("button", { name: /Send|Next/ })).toHaveCount(0);
  // No second scrollbar: the frame is as tall as its pages, the pane scrolls.
  const frame = pane.locator("iframe");
  await expect.poll(async () => frame.evaluate((element: HTMLIFrameElement) => element.contentDocument!.documentElement.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
  // Nothing is cut at the side: neither the pane nor the survey in it scrolls sideways.
  expect(await page.locator(".results-panel__body").evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
  // Only the answers scroll (AWK-140): the head, the person and the tabs stay where they are.
  const tabs = pane.getByRole("tab", { name: "As they saw it" });
  const before = (await tabs.boundingBox())!.y;
  await page.locator(".results-panel__body").evaluate((element) => element.scrollTo(0, 400));
  await expect.poll(() => page.locator(".results-panel__body").evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect((await tabs.boundingBox())!.y).toBe(before);
  await page.locator(".results-panel__body").evaluate((element) => element.scrollTo(0, 0));
  expect(await frame.evaluate((element: HTMLIFrameElement) => element.contentDocument!.documentElement.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
  expect((await new AxeBuilder({ page }).include(".results-panel").analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("as-they-saw-it-pane.png"), animations: "disabled" });

  // B: Full size, page by page; the view stays As they saw it for the next visit.
  await pane.getByRole("button", { name: /Full size/ }).click();
  const full = page.getByRole("dialog", { name: "The response as the person saw it" });
  const pages = full.getByRole("navigation", { name: "Pages" });
  await expect(pages.getByRole("button", { name: /1 · Your visit/ })).toHaveAttribute("aria-current", "page");
  await expect(pages).toContainText("3 · Parking");
  await expect(pages).toContainText("skipped");
  await expect(pages).toContainText("Thank you");
  // The pages are beside the app's menu, not under it.
  expect((await pages.boundingBox())!.x).toBeGreaterThanOrEqual(232);
  await full.getByRole("button", { name: "Next page" }).click();
  const one = full.frameLocator("iframe");
  await expect(one.getByText("How clean was the branch?")).toBeVisible();
  await expect(one.getByText("Your visit")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("as-they-saw-it-full.png"), animations: "disabled" });
  await full.getByRole("tab", { name: "Phone" }).click();
  await expect(full.locator(".results-seen--phone")).toBeVisible();
  await page.screenshot({ path: info.outputPath("as-they-saw-it-phone.png"), animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(full).toHaveCount(0);
  await expect(pane).toBeVisible();

  await page.reload();
  await page.getByRole("tab", { name: "Responses" }).click();
  await page.getByRole("grid", { name: "Responses" }).getByRole("row").nth(1).click();
  await expect(page.getByRole("complementary", { name: "Response" }).getByRole("tab", { name: "As they saw it" })).toHaveAttribute("aria-selected", "true");
});

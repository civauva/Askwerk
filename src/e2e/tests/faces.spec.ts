// SPDX-License-Identifier: AGPL-3.0-only
// Faces (W74, AWK-135): Askwerk draws the faces itself; the chosen one fills with its mood and its word shows under it.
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
        { id: "q1", variable: "CLEAN", type: "rating", display: "faces", text: { en: "How clean was the branch?" }, required: false, scale: { min: 1, max: 5, minLabel: { en: "Very dirty" }, maxLabel: { en: "Spotless" } } },
      ],
    },
  ],
};

test("a participant chooses a face: it fills with its mood and says its word", async ({ page, browser }, info) => {
  await page.goto("/");
  await page.getByLabel(/^(Email|E-Mail)$/).fill(owner.email);
  await page.getByLabel(/^(Password|Passwort)$/).fill(owner.password);
  await page.getByRole("button", { name: /^(Sign in|Anmelden)$/ }).click();
  await page.getByRole("textbox", { name: /^(Digit|Ziffer) 1/ }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: /^(Confirm|Bestätigen)$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^(Surveys|Umfragen)$/ })).toBeVisible();

  const created = await page.request.post("/api/app/surveys", { data: { title: `Branch visit ${info.project.name}`, languages: ["en"], defaultLanguage: "en" } });
  const { id } = (await created.json()) as { id: string };
  const saved = await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition } });
  expect(saved.ok(), await saved.text()).toBe(true);
  const published = await page.request.post(`/api/app/surveys/${id}/publish`);
  const { links } = (await published.json()) as { links: { url: string }[] };

  const context = await browser.newContext({ ...info.project.use });
  const respondent = await context.newPage();
  await respondent.goto(new URL(links[0]!.url).pathname);
  await respondent.getByRole("button", { name: /^(Start the survey|Umfrage starten)$/ }).click();

  const faces = respondent.locator("svg.run-face");
  await expect(faces).toHaveCount(5);
  expect(await respondent.locator(".run-scale").textContent()).not.toMatch(/[\u{1F600}-\u{1F64F}]/u);
  await respondent.screenshot({ path: info.outputPath(`faces-waiting-${info.project.name}.png`) });

  await respondent.locator(".run-scale__step").nth(3).click();
  await expect(respondent.locator(".run-scale__step--on .run-face__word")).toHaveText(/^(Good|Gut)$/);
  // Mid-jump, then settled.
  await respondent.waitForTimeout(120);
  await respondent.screenshot({ path: info.outputPath(`faces-jump-${info.project.name}.png`) });
  await respondent.waitForTimeout(900);
  const head = await respondent.locator(".run-scale__step--on .run-face__head").evaluate((element) => getComputedStyle(element).fill);
  expect(head).toBe("rgb(140, 191, 74)");
  expect((await new AxeBuilder({ page: respondent }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await respondent.screenshot({ path: info.outputPath(`faces-chosen-${info.project.name}.png`) });
  await context.close();
});

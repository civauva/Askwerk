// SPDX-License-Identifier: AGPL-3.0-only
// The demo survey (AWK-23): every organisation has it, published, and respondents can open every page.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

const text = {
  "desktop-en": { start: "Start the survey", page: "Page 1 of 3 · Your visit" },
  "phone-de": { start: "Umfrage starten", page: "Seite 1 von 3 · Ihr Besuch" },
} as const;

test("the demo survey is in the list and opens for respondents", async ({ page, browser }, info) => {
  const t = text[info.project.name as keyof typeof text];
  await page.goto("/");
  await page.getByLabel(/^(Email|E-Mail)$/).fill(owner.email);
  await page.getByLabel(/^(Password|Passwort)$/).fill(owner.password);
  await page.getByRole("button", { name: /^(Sign in|Anmelden)$/ }).click();
  await page.getByRole("textbox", { name: /^(Digit 1 of 6|Ziffer 1 von 6)$/ }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: /^(Confirm|Bestätigen)$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^(Surveys|Umfragen)$/ })).toBeVisible();

  const list = (await (await page.request.get("/api/app/surveys?search=Customer%20satisfaction%202026")).json()) as { items: { id: string; title: string; isDemo?: boolean }[] };
  const demo = list.items.find((item) => item.isDemo === true && item.title === "Customer satisfaction 2026")!;

  // The Demo mark and the switch beside the filters (W48, AWK-78). The switch is not stored here, so the other flows,
  // signed in as the same owner, keep seeing the demos.
  if (info.project.name === "desktop-en") {
    await page.route("**/api/app/account/demos", (route) => route.fulfill({ status: 204 }));
    await page.getByRole("searchbox", { name: "Search surveys" }).fill("Customer satisfaction 2026");
    const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: "Customer satisfaction 2026", exact: true }) });
    await expect(row.getByText("Demo", { exact: true })).toBeVisible();
    const demos = page.getByRole("switch", { name: "Demo surveys" });
    await expect(demos).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("row")).toHaveCount(2);
    await page.screenshot({ path: info.outputPath("surveys-demos-on.png") });
    await demos.click();
    await expect(row).toHaveCount(0);
    await expect(page.getByText(/demo surveys? hidden/)).toBeVisible();
    await page.screenshot({ path: info.outputPath("surveys-demos-off.png") });
    await demos.click();
    await expect(row).toHaveCount(1);
  }
  const context = await browser.newContext({ ...info.project.use });
  const respondent = await context.newPage();
  await respondent.goto(`/s/${demo.id}`);
  await respondent.getByRole("button", { name: t.start }).click();

  // The progress label; a theme with the title over a picture repeats it under the title (W35).
  await expect(respondent.getByRole("status").filter({ hasText: t.page })).toBeVisible();
  // The questions rise in one after another (W56); contrast is checked once they are all there. The slider's handle
  // wiggles until touched (AWK-141), so only the animations that end are waited for.
  await respondent.waitForFunction(() => document.getAnimations().every((animation) => animation.effect?.getTiming().iterations === Infinity));
  expect((await new AxeBuilder({ page: respondent }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await respondent.screenshot({ path: info.outputPath(`demo-page-1-${info.project.name}.png`), fullPage: true });
  // Answered: the chosen face and the slider filled up to the answer.
  await respondent.getByRole("group", { name: /(How clean|Wie sauber)/ }).locator("label").nth(3).click();
  await respondent.getByRole("slider").focus();
  await respondent.keyboard.press("ArrowRight");
  await respondent.keyboard.press("ArrowRight");
  await respondent.screenshot({ path: info.outputPath(`demo-page-1-answered-${info.project.name}.png`), fullPage: true });
  await context.close();
});

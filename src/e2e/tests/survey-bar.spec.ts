// SPDX-License-Identifier: AGPL-3.0-only
// The survey bar stays at the top (AWK-88): pages that scroll keep it in view, and Questions, whose columns scroll
// on their own, does not scroll the window at all.
import { expect, test, type Page } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys" })).toBeVisible();
}

test("the survey bar stays at the top while a survey's page scrolls", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-en", "Measured once, on a desktop.");
  await page.setViewportSize({ width: 1280, height: 640 });
  await signIn(page);
  const created = await page.request.post("/api/app/samples/employees", { data: { title: "Survey bar" } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };

  for (const place of ["", "/results", "/look", "/survey-settings"]) {
    await page.goto(`/surveys/${id}${place}`);
    const bar = page.locator(".shell-main .survey-bar");
    await expect(bar).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 10_000));
    await expect.poll(async () => Math.round((await bar.boundingBox())!.y), { message: `bar on ${place || "/questions"}` }).toBe(0);
  }

  // Questions: the outline, the canvas and the settings scroll by themselves; the window does not.
  await page.goto(`/surveys/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: "Questions" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: /outline|Gliederung|Questions/i }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
});

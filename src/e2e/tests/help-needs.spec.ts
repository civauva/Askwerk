// SPDX-License-Identifier: AGPL-3.0-only
// Help says what a missing control needs (AWK-131, W74): on a draft's Share page, Copy the link needs Publish first;
// its step goes to Questions and shows Publish there. On Themes with no theme open, Delete needs a theme first.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

test("Help says what a missing control needs and goes there", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-en", "Help's steps are the same everywhere; one desktop run shows them.");
  await page.goto("/");
  await page.getByLabel(/^(Email|E-Mail)$/).fill(owner.email);
  await page.getByLabel(/^(Password|Passwort)$/).fill(owner.password);
  await page.getByRole("button", { name: /^(Sign in|Anmelden)$/ }).click();
  await page.getByRole("textbox", { name: /^(Digit 1 of 6|Ziffer 1 von 6)$/ }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: /^(Confirm|Bestätigen)$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^(Surveys|Umfragen)$/ })).toBeVisible();

  const created = await page.request.post("/api/app/surveys", { data: { title: "Staff survey", languages: ["en"], defaultLanguage: "en" } });
  const { id } = (await created.json()) as { id: string };

  // Share on a draft: nothing to copy yet.
  await page.goto(`/surveys/${id}/share`);
  await page.getByRole("button", { name: "Help", exact: true }).click();
  const help = page.getByRole("complementary", { name: "Help" });
  await expect(help.getByText("Publish first").first()).toBeVisible();
  await expect(help.getByText("Not on the page right now.")).toHaveCount(0);
  await help.getByRole("button", { name: "Show me: Copy the link" }).click();
  const steps = help.getByRole("list", { name: "Steps for Copy the link" });
  await expect(help.getByText("The survey is still a draft, so it has no link yet.")).toBeVisible();
  expect((await new AxeBuilder({ page }).include("aside").analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("b-share-publish-first.png") });

  // Go there: Questions opens and Publish is shown there.
  await steps.getByRole("button", { name: /Go there/ }).click();
  await expect(page).toHaveURL(new RegExp(`/surveys/${id}$`));
  await expect(page.getByRole("dialog", { name: "Publish it" })).not.toContainText("**");
  await page.screenshot({ path: info.outputPath("b-go-there-publish.png") });

  // Themes with no theme yet: Delete needs one, and the list of themes a preset first. Help stays open.
  await page.goto("/look");
  await expect(help.getByText("Open a theme first").first()).toBeVisible();
  await help.getByRole("button", { name: "Show me: Delete a theme" }).click();
  const themeSteps = help.getByRole("list", { name: "Steps for Delete a theme" });
  await expect(themeSteps.getByRole("listitem")).toHaveText([/Click a preset/, /Click one of your themes in the list/, /Choose Delete below its settings/]);
  await page.screenshot({ path: info.outputPath("a-themes-open-first.png") });
});

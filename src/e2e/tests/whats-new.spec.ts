// SPDX-License-Identifier: AGPL-3.0-only
// W51 (AWK-84): the version beside the logo opens the history of every version. The image under test is a development
// build, so it says "dev"; the history lists the release notes in releases/, 0.1.0 first among them. What's new and the
// update offer are covered by the designer's unit tests.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { openSidebar } from "./nav";
import { owner, readTwoFactorKey, totp } from "./owner";

test("the version beside the logo opens the history", async ({ page }, info) => {
  const german = info.project.name === "phone-de";
  await page.goto("/");
  await page.getByLabel(german ? "E-Mail" : "Email").fill(owner.email);
  await page.getByLabel(german ? "Passwort" : "Password").fill(owner.password);
  await page.getByRole("button", { name: german ? "Anmelden" : "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: german ? "Ziffer 1 von 6" : "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: german ? "Bestätigen" : "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: german ? "Umfragen" : "Surveys" })).toBeVisible();

  await openSidebar(page);
  const side = page.getByRole("complementary", { name: "Navigation" });
  const version = side.getByRole("link", { name: german ? "Entwicklungsversion" : "Development build" });
  await expect(version).toBeVisible();
  // It sits beside the logo, at the top of the sidebar.
  await expect(side.locator(".shell-side__head").getByRole("link", { name: german ? "Entwicklungsversion" : "Development build" })).toHaveText("dev");
  await side.screenshot({ path: info.outputPath(`sidebar-version-${info.project.name}.png`) });

  await version.click();

  await expect(page).toHaveURL(/\/whats-new$/);
  await expect(page.getByRole("heading", { level: 1, name: german ? "Neuigkeiten" : "What's new" })).toBeVisible();
  await expect(page.getByText(german ? "Sie nutzen eine Entwicklungsversion." : "You run a development build.", { exact: false })).toBeVisible();
  // The notes of 0.1.0, the first version, in the person's language.
  await expect(page.getByText(german ? "Umfrage-Kits und Themes." : "Survey kits and Themes.").first()).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath(`whats-new-${info.project.name}.png`) });

  // The address opens it directly, too.
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: german ? "Neuigkeiten" : "What's new" })).toBeVisible();
});

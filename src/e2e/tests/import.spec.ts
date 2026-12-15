// SPDX-License-Identifier: AGPL-3.0-only
// W67 (AWK-123): New survey → From a file. The owner drops a LimeSurvey export, reads what was found and what changed,
// creates the draft and checks the note in the designer, then closes it. A file that is no survey export makes
// nothing. The screenshots are the documentation's and the comparison with W67.
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

const lss = readFileSync(resolve(import.meta.dirname, "../../backend/Askwerk.Tests.Application/SurveyImports/Files/limesurvey6.lss"));

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys" })).toBeVisible();
}

test("an owner imports a LimeSurvey export and checks what changed", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-en", "Read on a desktop.");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);

  await page.getByRole("button", { name: "New survey" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New survey" });
  await dialog.getByRole("radio", { name: "From a file" }).check();
  await expect(dialog.getByText("Drop a survey file here")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Create" })).toBeDisabled();

  await dialog.getByLabel("or choose a file").setInputFiles({ name: "responses_2025.html", mimeType: "text/html", buffer: Buffer.from("<html><body>Answers</body></html>") });
  await expect(dialog.getByRole("alert")).toContainText("This is not a survey export.");
  await expect(dialog.getByRole("button", { name: "Create" })).toBeDisabled();
  await page.screenshot({ path: info.outputPath("import-refused.png") });
  await dialog.getByRole("button", { name: "Other file" }).click();

  await dialog.getByLabel("or choose a file").setInputFiles({ name: "limesurvey_survey_482913.lss", mimeType: "application/xml", buffer: lss });
  await expect(dialog.getByText("LimeSurvey 6 · 2 pages · 13 questions · German, English")).toBeVisible();
  await expect(dialog.getByRole("list", { name: "What changed" }).getByRole("listitem")).toHaveCount(8);
  await expect(dialog.getByLabel(/^Title/)).toHaveValue("Kundenzufriedenheit 2025");
  const checked = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
  expect(checked.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`)).toEqual([]);
  await page.screenshot({ path: info.outputPath("import-file.png") });

  await dialog.getByRole("button", { name: "Create" }).click();
  const note = page.getByRole("region", { name: "Imported from LimeSurvey: 8 things to check" });
  await expect(note).toBeVisible();
  await expect(note).toContainText("Equation (hidden calculation): Askwerk has no equations.");
  await page.screenshot({ path: info.outputPath("import-note.png") });

  await note.getByRole("button", { name: "Go to Q6" }).click();
  const closed = page.waitForResponse((response) => response.url().endsWith("/import-note") && response.request().method() === "DELETE");
  await note.getByRole("button", { name: "Done, close" }).click();
  expect((await closed).status()).toBe(204);
  await expect(note).toBeHidden();
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Outline" })).toBeVisible();
  await expect(page.getByRole("region", { name: /Imported from LimeSurvey/ })).toHaveCount(0);
});

// SPDX-License-Identifier: AGPL-3.0-only
// The Audit log (W64, AWK-112): an owner sees who did what in the organisation, opens an entry, checks the log and
// exports it; as installation administrator also the installation's own log.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";
import { expectRoomInRows } from "./rows";

test("an owner reads the audit log, opens an entry, checks the log and exports it, and sees the installation's log", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-en", "The audit log is read from a desktop.");
  await page.goto("/");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys" })).toBeVisible();

  const side = page.getByRole("complementary", { name: "Navigation" });
  const administration = side.getByRole("button", { name: /^Administration/ });

  if ((await administration.getAttribute("aria-expanded")) === "false") {
    await administration.click();
  }

  await side.locator('a[href="/audit"]').click();
  await expect(page.getByRole("heading", { level: 1, name: "Audit log" })).toBeVisible();
  await expect(page.getByText(/Everything people, API keys and Askwerk itself did/)).toBeVisible();
  const grid = page.getByRole("grid", { name: "Audit log" });
  // The organisation's first entry is the oldest: other tests may have written many since, so it is loaded page by page.
  const first = grid.getByText("Created the organisation");
  const showMore = page.getByRole("button", { name: "Show more" });

  await expect(grid.getByRole("row").nth(1)).toBeVisible();

  while (!(await first.isVisible()) && (await showMore.isVisible())) {
    const rows = await grid.getByRole("row").count();
    await showMore.click();
    await expect.poll(() => grid.getByRole("row").count()).toBeGreaterThan(rows);
  }

  await expect(first).toBeVisible();

  await page.getByRole("button", { name: "Verify now" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Intact" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "checked today" })).toBeVisible();

  await page.getByRole("button", { name: /^Export/ }).click();
  await expect(page.getByRole("menuitem", { name: /^CSV/ })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await expectRoomInRows(page);
  await page.screenshot({ path: info.outputPath("audit-log-desktop-en.png") });
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: /^CSV/ }).click();
  expect((await download).suggestedFilename()).toMatch(/^audit-log-\d{4}-\d{2}-\d{2}\.csv$/);
  await expect(grid.getByText("Exported the audit log")).toBeHidden();

  await grid.getByText("Created the organisation").click();
  const entry = page.getByRole("complementary", { name: "Created the organisation" });
  await expect(entry.getByText("anna@acme.at", { exact: false })).toBeVisible();
  await expect(entry.getByText(/^Entry \d+ of the organisation's log$/)).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("audit-entry-desktop-en.png") });
  await entry.getByRole("button", { name: "Close" }).click();
  await expect(entry).toBeHidden();

  await side.locator('a[href="/installation/audit"]').click();
  await expect(page.getByText(/Everything about this Askwerk as a whole/)).toBeVisible();
  await expect(page.getByRole("grid", { name: "Audit log" }).getByText("Set up Askwerk")).toBeVisible();
  await page.screenshot({ path: info.outputPath("installation-audit-desktop-en.png") });
});

// SPDX-License-Identifier: AGPL-3.0-only
// W66 (AWK-119): This Askwerk → Diagnostics. An installation administrator opens it from the sidebar and sees the
// parts, the last hour, background work and a browser error that was just reported, with its reference. The
// screenshot is the documentation's and the comparison with W66.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

test("an installation administrator reads Diagnostics", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-en", "Read on a desktop.");
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto("/");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys" })).toBeVisible();

  // The designer reports an error, as it does when something breaks in the browser.
  const reported = await page.request.post("/api/app/telemetry", {
    data: { service: "designer", records: [{ kind: "log", level: "error", name: "render.failed", message: "Cannot read properties of undefined", route: "/surveys/abc", traceId: "7d3e2c10a4b94f5e8c1d2e3f4a5b6c7d" }] },
  });
  expect(reported.ok()).toBe(true);

  await page.getByRole("button", { name: /^Administration/ }).click();
  await page.getByRole("link", { name: "Diagnostics" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Diagnostics" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Parts" })).toContainText("Ready · answers in");
  await expect(page.getByRole("region", { name: "Last hour" })).toContainText("Requests");
  await expect(page.getByRole("table", { name: "Background work" })).toContainText("Invitations and reminders");
  const errors = page.getByRole("table", { name: "Recent errors" });
  await expect(errors).toContainText("Designer · /surveys/abc");
  await expect(errors.getByRole("button", { name: "Copy reference 7d3e2c10a4b94f5e8c1d2e3f4a5b6c7d" })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("diagnostics.png"), fullPage: true });
});

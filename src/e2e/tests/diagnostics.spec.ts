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
  const errors = page.getByRole("table", { name: "Errors in the log" });
  await expect(errors).toContainText("Designer · /surveys/abc");
  await expect(errors.getByRole("button", { name: "Copy reference 7d3e2c10a4b94f5e8c1d2e3f4a5b6c7d" })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("diagnostics.png"), fullPage: true });
});

// W71 (AWK-129): importing people into a draft says so first; the refusal says why with a reference, and Diagnostics →
// Recent errors finds that reference. The screenshots are the comparison with W71.
test("a refused import says why, and Recent errors finds its reference", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-en", "Read on a desktop.");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys" })).toBeVisible();

  const created = await page.request.post("/api/app/surveys", { data: { title: "Draft for the error toast", languages: ["en"], defaultLanguage: "en" } });
  const { id } = (await created.json()) as { id: string };
  await page.goto(`/surveys/${id}/participants`);
  await page.getByRole("button", { name: /^\+ Add people/ }).click();
  await page.getByRole("menuitem", { name: /^Import a file/ }).click();
  const dialog = page.getByRole("dialog", { name: "Import people" });
  await expect(dialog.getByRole("note")).toContainText("This survey is a draft. People can be added once it is published.");
  await dialog.getByRole("textbox", { name: /or paste a table/ }).fill("E-Mail-Adresse\tVorname\tNachname\nlena@acme.at\tLena\tGruber\n");
  await dialog.getByRole("button", { name: "Read" }).click();
  await dialog.getByRole("radio", { name: /Add them, send later/ }).check();
  await dialog.getByRole("button", { name: "Import 1 person" }).click();

  const toast = page.getByRole("alert").filter({ hasText: "The people were not added" });
  await expect(toast).toContainText("This survey is still a draft. Publish it, then import again: your columns are kept.");
  const reference = (await toast.locator("code").textContent()) ?? "";
  expect(reference).toMatch(/^[0-9A-F]{8}$/);
  await expect(dialog.getByRole("table", { name: "Which column is what" })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("error-toast.png") });

  await toast.getByRole("button", { name: "Close" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.goto("/installation/diagnostics");
  await page.getByRole("searchbox", { name: "Search" }).fill(reference);
  const recent = page.getByRole("table", { name: "Recent errors" });
  await expect(recent.getByRole("row")).toHaveCount(2);
  await expect(recent).toContainText("Participants · Invite · Draft for the error toast");
  await expect(recent).toContainText("(not-published)");
  await expect(recent).toContainText(reference);
  await recent.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("recent-errors.png") });
});

// SPDX-License-Identifier: AGPL-3.0-only
// W50 (AWK-83): one view for everyone. The sidebar folds Administration and remembers it, This Askwerk sits at the
// foot of a tall sidebar, the Surveys heading has no "of …" line, and a question folds its rarer settings.
import { expect, test } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

test("Administration folds and is remembered, This Askwerk sits at the foot, and a question folds its rarer settings", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-en", "The sidebar is checked once, on a desktop.");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  const heading = page.getByRole("heading", { level: 1, name: "Surveys" });
  await expect(heading).toBeVisible();

  // The bar names the page; the page repeats no title of its own (AWK-90).
  await expect(page.locator(".shell-bar h1")).toHaveText("Surveys");
  await expect(page.locator("main h1")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("surveys-heading.png"), clip: { x: 0, y: 0, width: 1000, height: 220 } });

  // A new browser has never opened Administration: folded, with the count of its places.
  const side = page.getByRole("complementary", { name: "Navigation" });
  const administration = side.getByRole("button", { name: /^Administration/ });
  await expect(administration).toHaveAttribute("aria-expanded", "false");
  // This Askwerk folds with Administration and counts in it: 7 places and its 6 (Backups since AWK-108, Audit log since AWK-112, Diagnostics since AWK-119).
  await expect(administration).toHaveText(/Administration\s*13/);
  await expect(side.getByRole("link", { name: "Members" })).toHaveCount(0);
  const install = side.locator(".shell-install");
  await expect(install).toHaveCount(0);
  await side.screenshot({ path: info.outputPath("sidebar-folded.png") });

  await administration.click();
  await expect(side.getByRole("link", { name: "Members" })).toBeVisible();
  // Open, This Askwerk sits at the foot, right above the person.
  const me = side.locator(".shell-me");
  expect(Math.round((await me.boundingBox())!.y - ((await install.boundingBox())!.y + (await install.boundingBox())!.height))).toBeLessThanOrEqual(1);
  await page.reload();
  await expect(side.getByRole("button", { name: "Administration" })).toHaveAttribute("aria-expanded", "true");
  await side.screenshot({ path: info.outputPath("sidebar-open.png") });

  // A short window: This Askwerk follows Administration and the sidebar scrolls.
  await page.setViewportSize({ width: 1440, height: 600 });
  const nav = side.getByRole("navigation", { name: "Navigation" });
  expect(await nav.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await side.screenshot({ path: info.outputPath("sidebar-short.png") });
  await page.setViewportSize({ width: 1440, height: 1000 });

  // A question with a name the designer gave it: More settings is folded, with a hint of what is inside.
  const created = await page.request.post("/api/app/surveys", { data: { title: "More settings", languages: ["en"], defaultLanguage: "en" } });
  const { id } = (await created.json()) as { id: string };
  const definition = {
    schemaVersion: 1,
    languages: ["en"],
    defaultLanguage: "en",
    pages: [{ id: "p1", questions: [{ id: "q1", variable: "Q1", type: "dropdown", text: { en: "Which team are you in?" }, required: true, options: ["Sales", "Service", "Production", "Administration"].map((label, n) => ({ code: String(n + 1), label: { en: label } })) }] }],
  };
  expect((await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition } })).ok()).toBe(true);
  await page.goto(`/surveys/${id}`);
  await page.getByRole("navigation", { name: "Outline" }).getByRole("button", { name: /Which team are you in\?/ }).click();
  const inspector = page.getByRole("complementary", { name: "Question settings" });
  const more = inspector.getByRole("button", { name: "More settings" });
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(inspector.getByRole("textbox", { name: "Variable name" })).toHaveCount(0);
  await inspector.screenshot({ path: info.outputPath("question-more-folded.png") });
  await more.click();
  await expect(inspector.getByRole("textbox", { name: "Variable name" })).toHaveValue("Q1");
  await inspector.getByRole("switch", { name: /Show .Don't know./ }).click();
  await expect(inspector.getByRole("group", { name: "Show this question" })).toBeVisible();
  await inspector.screenshot({ path: info.outputPath("question-more-open.png") });
});

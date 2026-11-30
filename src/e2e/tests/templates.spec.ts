// SPDX-License-Identifier: AGPL-3.0-only
// Lists as cards and survey kits in the designer (W32, W49c): each survey's front page in its look, Askwerk's kit
// copied to ours, edited like a survey, given a theme, and used for a new survey that follows that theme.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { goTo } from "./nav";
import { owner, readTwoFactorKey, totp } from "./owner";

test("an owner sees surveys and kits as cards, edits a copy of Askwerk's kit, gives it a theme and starts a survey from it", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-en", "Cards and kit editing are checked on a desktop.");
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill(owner.email);
  await page.getByLabel("Password", { exact: true }).fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys", exact: true })).toBeVisible();

  // The menu (W49c): Surveys and Contacts, then the Library, then Administration.
  const side = page.getByRole("complementary", { name: "Navigation" });
  await expect(side.getByRole("heading", { name: "Library" })).toBeVisible();
  await expect(side.getByRole("link", { name: "Survey kits" })).toBeVisible();
  await side.screenshot({ path: info.outputPath("menu.png") });

  // A theme for the kit to pick, made from the organisation's look as it is now.
  const theme = `Panorama ${Date.now().toString(36)}`;
  const surveys = (await (await page.request.get("/api/app/surveys")).json()) as { items: { id: string }[] };
  const look = (await (await page.request.get(`/api/app/surveys/${surveys.items[0]!.id}/look`)).json()) as { tokens: unknown };
  expect((await page.request.post("/api/app/themes", { data: { name: theme, tokens: look.tokens } })).ok()).toBe(true);

  // Surveys as cards: the welcome page of each survey in its own look.
  await page.getByRole("button", { name: "▦ Cards" }).click();
  const cards = page.getByRole("list", { name: "Surveys" });
  await expect(cards.getByRole("listitem").first()).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("surveys-cards.png"), fullPage: true });
  // The key result instead of the contents (W38): NPS, average or top choice with its spread.
  await page.getByRole("button", { name: "Key result" }).click();
  await expect(page.getByRole("list", { name: "Surveys" }).getByText(/^First (rating|choice)$/).first()).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("surveys-key.png"), fullPage: true });
  await page.getByRole("button", { name: "Contents" }).click();
  await page.getByRole("button", { name: "☰ List" }).click();

  // Survey kits: Askwerk's copied to ours opens in the designer as a kit.
  await goTo(page, "Survey kits");
  await expect(page.getByRole("heading", { level: 1, name: "Survey kits" })).toBeVisible();
  await page.getByRole("button", { name: "▦ Cards" }).click();
  await expect(page.getByRole("list", { name: "Survey kits" }).getByRole("listitem").first()).toBeVisible();
  await page.screenshot({ path: info.outputPath("templates-cards.png"), fullPage: true });
  // A card has one action (Use kit or Edit kit); copying Askwerk's to ours is in the list.
  await page.getByRole("button", { name: "☰ List" }).click();
  await expect(page.getByRole("grid", { name: "Survey kits" }).getByRole("columnheader", { name: "Surveys made" })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("survey-kits.png"), fullPage: true });
  await page.getByRole("button", { name: "Copy NPS, short to our kits" }).click();

  const bar = page.getByRole("banner", { name: "Survey" });
  await expect(bar.getByText(/^Kit ·/)).toBeVisible();
  // Below 1,600 px the hint gives way (W39) and stays as the chip's tooltip, so the bar's actions always fit.
  await expect(bar.locator(".survey-bar__template")).toHaveAttribute("title", "Edits save by themselves · no publishing, no results");
  await expect(bar.getByRole("button", { name: "Use for a new survey" })).toBeInViewport();
  await expect(page.getByRole("link", { name: "All survey kits" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Publish" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Share" })).toHaveCount(0);
  expect((await new AxeBuilder({ page }).exclude("iframe").analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("template-editing.png") });
  // The editor is exactly the window's height: the page itself never scrolls, not even by the pixel of a hidden
  // live region, so a full-page capture shows the editor to the bottom.
  expect(await page.evaluate(() => document.scrollingElement!.scrollHeight - innerHeight)).toBe(0);

  // The kit's Theme (W49c): no colours or fonts, the kit picks one of the organisation's themes.
  await page.getByRole("navigation", { name: "Survey" }).getByRole("link", { name: "Theme" }).click();
  const kitSide = page.getByRole("complementary", { name: "Theme settings" });
  await kitSide.getByRole("button", { name: /^Theme / }).click();
  await page.getByRole("option", { name: theme }).click();
  await expect(kitSide.getByRole("link", { name: `Edit ${theme} in Themes` })).toBeVisible();
  await expect(kitSide.getByText(/Surveys made from this kit use this theme/)).toBeVisible();
  await expect(kitSide.getByRole("tab", { name: "Style" })).toHaveCount(0);
  expect((await new AxeBuilder({ page }).exclude("iframe").analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("kit-theme.png") });

  // A survey made from the kit follows its theme and says where it comes from.
  await bar.getByRole("button", { name: "Use for a new survey" }).click();
  await expect(page.getByRole("banner", { name: "Survey" }).getByRole("button", { name: "Publish" })).toBeVisible();
  await expect(page.getByRole("banner", { name: "Survey" }).getByText(/^Kit ·/)).toHaveCount(0);
  await page.getByRole("navigation", { name: "Survey" }).getByRole("link", { name: "Theme" }).click();
  const followSide = page.getByRole("complementary", { name: "Theme settings" });
  await expect(followSide.getByText(/^from kit/)).toBeVisible();
  await expect(followSide.getByRole("link", { name: "NPS, short" })).toBeVisible();
  await expect(followSide.getByText(`follows changes to ${theme}`, { exact: false })).toBeVisible();
  await expect(followSide.getByRole("button", { name: "Make it this survey's own" })).toBeVisible();
  expect((await new AxeBuilder({ page }).exclude("iframe").analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("survey-theme-from-kit.png") });

  // Themes: each theme says how many kits and surveys use it. Inside a survey the sidebar shows the survey's places.
  await page.getByRole("link", { name: "All surveys" }).click();
  await goTo(page, "Themes");
  await expect(page.getByRole("heading", { level: 1, name: "Themes" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Themes" }).getByRole("button", { name: new RegExp(`^${theme}`) })).toContainText("Used by: 1 kit · 1 survey");
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath("themes.png") });
});

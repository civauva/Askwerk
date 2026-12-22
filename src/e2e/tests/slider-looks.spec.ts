// SPDX-License-Identifier: AGPL-3.0-only
// The slider in three looks (AWK-141): a filled track with the value on the handle, a ruler with a big number and bars
// that rise. Untouched, nothing is filled; answered, each shows the answer; keys and screen readers work the same.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

const both = (de: string, en: string) => ({ de, en });
const scale = { min: 0, max: 60, step: 1, minLabel: both("Gar nicht", "No wait"), maxLabel: both("Lange", "Long wait") };
const definition = {
  schemaVersion: 1,
  languages: ["de", "en"],
  defaultLanguage: "en",
  pages: [
    {
      id: "p1",
      questions: [
        { id: "q1", variable: "WAIT", type: "slider", text: both("Wie lange haben Sie gewartet (in Minuten)?", "About how long did you wait (in minutes)?"), required: false, scale },
        { id: "q2", variable: "QUEUE", type: "slider", text: both("Wie lange war die Schlange (in Minuten)?", "How long was the queue (in minutes)?"), required: false, scale: { ...scale, look: "ruler" } },
        { id: "q3", variable: "LOUD", type: "slider", text: both("Wie laut war es?", "How loud was it?"), required: false, scale: { ...scale, look: "bars" } },
      ],
    },
  ],
};

/** Past the welcome, if the survey shows one. */
async function questions(page: Page) {
  const start = page.getByRole("button", { name: /^(Start|Begin|Umfrage starten|Los geht)/ });
  await expect(page.getByRole("slider").first().or(start)).toBeVisible();
  if (await start.isVisible()) {
    await start.click();
  }
  await expect(page.getByRole("slider")).toHaveCount(3);
}

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel(/^(Email|E-Mail)$/).fill(owner.email);
  await page.getByLabel(/^(Password|Passwort)$/).fill(owner.password);
  await page.getByRole("button", { name: /^(Sign in|Anmelden)$/ }).click();
  await page.getByRole("textbox", { name: /1/ }).first().fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: /^(Confirm|Bestätigen)$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^(Surveys|Umfragen)$/ })).toBeVisible();
}

test("a slider comes in three looks, untouched until answered, and shows the answer in each", async ({ page, browser }, info) => {
  await signIn(page);
  const created = await page.request.post("/api/app/surveys", { data: { title: `Slider looks ${info.project.name}`, languages: ["de", "en"], defaultLanguage: "en" } });
  const { id } = (await created.json()) as { id: string };
  const saved = await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition } });
  expect(saved.ok(), await saved.text()).toBe(true);
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);

  const language = info.project.name === "phone-de" ? "de" : "en";
  await page.goto(`/s/${id}?lang=${language}`);
  await questions(page);
  const sliders = page.getByRole("slider");
  const drawn = page.locator(".run-slider");
  await expect(drawn.nth(0)).toHaveClass(/run-slider--untouched/);
  await expect(drawn.nth(0).locator(".run-slider__value")).toHaveCount(0);
  expect(await drawn.nth(0).locator(".run-slider__track").evaluate((track) => getComputedStyle(track, "::before").width)).toBe("0px");
  await expect(drawn.nth(2).locator(".run-slider__ticks i.in")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("slider-untouched.png"), fullPage: true, animations: "disabled" });

  await sliders.nth(0).fill("25");
  await sliders.nth(1).fill("25");
  await sliders.nth(2).fill("60");
  await expect(drawn.nth(0).locator(".run-slider__value")).toHaveText("25");
  await expect(drawn.nth(1).locator(".run-slider__big")).toHaveText("25");
  await expect(drawn.nth(2).locator(".run-slider__value")).toHaveText(language === "de" ? "Lange" : "Long wait");
  // Keys move it one step at a time, in every look.
  await sliders.nth(1).focus();
  await page.keyboard.press("ArrowRight");
  await expect(drawn.nth(1).locator(".run-slider__big")).toHaveText("26");
  await expect(sliders.nth(1)).toHaveAttribute("aria-valuetext", "26");
  // The handle sits where the value is: 25 of 60 is left of the middle.
  const area = (await drawn.nth(0).locator(".run-slider__area").boundingBox())!;
  const thumb = (await drawn.nth(0).locator(".run-slider__thumb").boundingBox())!;
  expect((thumb.x + thumb.width / 2 - area.x) / area.width).toBeCloseTo(0.42, 1);
  // Nothing sticks out at the sides.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  // Checked at rest: a value that is still popping in is half see-through.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const axe = await new AxeBuilder({ page }).include(".run").analyze();
  expect(axe.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => `${node.target.join(" ")} ${node.any.map((check) => check.message).join(" ")}`).join(" | ")}`)).toEqual([]);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: info.outputPath("slider-answered.png"), fullPage: true, animations: "disabled" });

  // In a dark look the colours follow it.
  const tokens = {
    schemaVersion: 1,
    colours: { accent: "#b8440c", onAccent: "#ffffff", background: "#f5f3ef", surface: "#ffffff", text: "#1d1b19", muted: "#6b655e", line: "#ddd8d0" },
    darkColours: { accent: "#ff7a3d", onAccent: "#1b1917", background: "#1b1917", surface: "#262320", text: "#f2eee8", muted: "#a59d93", line: "#3a3531" },
    mode: "dark",
    fonts: { heading: { family: "IBM Plex Sans" }, body: { family: "IBM Plex Sans" } },
    scale: "m",
    spacing: "normal",
    corners: "rounded",
    buttons: "filled",
    controls: "boxes",
    progress: "bar",
    layout: "card",
  };
  const theme = await page.request.post("/api/app/themes", { data: { name: `Dark sliders ${info.project.name}`, tokens } });
  expect(theme.ok(), await theme.text()).toBe(true);
  const { id: themeId } = (await theme.json()) as { id: string };
  expect((await page.request.put(`/api/app/surveys/${id}/theme`, { data: { themeId } })).ok()).toBe(true);
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);
  // A new visitor, so the survey starts afresh.
  const visitor = await browser.newContext({ ...info.project.use });
  const dark = await visitor.newPage();
  await dark.goto(`/s/${id}?lang=${language}`);
  await questions(dark);
  await dark.getByRole("slider").nth(0).fill("40");
  await dark.getByRole("slider").nth(1).fill("10");
  await dark.getByRole("slider").nth(2).fill("35");
  await dark.mouse.move(0, 0);
  await dark.screenshot({ path: info.outputPath("slider-dark.png"), fullPage: true, animations: "disabled" });
  await visitor.close();
});

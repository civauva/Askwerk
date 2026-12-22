// SPDX-License-Identifier: AGPL-3.0-only
// An "Other" option shown as a tile: its field moves below the label when they don't fit side by side, so the label
// keeps whole words instead of one letter a line. In a wide row the field stays beside the label.
import { expect, test, type Page } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

const both = (de: string, en: string) => ({ de, en });
const options = [
  { code: "1", label: both("Einkaufen", "Shopping") },
  { code: "2", label: both("Beratung", "Advice") },
  { code: "3", label: both("Reparatur oder Umtausch", "Repair or exchange") },
];
const definition = {
  schemaVersion: 1,
  languages: ["de", "en"],
  defaultLanguage: "en",
  pages: [
    {
      id: "p1",
      questions: [
        {
          id: "q1",
          variable: "REASON",
          type: "single",
          text: both("Was war der Hauptgrund für Ihren Besuch?", "What was the main reason for your visit?"),
          required: false,
          options,
          other: { code: "9", label: both("Sonstiges, bitte angeben:", "Other, please specify:"), variable: "REASON_OTHER" },
        },
      ],
    },
  ],
};

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel(/^(Email|E-Mail)$/).fill(owner.email);
  await page.getByLabel(/^(Password|Passwort)$/).fill(owner.password);
  await page.getByRole("button", { name: /^(Sign in|Anmelden)$/ }).click();
  await page.getByRole("textbox", { name: /1/ }).first().fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: /^(Confirm|Bestätigen)$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^(Surveys|Umfragen)$/ })).toBeVisible();
}

test("an Other tile keeps its label in whole words", async ({ page }, info) => {
  await signIn(page);
  const created = await page.request.post("/api/app/surveys", { data: { title: `Other tile ${info.project.name}`, languages: ["de", "en"], defaultLanguage: "en" } });
  const { id } = (await created.json()) as { id: string };
  expect((await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition } })).ok()).toBe(true);
  const tokens = {
    schemaVersion: 1,
    colours: { accent: "#0f6b5c", onAccent: "#ffffff", background: "#f5f3ef", surface: "#ffffff", text: "#1d1b19", muted: "#6b655e", line: "#ddd8d0" },
    mode: "light",
    fonts: { heading: { family: "IBM Plex Serif" }, body: { family: "IBM Plex Sans" } },
    scale: "m",
    spacing: "normal",
    corners: "rounded",
    buttons: "filled",
    controls: "tiles",
    progress: "bar",
    layout: "card",
    components: { choices: { columns: "auto", marker: "none" } },
  };
  const theme = await page.request.post("/api/app/themes", { data: { name: `Tiles ${info.project.name}`, tokens } });
  expect(theme.ok(), await theme.text()).toBe(true);
  const { id: themeId } = (await theme.json()) as { id: string };
  expect((await page.request.put(`/api/app/surveys/${id}/theme`, { data: { themeId } })).ok()).toBe(true);
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);

  const language = info.project.name === "phone-de" ? "de" : "en";
  await page.goto(`/s/${id}?lang=${language}`);
  const start = page.getByRole("button", { name: /^(Start|Begin|Umfrage starten|Los geht)/ });
  const field = page.locator(".run-choice__other");
  await expect(field.or(start)).toBeVisible();
  if (await start.isVisible()) {
    await start.click();
  }
  await expect(field).toBeVisible();

  // The label is at most two lines; one letter a line would make it many.
  const tile = page.locator(".run-choice", { has: field });
  const label = tile.locator("span").first();
  const lines = await label.evaluate((span) => {
    const style = getComputedStyle(span);
    return span.getBoundingClientRect().height / (parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.3);
  });
  expect(lines).toBeLessThanOrEqual(2.2);
  // The field fits inside its tile.
  const box = (await tile.boundingBox())!;
  const input = (await field.boundingBox())!;
  expect(input.x).toBeGreaterThanOrEqual(box.x);
  expect(input.x + input.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: info.outputPath("other-tile.png"), fullPage: true, animations: "disabled" });
});

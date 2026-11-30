// SPDX-License-Identifier: AGPL-3.0-only
// Survey settings → Collecting responses (AWK-29, W24): an editor sets a closing date and allows more than one response
// per browser; the bar says when the survey closes, and a respondent can answer again from the end page. Status at the
// top of Settings (AWK-89, W57) says what is true and closes and reopens the survey; the bar's chip leads there.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

const both = (de: string, en: string) => ({ de, en });

const definition = {
  schemaVersion: 1,
  languages: ["de", "en"],
  defaultLanguage: "de",
  welcome: { title: both("Messestand 2026", "Trade fair stand 2026"), text: both("Danke, dass Sie mitmachen.", "Thank you for taking part.") },
  endPage: { text: both("Danke! Ihre Antworten sind gespeichert.", "Thank you! Your answers are saved.") },
  pages: [{ id: "p1", questions: [{ id: "q1", variable: "SAT", type: "rating", text: both("Wie zufrieden sind Sie?", "How satisfied are you?"), required: true, scale: { min: 1, max: 5 } }] }],
};

const text = {
  "desktop-en": {
    set: "Set a closing date",
    field: "Closing date",
    date: "01/07/2099",
    time: "Time",
    save: "Save closing date",
    until: "Version 1 is live and takes responses until 1 Jul 2099, 18:00.",
    status: /closes 1 Jul, 18:00/,
    one: "One response per person",
    saved: "Saved",
    start: "Start the survey",
    send: "Send",
    rating: /How satisfied/,
    end: "Thank you!",
    again: "Answer again",
    section: "Status",
    open: "Version 1 is live and takes responses.",
    close: "Close for responses…",
    closeConfirm: "Close for responses",
    closed: "Closed for responses.",
    reopen: "Reopen for responses",
    chip: "Published · v1",
  },
  "phone-de": {
    set: "Enddatum festlegen",
    field: "Enddatum",
    date: "01.07.2099",
    time: "Uhrzeit",
    save: "Enddatum speichern",
    until: "Version 1 ist live und nimmt bis 1. Juli 2099, 18:00 Antworten an.",
    status: /endet 1\. Juli, 18:00/,
    one: "Eine Antwort pro Person",
    saved: "Gespeichert",
    start: "Umfrage starten",
    send: "Absenden",
    rating: /Wie zufrieden/,
    end: "Danke!",
    again: "Erneut antworten",
    section: "Status",
    open: "Version 1 ist live und nimmt Antworten an.",
    close: "Für Antworten schließen…",
    closeConfirm: "Für Antworten schließen",
    closed: "Für Antworten geschlossen.",
    reopen: "Wieder für Antworten öffnen",
    chip: "Veröffentlicht · v1",
  },
} as const;

/** Signs the owner in and publishes the survey through the App API; returns its id and short link. */
async function publishedSurvey(page: Page, project: string): Promise<{ id: string; link: string }> {
  await page.goto("/");
  await page.getByLabel(/^(Email|E-Mail)$/).fill(owner.email);
  await page.getByLabel(/^(Password|Passwort)$/).fill(owner.password);
  await page.getByRole("button", { name: /^(Sign in|Anmelden)$/ }).click();
  await page.getByRole("textbox", { name: /^(Digit 1 of 6|Ziffer 1 von 6)$/ }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: /^(Confirm|Bestätigen)$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^(Surveys|Umfragen)$/ })).toBeVisible();

  const created = await page.request.post("/api/app/surveys", { data: { title: `Collecting ${project}`, languages: ["de", "en"], defaultLanguage: "de" } });
  const { id } = (await created.json()) as { id: string };
  expect((await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition } })).ok()).toBe(true);
  const published = await page.request.post(`/api/app/surveys/${id}/publish`);
  expect(published.ok()).toBe(true);
  const { links } = (await published.json()) as { links: { url: string }[] };

  return { id, link: new URL(links[0]!.url).pathname };
}

test("an editor sets a closing date and allows more than one response; the runner follows", async ({ page, browser }, info) => {
  const t = text[info.project.name as keyof typeof text];
  const { id, link } = await publishedSurvey(page, info.project.name);

  await page.goto(`/surveys/${id}/survey-settings`);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: t.set }).click();
  // The app's own date and time fields (AWK-99): typed as the language writes them, taken when the field is left.
  await main.getByRole("textbox", { name: t.field, exact: true }).fill(t.date);
  await main.getByRole("textbox", { name: t.time, exact: true }).fill("18:00");
  await main.getByRole("textbox", { name: t.time, exact: true }).blur();

  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath(`closing-date-entry-${info.project.name}.png`), fullPage: true });
  await main.getByRole("button", { name: t.save }).click();
  await expect(main.getByText(t.until)).toBeVisible();
  await expect(page.getByRole("banner")).toContainText(t.status);

  await main.getByRole("switch", { name: t.one }).click();
  await expect(main.getByRole("status")).toHaveText(t.saved);
  await expect(main.getByRole("switch", { name: t.one })).toHaveAttribute("aria-checked", "false");
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({ path: info.outputPath(`collecting-${info.project.name}.png`), fullPage: true });

  // A browser without the owner's cookies answers, then answers again from the end page (W24 C4).
  const context = await browser.newContext({ ...info.project.use });
  const respondent = await context.newPage();
  await respondent.goto(link);
  await respondent.getByRole("button", { name: t.start }).click();
  await respondent.getByRole("group", { name: t.rating }).locator("label").nth(3).click();
  await respondent.getByRole("button", { name: t.send }).click();
  await expect(respondent.getByRole("heading", { name: t.end })).toBeVisible();
  await respondent.screenshot({ path: info.outputPath(`answer-again-${info.project.name}.png`), fullPage: true });
  await respondent.getByRole("button", { name: t.again }).click();
  await expect(respondent.getByRole("group", { name: t.rating })).toBeVisible();
  await context.close();

  const responses = await page.request.get(`/api/app/surveys/${id}/summary`);
  expect(((await responses.json()) as { responses: number }).responses).toBe(2);
});

test("Status closes a survey and reopens it; the bar's chip leads there", async ({ page }, info) => {
  const t = text[info.project.name as keyof typeof text];
  const { id } = await publishedSurvey(page, `${info.project.name} status`);

  // The chip sits in the bar on wide screens; phones reach Settings through the survey's places.
  if (info.project.name === "desktop-en") {
    await page.goto(`/surveys/${id}/results`);
    await page.getByRole("banner").getByRole("link", { name: t.chip }).click();
    await expect(page).toHaveURL(new RegExp(`/surveys/${id}/survey-settings$`));
  } else {
    await page.goto(`/surveys/${id}/survey-settings`);
  }

  const status = page.getByRole("region", { name: t.section });
  await expect(status.getByText(t.open)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);

  await status.getByRole("button", { name: t.close }).click();
  await page.getByRole("dialog", { name: t.closeConfirm }).getByRole("button", { name: t.closeConfirm }).click();
  await expect(status.getByText(t.closed)).toBeVisible();
  expect((await page.request.get(`/api/app/surveys/${id}/summary`).then((response) => response.json())).status).toBe("closed");
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);

  await status.getByRole("button", { name: t.reopen }).click();
  await expect(status.getByText(t.open)).toBeVisible();
  expect((await page.request.get(`/api/app/surveys/${id}/summary`).then((response) => response.json())).status).toBe("published");
});

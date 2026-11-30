// SPDX-License-Identifier: AGPL-3.0-only
// The privacy notice (AWK-101): added with its placeholders, published once they are replaced, answered with and
// without agreement, counted in Results; then "Must agree" in a new version, where declining stores nothing.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

type Language = "de" | "en";
type Mode = "inform" | "required" | "contact";

const template = {
  en: "Because your opinion matters to us, we will store your answers to this questionnaire so that we can report on our topics even better and more specifically in future. The email address and phone number you give are used for [purpose of the contact data, e.g. future donor communication]. Under Article 15 GDPR you have the right to information about the personal data stored about you, and under Articles 16 ff. GDPR you may at any time request the correction, deletion and blocking of individual personal data. Information on data protection: [Link to the privacy policy]. You may also request it in writing from [Organisation] and object to the use of your data at any time. For data protection requests please use [Link to the data protection web service] – a letter or an email is just as fine.",
  de: "Da uns Ihre Meinung wichtig ist, werden wir die Antworten auf dem Fragebogen speichern, um in Zukunft noch besser und gezielter über unsere Themen berichten zu können. Die Bekanntgabe der E-Mail-Adresse und der Telefonnummer dient [Zweck der Kontaktdaten, z. B. der künftigen Spendenkommunikation]. Gemäß Artikel 15 DSGVO haben Sie das Recht, Auskunft über die zu Ihrer Person gespeicherten persönlichen Daten zu erhalten und jederzeit gemäß Artikel 16 ff. DSGVO die Berichtigung, Löschung und Sperrung einzelner personenbezogener Daten zu verlangen. Informationen zum Datenschutz: [Link zur Datenschutzerklärung]. Sie können diese auch gerne schriftlich bei [Organisation] anfordern und jederzeit der Verwendung Ihrer Daten widersprechen. Für Ihre Datenschutzbegehren bitten wir Sie, [Link zum Datenschutz-Webservice] zu nützen – eine postalische oder elektronische Nachricht ist aber genauso möglich.",
} as const;

/** The template with its four placeholders replaced by a made-up organisation's own parts. */
const replaced = {
  en: template.en
    .replace("[purpose of the contact data, e.g. future donor communication]", "our newsletter")
    .replace("[Link to the privacy policy]", "https://www.example.org/privacy")
    .replace("[Organisation]", "Example Society")
    .replace("[Link to the data protection web service]", "https://www.example.org/requests"),
  de: template.de
    .replace("[Zweck der Kontaktdaten, z. B. der künftigen Spendenkommunikation]", "unserem Newsletter")
    .replace("[Link zur Datenschutzerklärung]", "https://www.example.org/datenschutz")
    .replace("[Organisation]", "Beispielverein")
    .replace("[Link zum Datenschutz-Webservice]", "https://www.example.org/anfragen"),
} as const;

const text = {
  "desktop-en": {
    language: "en" as Language,
    heading: "Information on data protection",
    email: "Your email address",
    satisfied: /How satisfied/,
    start: "Start the survey",
    next: "Next",
    send: "Send",
    end: "Thank you!",
    agree: "I agree",
    declined: "Thank you for your time",
    declinedText: "Without your agreement we can't take your answers. Nothing was stored.",
    total: "2 responses",
    tag: "Privacy notice · May agree to contact",
    agreed: "Agreed",
    notAgreed: "Not agreed",
    shownTo: "2 responses · contact questions shown to 1",
    responses: "Responses",
  },
  "phone-de": {
    language: "de" as Language,
    heading: "Informationen zum Datenschutz",
    email: "Ihre E-Mail-Adresse",
    satisfied: /Wie zufrieden/,
    start: "Umfrage starten",
    next: "Weiter",
    send: "Absenden",
    end: "Danke!",
    agree: "Ich stimme zu",
    declined: "Danke für Ihre Zeit",
    declinedText: "Ohne Ihre Zustimmung können wir Ihre Antworten nicht aufnehmen. Es wurde nichts gespeichert.",
    total: "2 Antworten",
    tag: "Datenschutzhinweis · Kann der Kontaktaufnahme zustimmen",
    agreed: "Zugestimmt",
    notAgreed: "Nicht zugestimmt",
    shownTo: "2 Antworten · Kontaktfragen gezeigt an 1",
    responses: "Antworten",
  },
} as const;

type Texts = (typeof text)[keyof typeof text];

/** The survey around the notice: the email question on page 1 is the contact question, satisfaction on page 2. */
function definition(language: Language, notice?: { text: string; mode: Mode }) {
  const one = (de: string, en: string) => ({ [language]: language === "de" ? de : en });
  const privacy =
    notice === undefined
      ? []
      : [
          {
            id: "pn",
            variable: "PRIVACY",
            type: "privacy",
            text: one("Informationen zum Datenschutz", "Information on data protection"),
            notice: { [language]: notice.text },
            required: notice.mode === "required",
            privacy: { mode: notice.mode, agree: one("Ich stimme zu", "I agree") },
          },
        ];

  return {
    schemaVersion: 1,
    languages: [language],
    defaultLanguage: language,
    welcome: { title: one("Spenderumfrage", "Donor survey") },
    endPage: { text: one("Danke! Ihre Antworten sind gespeichert.", "Thank you! Your answers are saved.") },
    pages: [
      { id: "p1", questions: [...privacy, { id: "q1", variable: "EMAIL", type: "short-text", format: "email", text: one("Ihre E-Mail-Adresse", "Your email address"), required: false }] },
      { id: "p2", questions: [{ id: "q2", variable: "SAT", type: "rating", text: one("Wie zufrieden sind Sie?", "How satisfied are you?"), required: false, scale: { min: 1, max: 5 } }] },
    ],
  };
}

async function signIn(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByLabel(/^(Email|E-Mail)$/).fill(owner.email);
  await page.getByLabel(/^(Password|Passwort)$/).fill(owner.password);
  await page.getByRole("button", { name: /^(Sign in|Anmelden)$/ }).click();
  await page.getByRole("textbox", { name: /^(Digit 1 of 6|Ziffer 1 von 6)$/ }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: /^(Confirm|Bestätigen)$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^(Surveys|Umfragen)$/ })).toBeVisible();
}

/** Axe once the page's turn has finished: mid-fade, texts are lighter than they end up. */
async function axe(page: Page): Promise<void> {
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"));
  expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
}

/** In the designer (desktop): the notice from the type menu, its placeholders blocking publishing, then replaced. */
async function addAndPublishInDesigner(page: Page, id: string, info: TestInfo): Promise<void> {
  await page.goto(`/surveys/${id}`);
  await page.getByRole("button", { name: "+ Add question" }).first().click();
  await page.getByRole("option", { name: "Privacy notice" }).click();

  const card = page.getByRole("article", { name: /^Privacy notice/ });
  await expect(page.getByRole("main").getByRole("article").first()).toHaveAttribute("aria-label", /^Privacy notice/);
  await expect(card.locator("mark.designer-ph")).toHaveCount(4);
  const inspector = page.getByRole("complementary", { name: /settings$/ });
  await expect(inspector.getByText("4 placeholders left in English: replace them before publishing.")).toBeVisible();

  // Publishing is blocked while placeholders are left; the check jumps back to the notice.
  await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
  const check = page.getByRole("dialog");
  await expect(check.getByText("Privacy notice: 4 placeholders left (English)")).toBeVisible();
  await expect(check.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
  await check.getByRole("button", { name: "Go to the notice" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await inspector.getByRole("textbox", { name: "Notice", exact: true }).fill(replaced.en);
  await inspector.getByRole("radio", { name: /^May agree to contact/ }).check();
  await expect(inspector.getByText(/placeholders? left/)).toHaveCount(0);
  await expect(card.getByText("May agree to contact · without it, Q1 is not shown and not stored")).toBeVisible();
  await expect(card.getByRole("switch", { name: "I agree" })).toBeVisible();
  await page.screenshot({ path: info.outputPath(`privacy-designer-${info.project.name}.png`), fullPage: true });

  await publishInDesigner(page, "Publish");
}

/** Publishes the saved draft: "Publish" the first time, "Publish changes" once a version is live. */
async function publishInDesigner(page: Page, button: "Publish" | "Publish changes"): Promise<void> {
  if (button === "Publish") {
    await expect(page.getByText("Saved").first()).toBeVisible();
  } else {
    await expect(page.getByRole("banner").getByRole("link", { name: "Draft · changes since v1" })).toBeVisible();
  }

  await page.getByRole("banner").getByRole("button", { name: button, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Published. Responses are being collected." })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** On the API (phone): a notice with placeholders is refused, the replaced one is published. */
async function publishOnApi(page: Page, id: string, language: Language, mode: Mode): Promise<void> {
  expect((await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition: definition(language, { text: template[language], mode }) } })).ok()).toBe(true);
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(false);
  expect((await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition: definition(language, { text: replaced[language], mode }) } })).ok()).toBe(true);
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);
}

/** A respondent in a browser of their own: agrees (and gives an email) or not, and sends. */
async function respond(browser: Browser, info: TestInfo, link: string, t: Texts, email: string | null): Promise<void> {
  const context = await browser.newContext({ ...info.project.use });
  const respondent = await context.newPage();
  await respondent.goto(link);
  await respondent.getByRole("button", { name: t.start }).click();

  await expect(respondent.getByRole("heading", { name: t.heading })).toBeVisible();
  const agree = respondent.getByRole("switch", { name: t.agree });
  await expect(agree).toBeVisible();
  // Without agreement the contact question is not shown (May agree to contact); with it, it is.
  await expect(respondent.getByRole("textbox", { name: t.email })).toHaveCount(0);

  if (email !== null) {
    await respondent.locator("label").filter({ has: agree }).click();
    await respondent.getByRole("textbox", { name: t.email }).fill(email);
  }

  await axe(respondent);
  await respondent.screenshot({ path: info.outputPath(`privacy-notice-${email === null ? "declined" : "agreed"}-${info.project.name}.png`), fullPage: true });
  await respondent.getByRole("button", { name: t.next }).click();
  await respondent.getByRole("group", { name: t.satisfied }).locator("label").nth(3).click();
  await respondent.getByRole("button", { name: t.send }).click();
  await expect(respondent.getByRole("heading", { name: t.end })).toBeVisible();
  await context.close();
}

test("the privacy notice from adding it to Results, and Must agree storing nothing for who declines", async ({ page, browser }, info) => {
  // The whole way from the editor to Results, twice, takes about 30 s on a busy machine.
  test.setTimeout(60_000);
  const t = text[info.project.name as keyof typeof text];
  await signIn(page);

  const created = await page.request.post("/api/app/surveys", { data: { title: `Privacy ${info.project.name}`, languages: [t.language], defaultLanguage: t.language } });
  const { id } = (await created.json()) as { id: string };
  expect((await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition: definition(t.language) } })).ok()).toBe(true);

  // The editor is a desktop tool; on the phone the same survey is set up on the API.
  if (info.project.name === "desktop-en") {
    await addAndPublishInDesigner(page, id, info);
  } else {
    await publishOnApi(page, id, t.language, "contact");
  }

  const { links } = (await (await page.request.get(`/api/app/surveys/${id}/links`)).json()) as { links: { url: string }[] };
  const link = new URL(links[0]!.url).pathname;

  await respond(browser, info, link, t, null);
  await respond(browser, info, link, t, "lena.huber@example.org");

  await page.goto(`/surveys/${id}/results`);
  await expect(page.getByRole("heading", { level: 2, name: t.total })).toBeVisible();
  const notice = page.getByRole("region", { name: t.heading });
  await expect(notice.getByText(t.tag)).toBeVisible();
  await expect(notice.getByRole("listitem")).toHaveText([`${t.agreed}50 %`, `${t.notAgreed}50 %`]);
  await expect(notice.getByText(t.shownTo)).toBeVisible();
  // "Not agreed" in the muted grey, "Agreed" in the accent, as in the mockup.
  const fill = (kind: string) => notice.locator(`.results-bars__fill--${kind}`).evaluate((bar) => getComputedStyle(bar).backgroundColor);
  expect(await fill("not-agreed")).not.toBe(await fill("agreed"));
  await axe(page);

  await page.getByRole("tab", { name: t.responses }).click();
  const grid = page.getByRole("grid", { name: t.responses });
  await expect(grid.getByText(t.agreed, { exact: true })).toBeVisible();
  await expect(grid.getByText(t.notAgreed, { exact: true })).toBeVisible();
  // The email only for the one who agreed.
  await expect(grid.getByText("lena.huber@example.org")).toHaveCount(1);
  await expect(grid.getByRole("row").filter({ hasText: t.notAgreed }).getByText("@")).toHaveCount(0);
  await axe(page);
  await page.screenshot({ path: info.outputPath(`privacy-responses-${info.project.name}.png`), fullPage: true });

  // A new version with "Must agree": declining ends on the closing screen and leaves no response behind.
  if (info.project.name === "desktop-en") {
    await page.goto(`/surveys/${id}`);
    await page.getByRole("article", { name: /^Privacy notice/ }).click();
    await page.getByRole("complementary", { name: /settings$/ }).getByRole("radio", { name: /^Must agree/ }).check();
    await expect(page.getByRole("article", { name: /^Privacy notice/ }).getByText("Must agree · without it, they can't take part and nothing is stored")).toBeVisible();
    await publishInDesigner(page, "Publish changes");
  } else {
    await publishOnApi(page, id, t.language, "required");
  }

  const context = await browser.newContext({ ...info.project.use });
  const respondent = await context.newPage();
  await respondent.goto(link);
  await respondent.getByRole("button", { name: t.start }).click();
  await expect(respondent.getByRole("switch", { name: t.agree })).toBeVisible();
  await respondent.getByRole("button", { name: t.next }).click();
  await expect(respondent.getByRole("heading", { level: 1, name: t.declined })).toBeVisible();
  await expect(respondent.getByText(t.declinedText)).toBeVisible();
  await axe(respondent);
  await respondent.screenshot({ path: info.outputPath(`privacy-declined-${info.project.name}.png`), fullPage: true });
  await context.close();

  await page.goto(`/surveys/${id}/results`);
  await expect(page.getByRole("heading", { level: 2, name: t.total })).toBeVisible();
});

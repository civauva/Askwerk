// SPDX-License-Identifier: AGPL-3.0-only
// The runner in a theme (AWK-17 step 3, W10 E): logo, header image and colours from the survey's theme.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { owner, readTwoFactorKey, totp } from "./owner";

const both = (de: string, en: string) => ({ de, en });

/** A PNG with a soft diagonal gradient, made here so the test needs no image files. */
function gradientPng(width: number, height: number, from: [number, number, number], to: [number, number, number]): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);

  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;

    for (let x = 0; x < width; x++) {
      const share = (x / width + y / height) / 2;
      const offset = y * (width * 3 + 1) + 1 + x * 3;
      [0, 1, 2].forEach((channel) => (raw[offset + channel] = Math.round(from[channel]! + (to[channel]! - from[channel]!) * share)));
    }
  }

  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const typed = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(typed));
    return Buffer.concat([length, typed, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;

  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const definition = {
  schemaVersion: 1,
  languages: ["de", "en"],
  defaultLanguage: "de",
  welcome: { title: both("Ihre Meinung zählt", "Your opinion counts"), text: both("Drei kurze Fragen zu Ihrem Besuch.", "Three short questions about your visit.") },
  pages: [
    {
      id: "p1",
      title: both("Ihr Besuch", "Your visit"),
      questions: [
        { id: "q1", variable: "SAT", type: "rating", text: both("Wie zufrieden sind Sie?", "How satisfied are you?"), required: true, scale: { min: 1, max: 5 } },
        { id: "q2", variable: "AGAIN", type: "yes-no", text: both("Kommen Sie wieder?", "Will you come back?"), required: false },
      ],
    },
  ],
};

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel(/^(Email|E-Mail)$/).fill(owner.email);
  await page.getByLabel(/^(Password|Passwort)$/).fill(owner.password);
  await page.getByRole("button", { name: /^(Sign in|Anmelden)$/ }).click();
  await page.getByRole("textbox", { name: /^(Digit 1 of 6|Ziffer 1 von 6)$/ }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: /^(Confirm|Bestätigen)$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^(Surveys|Umfragen)$/ })).toBeVisible();
}

async function upload(page: Page, name: string, buffer: Buffer): Promise<string> {
  const answer = await page.request.post("/api/app/assets", { multipart: { kind: "image", file: { name, mimeType: "image/png", buffer } } });
  expect(answer.ok()).toBe(true);

  return ((await answer.json()) as { id: string }).id;
}

test("respondents see the survey in its theme: logo, header image, colours", async ({ page, browser }, info) => {
  await signIn(page);
  const logo = await upload(page, "logo.png", gradientPng(240, 60, [11, 110, 79], [20, 60, 50]));
  const header = await upload(page, "header.png", gradientPng(1600, 500, [214, 233, 223], [11, 110, 79]));
  const tokens = {
    schemaVersion: 1,
    colours: { accent: "#0b6e4f", onAccent: "#ffffff", background: "#f3f7f5", surface: "#ffffff", text: "#13231d", muted: "#4f625a", line: "#d3e0da" },
    fonts: { heading: { family: "IBM Plex Serif" }, body: { family: "IBM Plex Sans" } },
    scale: "m",
    spacing: "normal",
    corners: "rounded",
    buttons: "filled",
    controls: "boxes",
    progress: "bar",
    layout: "header-image",
    logo: { asset: logo },
    headerImage: { asset: header, focalX: 0.5, focalY: 0.5 },
  };
  const theme = await page.request.post("/api/app/themes", { data: { name: `Green ${info.project.name}`, tokens } });
  expect(theme.ok()).toBe(true);
  const { id: themeId } = (await theme.json()) as { id: string };
  const created = await page.request.post("/api/app/surveys", { data: { title: `Themed ${info.project.name}`, languages: ["de", "en"], defaultLanguage: "de" } });
  const { id } = (await created.json()) as { id: string };
  expect((await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition } })).ok()).toBe(true);
  expect((await page.request.put(`/api/app/surveys/${id}/theme`, { data: { themeId } })).ok()).toBe(true);
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);

  const context = await browser.newContext({ ...info.project.use });
  const respondent = await context.newPage();
  await respondent.goto(`/s/${id}`);
  await expect(respondent.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(respondent.getByRole("img", { name: "Acme GmbH" })).toBeVisible();
  await expect(respondent.locator(".run-hero img")).toBeVisible();
  const start = respondent.getByRole("button", { name: /^(Start the survey|Umfrage starten)$/ });
  await expect(start).toHaveCSS("background-color", "rgb(11, 110, 79)");
  expect((await new AxeBuilder({ page: respondent }).analyze()).violations.map((violation) => violation.id)).toEqual([]);
  await respondent.screenshot({ path: info.outputPath(`themed-welcome-${info.project.name}.png`), fullPage: true });

  await start.click();
  await respondent.getByRole("group", { name: /(How satisfied|Wie zufrieden)/ }).locator("label").nth(3).click();
  await respondent.screenshot({ path: info.outputPath(`themed-page-${info.project.name}.png`), fullPage: true });
  await context.close();
});

test("a look font loads only when the look uses it, on the web and in the PDF (AWK-143)", async ({ page, browser }, info) => {
  await signIn(page);
  const tokens = {
    schemaVersion: 1,
    colours: { accent: "#b3261e", onAccent: "#ffffff", background: "#fbf6ee", surface: "#ffffff", text: "#1d1b18", muted: "#5a554e", line: "#e3dccf" },
    fonts: { heading: { family: "Anton" }, body: { family: "Fraunces" } },
    scale: "m",
    spacing: "normal",
    corners: "sharp",
    buttons: "filled",
    controls: "boxes",
    progress: "bar",
    layout: "card",
  };
  const theme = await page.request.post("/api/app/themes", { data: { name: `Anton ${info.project.name}`, tokens } });
  expect(theme.ok()).toBe(true);
  const { id: themeId } = (await theme.json()) as { id: string };
  const created = await page.request.post("/api/app/surveys", { data: { title: `Fonts ${info.project.name}`, languages: ["de", "en"], defaultLanguage: "de" } });
  const { id } = (await created.json()) as { id: string };
  expect((await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition } })).ok()).toBe(true);
  expect((await page.request.put(`/api/app/surveys/${id}/theme`, { data: { themeId } })).ok()).toBe(true);
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);

  const context = await browser.newContext({ ...info.project.use });
  const respondent = await context.newPage();
  const fontFiles: string[] = [];
  respondent.on("request", (request) => {
    if (request.url().endsWith(".woff2")) {
      fontFiles.push(request.url());
    }
  });
  await respondent.goto(`/s/${id}`);
  const heading = respondent.getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible();
  await expect(heading).toHaveCSS("font-family", /^"?Anton/);
  await expect.poll(() => respondent.evaluate(async () => (await document.fonts.ready, document.fonts.check("20px Anton") && document.fonts.check("20px Fraunces")))).toBe(true);
  // Only this look's families come over the wire: no other look font.
  expect(fontFiles.some((url) => /\/anton-/.test(url))).toBe(true);
  expect(fontFiles.filter((url) => /\/(caveat|orbitron|shrikhand|manrope|jost|nunito|cormorant|inter-tight|archivo-black)-/.test(url))).toEqual([]);
  await respondent.screenshot({ path: info.outputPath(`look-font-${info.project.name}.png`) });
  await context.close();

  const pdf = await page.request.get(`/api/app/surveys/${id}/pdf?language=en`);
  expect(pdf.ok()).toBe(true);
  expect((await pdf.body()).toString("latin1")).toMatch(/\/BaseFont\s*\/(?:[A-Z]{6}\+)?Anton/);
});

// The gallery's new looks (AWK-143): each published as a survey, its question page checked for its signature and drawn.
const newLooks = [
  { id: "plakat", check: ".run[data-shadow='hard'][data-outline='bold'][data-keys='letters']" },
  { id: "feuilleton", check: ".run[data-controls='lines'][data-numbers='margin'][data-rating-style='line'][data-keys='small-letters'][data-buttons='link']" },
  { id: "raster", check: ".run[data-band='on'][data-rating-style='segments'][data-q-layout='side'][data-controls='lines']" },
  { id: "luxe", check: ".run[data-frame='on'][data-align='centre'][data-controls='words'][data-rating-style='beads'][data-heading-style='italic']" },
  { id: "spielwiese", check: ".run[data-choice-colours='palette'][data-tilt='on'][data-rating-colours='rainbow'][data-rating-style='circles']" },
  { id: "terminal", check: ".run[data-window='on'][data-marker='brackets'][data-numbers='prompt'][data-progress='text']" },
  { id: "schulheft", check: ".run[data-pattern='ruled'][data-marks='hand'][data-rating-style='plain']" },
  { id: "retro", check: ".run[data-pattern='sunset'][data-heading-shadow='on'][data-marker='symbol'][data-choice-accent='on']" },
  { id: "neon", check: ".run[data-pattern='floor'][data-glow='on'] .run-eyebrow--page[data-label^='Level 1']" },
  { id: "aurora", check: ".run[data-pattern='clouds'][data-gradient='on'][data-panel='frosted']" },
  { id: "bauhaus", check: ".run[data-pattern='shapes'][data-numbers='squares'][data-button='circle'][data-heading-case='lower']" },
  { id: "kassenbon", check: ".run[data-strip='on'][data-marker='brackets'][data-marker-end='on'][data-q-case='upper']" },
  // The photo looks: Askwerk's own photos, named by the look, load for anyone.
  { id: "landschaft", check: ".run[data-photo-motion='drift'][data-panel='frosted'] .run-backdrop .run-photo--on", photo: ".run-backdrop .run-photo--on" },
  { id: "titelblatt", check: ".run[data-photo-frame='masthead'][data-panel='sheet'] .run-overtitle", photo: ".run-hero .run-photo--on" },
  { id: "geteilt", check: ".run[data-layout='split-image'][data-photo-motion='zoom'] .run-hero .run-hero__caption", photo: ".run-hero .run-photo--on" },
  { id: "collage", check: ".run[data-photo-frame='prints'][data-pattern='cork'][data-tape='on'] .run-print figcaption", photo: ".run-print img" },
  { id: "duoton", check: ".run[data-photo-effect='duotone'] .run-backdrop .run-photo--on", photo: ".run-backdrop .run-photo--on" },
  { id: "ausschnitt", check: ".run[data-photo-letters='on'][data-photo-score='on'] .run-ptitle" },
  { id: "gespraech", check: ".run[data-flow='conversation'] .run-chat", chat: true },
  { id: "kino", check: ".run[data-photo-frame='widescreen'][data-controls='film'][data-photo-grain='on'] .run-overtitle", photo: ".run-hero .run-photo--on" },
];

test("the gallery's new looks show their own style to respondents (AWK-143)", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "desktop-en", "one run draws them");
  // Twenty looks, each published and answered: more than the usual half minute.
  test.setTimeout(420_000);
  await signIn(page);
  const context = await browser.newContext({ ...info.project.use });
  const respondent = await context.newPage();

  for (const look of newLooks) {
    const { tokens } = JSON.parse(readFileSync(new URL(`../../frontend/packages/schema/presets/${look.id}.json`, import.meta.url), "utf8")) as { tokens: unknown };
    const theme = await page.request.post("/api/app/themes", { data: { name: `${look.id} ${Date.now()}`, tokens } });
    expect(theme.ok(), look.id).toBe(true);
    const { id: themeId } = (await theme.json()) as { id: string };
    const choices = { id: "q3", variable: "WHY", type: "single", text: both("Was hat Sie hergebracht?", "What brought you here?"), required: false, options: [{ code: "1", label: both("Freunde", "Friends") }, { code: "2", label: both("Werbung", "An advert") }, { code: "3", label: both("Zufall", "By chance") }] };
    const withChoices = { ...definition, pages: [{ ...definition.pages[0], questions: [...definition.pages[0].questions, choices] }] };
    const created = await page.request.post("/api/app/surveys", { data: { title: `Look ${look.id}`, languages: ["de", "en"], defaultLanguage: "de" } });
    const { id } = (await created.json()) as { id: string };
    expect((await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition: withChoices } })).ok()).toBe(true);
    expect((await page.request.put(`/api/app/surveys/${id}/theme`, { data: { themeId } })).ok()).toBe(true);
    expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);

    await respondent.goto(`/s/${id}?lang=en`);
    await respondent.getByRole("button", { name: /^(Start the survey|Umfrage starten)$/ }).click();
    await expect(respondent.locator(look.check).first()).toBeVisible();

    if ("photo" in look) {
      // The photo itself arrived, not only its frame.
      await expect.poll(() => respondent.locator(look.photo).first().evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0), { message: look.id }).toBe(true);
    }
    await respondent.getByRole("group", { name: /(How satisfied|Wie zufrieden)/ }).locator("label").nth(3).click();

    if ("chat" in look) {
      // A conversation asks one at a time: the answer goes on as the respondent's reply, and the next question comes.
      await respondent.getByRole("button", { name: "OK" }).click();
      await expect(respondent.locator(".run-chat__me")).toHaveCount(1);
      // "Will you come back?" is left out; the reply says so.
      await respondent.getByRole("button", { name: "OK" }).click();
      await expect(respondent.locator(".run-chat__me")).toHaveText(["4", /skipped/]);
    }
    await respondent.getByRole("group", { name: /(What brought|Was hat)/ }).locator("label").first().click();
    // Colours read once the chosen answers have finished changing; endless photo motion is left running.
    await respondent.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => undefined))));
    const { violations } = await new AxeBuilder({ page: respondent }).analyze();
    // The look and the elements, so a failure says where.
    expect(violations.map((violation) => violation.id), `${look.id}: ${violations.flatMap((violation) => violation.nodes.map((node) => `${node.target.join(" ")} ${node.failureSummary ?? ""}`)).join(" | ")}`).toEqual([]);
    await respondent.evaluate(() => window.scrollTo(0, 0));
    await respondent.screenshot({ path: info.outputPath(`look-${look.id}.png`), fullPage: true });
  }

  await context.close();
});

test("Swiss grid and Editorial keep a question's number, title, help and missing mark apart", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "desktop-en", "one run draws them");
  await signIn(page);
  const context = await browser.newContext({ ...info.project.use });
  const respondent = await context.newPage();
  const helped = {
    ...definition,
    pages: [
      {
        id: "p1",
        title: both("Ihr Besuch", "Your visit"),
        questions: [
          { id: "q1", variable: "WHEN", type: "date", mode: "time", text: both("Um wie viel Uhr ungefähr?", "At about what time?"), required: true, help: both("Wir haben von 7 bis 20 Uhr geöffnet.", "We are open from 7 am to 8 pm.") },
          { id: "q2", variable: "SAT", type: "rating", text: both("Wie zufrieden sind Sie mit unserem Service und unserer Beratung?", "How satisfied are you with our service and our advice?"), required: true, help: both("Denken Sie an Ihren letzten Besuch.", "Please think about your last visit."), scale: { min: 1, max: 5 } },
        ],
      },
    ],
  };

  for (const id of ["raster", "feuilleton"]) {
    const { tokens } = JSON.parse(readFileSync(new URL(`../../frontend/packages/schema/presets/${id}.json`, import.meta.url), "utf8")) as { tokens: unknown };
    const theme = await page.request.post("/api/app/themes", { data: { name: `${id} parts ${Date.now()}`, tokens } });
    const { id: themeId } = (await theme.json()) as { id: string };
    const created = await page.request.post("/api/app/surveys", { data: { title: `Parts ${id}`, languages: ["de", "en"], defaultLanguage: "de" } });
    const { id: surveyId } = (await created.json()) as { id: string };
    expect((await page.request.put(`/api/app/surveys/${surveyId}/draft`, { data: { definition: helped } })).ok()).toBe(true);
    expect((await page.request.put(`/api/app/surveys/${surveyId}/theme`, { data: { themeId } })).ok()).toBe(true);
    expect((await page.request.post(`/api/app/surveys/${surveyId}/publish`)).ok()).toBe(true);

    await respondent.goto(`/s/${surveyId}?lang=en`);
    await respondent.getByRole("button", { name: /^(Start the survey|Umfrage starten)$/ }).click();
    await respondent.getByRole("button", { name: /^(Send|Senden)/ }).click();
    await expect(respondent.getByText("2 answers missing")).toBeVisible();
    await respondent.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => undefined))));

    // Every part of a question in its own place: no two of number, title and help overlap, and the missing mark is
    // beside the number, not through it.
    const clashes = await respondent.evaluate(() =>
      [...document.querySelectorAll("fieldset.run-q")].flatMap((question) => {
        const parts = [".run-q__num", ".run-q__title", ".run-q__help"].map((selector) => question.querySelector(selector)).filter((part): part is Element => part !== null && part.getBoundingClientRect().height > 0);
        const boxes = parts.map((part) => ({ name: part.className, box: part.getBoundingClientRect() }));
        const found: string[] = [];
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
          if (a.box.left < b.box.right && b.box.left < a.box.right && a.box.top < b.box.bottom && b.box.top < a.box.bottom) found.push(`${a.name} on ${b.name}`);
        }));
        const number = question.querySelector(".run-q__num")?.getBoundingClientRect();
        const mark = getComputedStyle(question, "::before");

        if (question.classList.contains("run-q--bad") && number !== undefined && number.width > 0 && mark.content !== "none" && mark.position === "absolute") {
          const left = question.getBoundingClientRect().left + parseFloat(mark.left);
          const right = left + parseFloat(mark.width);
          if (left < number.right && number.left < right) found.push("the missing mark on the number");
        }
        return found;
      }),
    );
    expect(clashes, id).toEqual([]);
    await respondent.screenshot({ path: info.outputPath(`parts-${id}.png`), fullPage: true });
  }

  await context.close();
});

test("Retro's titles keep their shadow apart from their letters", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "desktop-en", "one run draws it");
  await signIn(page);
  const { tokens } = JSON.parse(readFileSync(new URL("../../frontend/packages/schema/presets/retro.json", import.meta.url), "utf8")) as { tokens: unknown };
  const theme = await page.request.post("/api/app/themes", { data: { name: `retro titles ${Date.now()}`, tokens } });
  const { id: themeId } = (await theme.json()) as { id: string };
  const created = await page.request.post("/api/app/surveys", { data: { title: "Customer satisfaction 2026", languages: ["de", "en"], defaultLanguage: "de" } });
  const { id } = (await created.json()) as { id: string };
  expect((await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition } })).ok()).toBe(true);
  expect((await page.request.put(`/api/app/surveys/${id}/theme`, { data: { themeId } })).ok()).toBe(true);
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);
  const context = await browser.newContext({ ...info.project.use });
  const respondent = await context.newPage();
  // A shadow in the letters' own colour smears them into one another.
  const apart = (selector: string) => respondent.locator(selector).first().evaluate((title) => {
    const style = getComputedStyle(title);
    return style.textShadow !== "none" && !style.textShadow.startsWith(style.color);
  });

  await respondent.goto(`/s/${id}?lang=en`);
  expect(await apart(".run-welcome h1")).toBe(true);
  await respondent.screenshot({ path: info.outputPath("retro-welcome.png") });
  await respondent.getByRole("button", { name: /^(Start the survey|Umfrage starten)$/ }).click();
  expect(await apart(".run-ptitle")).toBe(true);
  await respondent.screenshot({ path: info.outputPath("retro-page.png") });
  await context.close();
});

// Every look of the gallery, one test each: the button bar on one line, answer boxes of one height, a question's parts
// apart; how long the page takes and how smoothly it draws are written to the report.
const layoutPage = {
  ...definition,
  pages: [
    {
      id: "p1",
      title: both("Ihr Besuch", "Your visit"),
      questions: [
        { id: "q1", variable: "REASON", type: "single", text: both("Was war der Hauptgrund Ihres Besuchs?", "What was the main reason for your visit?"), required: true, help: both("Bitte eine Antwort.", "Choose one."), options: [{ code: "1", label: both("Einkaufen", "Shopping") }, { code: "2", label: both("Beratung", "Advice") }, { code: "3", label: both("Reparatur oder Umtausch", "Repair or exchange") }], other: { code: "9", label: both("Anderes, bitte angeben:", "Other, please specify:"), variable: "REASON_OTHER" } },
        { id: "q2", variable: "SAT", type: "rating", text: both("Wie zufrieden sind Sie?", "How satisfied are you?"), required: false, scale: { min: 1, max: 5 } },
      ],
    },
    { id: "p2", title: both("Zum Schluss", "Last"), questions: [{ id: "q3", variable: "AGAIN", type: "yes-no", text: both("Kommen Sie wieder?", "Will you come back?"), required: false }] },
  ],
};
const presetFolder = new URL("../../frontend/packages/schema/presets/", import.meta.url);
const galleryLooks = readdirSync(presetFolder).filter((file) => file.endsWith(".json")).map((file) => file.replace(/\.json$/, ""));

for (const id of galleryLooks) {
  test(`the look ${id} keeps its buttons on one line and its answer boxes even`, async ({ page, browser }, info) => {
    test.skip(info.project.name !== "desktop-en", "one run draws them");
    const { tokens } = JSON.parse(readFileSync(new URL(`${id}.json`, presetFolder), "utf8")) as { tokens: { pages?: { questions?: { flow?: string } } } };
    test.skip(tokens.pages?.questions?.flow === "conversation", "a chat has no button bar and no answer grid");
    await signIn(page);
    const theme = await page.request.post("/api/app/themes", { data: { name: `${id} layout ${Date.now()}`, tokens } });
    const { id: themeId } = (await theme.json()) as { id: string };
    const created = await page.request.post("/api/app/surveys", { data: { title: `Layout ${id}`, languages: ["de", "en"], defaultLanguage: "de" } });
    const { id: surveyId } = (await created.json()) as { id: string };
    expect((await page.request.put(`/api/app/surveys/${surveyId}/draft`, { data: { definition: layoutPage } })).ok()).toBe(true);
    expect((await page.request.put(`/api/app/surveys/${surveyId}/theme`, { data: { themeId } })).ok()).toBe(true);
    expect((await page.request.post(`/api/app/surveys/${surveyId}/publish`)).ok()).toBe(true);
    const context = await browser.newContext({ ...info.project.use });
    const respondent = await context.newPage();

    const started = Date.now();
    await respondent.goto(`/s/${surveyId}?lang=en`);
    // Some looks keep their start button moving; it is clicked without waiting for it to stand still.
    await respondent.getByRole("button", { name: /^(Start\b|Umfrage starten)/ }).click({ force: true });
    await expect(respondent.locator(".run-nav .run-button--primary").first()).toBeVisible();
    await respondent.waitForLoadState("load");
    const ready = Date.now() - started;
    await respondent.waitForTimeout(1500);
    // Frames drawn in two seconds, and the longest gap between two: how smoothly the page moves.
    const frames = await respondent.evaluate(() => new Promise<{ count: number; longest: number }>((resolve) => {
      const times: number[] = [];
      const end = performance.now() + 2000;
      const step = (now: number) => { times.push(now); if (now < end) requestAnimationFrame(step); else resolve({ count: times.length, longest: Math.round(Math.max(...times.slice(1).map((time, index) => time - times[index]!))) }); };
      requestAnimationFrame(step);
    }));
    const bytes = await respondent.evaluate(() => Math.round(performance.getEntriesByType("resource").reduce((sum, entry) => sum + ((entry as PerformanceResourceTiming).transferSize || 0), 0) / 1024));
    writeFileSync(info.outputPath("speed.txt"), `${id}\t${ready}\t${frames.count}\t${frames.longest}\t${bytes}\n`);

    const found = await respondent.evaluate(() => {
      const out: string[] = [];
      const overlap = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      // The button bar: Back, the key hint and the main button on one line.
      const nav = document.querySelector(".run-nav");
      const parts = nav === null ? [] : [...nav.children].filter((part) => part.getBoundingClientRect().height > 0 && getComputedStyle(part).visibility !== "hidden");
      const middles = parts.map((part) => { const box = part.getBoundingClientRect(); return (box.top + box.bottom) / 2; });
      if (middles.length > 1 && Math.max(...middles) - Math.min(...middles) > 8) out.push("the buttons are on two lines");
      // Answer boxes: "Other" with its field does not stretch the one beside it.
      const choices = [...document.querySelectorAll("fieldset.run-q:first-of-type .run-choice")].filter((choice) => !choice.querySelector(".run-choice__other"));
      const heights = choices.map((choice) => choice.getBoundingClientRect().height);
      if (heights.length > 1 && Math.max(...heights) > Math.min(...heights) * 1.5) out.push(`answer boxes of ${heights.map(Math.round).join(", ")} px`);
      // A question's number, title and help apart: their drawn text, not their boxes (a round number sits in the
      // title's own padding).
      const drawn = (part: Element | null) => { if (part === null) return undefined; const range = document.createRange(); range.selectNodeContents(part); const box = range.getBoundingClientRect(); return box.width > 0 ? box : part.getBoundingClientRect(); };
      for (const question of document.querySelectorAll("fieldset.run-q")) {
        const boxes = [".run-q__num", ".run-q__title", ".run-q__help"].map((selector) => drawn(question.querySelector(selector))).filter((box): box is DOMRect => box !== undefined && box.height > 0 && box.width > 0);
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => { if (overlap(a, b)) out.push("a question's number, title or help on one another"); }));
      }
      return out;
    });
    await respondent.screenshot({ path: info.outputPath(`layout-${id}.png`) });
    await context.close();
    expect(found, id).toEqual([]);
  });
}

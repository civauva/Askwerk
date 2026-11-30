// SPDX-License-Identifier: AGPL-3.0-only
// One person's answers (W48, AWK-76): a respondent the host names by their External ID answers a survey; the host's
// page for that person shows their questionnaires with <askwerk-person>, the newest open beside the list.
import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

// The host app's page is served by the test itself; see drop-in.spec.ts for why these checks are off.
const host = "http://donors.localhost";
// Tests run side by side and share the organisation: each sets every host page the tests use, never only its own.
const hostSites = ["http://portal.localhost", "http://donors.localhost"];
const issuer = "https://donors.example.org";

test.use({ launchOptions: { args: ["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults,PrivateNetworkAccessSendPreflights,BlockInsecurePrivateNetworkRequests"] } });

const base64Url = (data: Buffer | string) => Buffer.from(data).toString("base64url");

/** A hand-over token as the host's server signs it (docs/api/identity.md). */
function sign(privateKey: string, audience: string, claims: Record<string, unknown>): string {
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64Url(JSON.stringify({ iss: issuer, aud: audience, exp: Math.floor(Date.now() / 1000) + 120, jti: randomUUID(), ...claims }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${payload}`);

  return `${header}.${payload}.${base64Url(signer.sign(privateKey))}`;
}

test("a host app shows one person's answers with one tag, the newest beside the list", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "desktop-en", "The person view is checked on a desktop.");
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill(owner.email);
  await page.getByLabel("Password", { exact: true }).fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys", exact: true })).toBeVisible();
  const askwerk = new URL(page.url()).origin;

  // The host's key and websites, and a published survey.
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  const signIn = await page.request.put("/api/app/sign-in", { data: { handoverEnabled: true, issuer, keys: [publicKey], provisioningEnabled: false, roleRules: [], defaultRole: "viewer" } });
  expect(signIn.ok()).toBe(true);
  const { audience } = (await signIn.json()) as { audience: string };
  expect((await page.request.put("/api/app/embedding", { data: { origins: hostSites, designerOrigins: hostSites } })).ok()).toBe(true);
  const created = await page.request.post("/api/app/surveys", { data: { title: "Donor satisfaction 2026", languages: ["en"], defaultLanguage: "en" } });
  const { id } = (await created.json()) as { id: string };
  const definition = {
    schemaVersion: 1,
    languages: ["en"],
    defaultLanguage: "en",
    pages: [
      {
        id: "p1",
        questions: [
          { id: "q1", variable: "SAT", type: "rating", text: { en: "How satisfied are you with our work?" }, required: true, scale: { min: 1, max: 5 } },
          { id: "q2", variable: "SOURCE", type: "single", text: { en: "How did you first hear of us?" }, required: false, options: [{ code: "1", label: { en: "Newspaper advert" } }, { code: "2", label: { en: "A friend" } }] },
          { id: "q3", variable: "BETTER", type: "long-text", text: { en: "What should we do better?" }, required: false },
        ],
      },
    ],
  };
  expect((await page.request.put(`/api/app/surveys/${id}/draft`, { data: { definition } })).ok()).toBe(true);
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);

  // The donor answers, named by the host with their number as External ID.
  const donor = await browser.newContext();
  const identity = sign(privateKey, audience, { sub: "104552", email: "maria.huber@example.org", survey: id });
  expect((await donor.request.post(`${askwerk}/api/app/run/${id}/response`, { data: { language: "en", identity } })).status()).toBe(201);
  const saved = await donor.request.put(`${askwerk}/api/app/run/${id}/response/pages/p1`, { data: { answers: { q1: { number: 4 }, q2: { option: "1" }, q3: { text: "Fewer letters in December, a longer annual report." } } } });
  expect(saved.ok()).toBe(true);
  expect((await donor.request.post(`${askwerk}/api/app/run/${id}/response/complete`)).ok()).toBe(true);
  await donor.close();

  // The host's donor page: its own frame around one tag, with a token for the staff member naming the donor.
  const token = sign(privateKey, audience, { sub: "staff-7", email: "e.gruber@example.org", name: "E. Gruber", person: "104552", locale: "en" });
  await page.route(`${host}/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Donor · Questionnaires</title><script src="${askwerk}/s/components.js" type="module"></script>
        <style>body{margin:0;font-family:"Segoe UI",Arial,sans-serif;background:#f4f6f9}header{background:#0f3f70;color:#fff;padding:12px 18px;font-weight:600;letter-spacing:.1em}
        .donor{margin:12px 24px 0;background:#fff;border:1px solid #d9dee5;padding:10px 14px}.tabs{margin:12px 24px 0;border-bottom:1px solid #9fb3c8}.tabs span{display:inline-block;padding:6px 14px;border:1px solid #9fb3c8;border-bottom:0;background:#fff;font-weight:600}
        main{margin:0 24px;background:#fff;border:1px solid #9fb3c8;border-top:0;padding:18px 20px}askwerk-person{--askwerk-accent:#185FA5;--askwerk-font:"Segoe UI",Arial,sans-serif}</style></head>
        <body><header>DONORBASE</header><div class="donor"><b>Maria Huber</b> · 104 552</div><div class="tabs"><span>Questionnaires</span></div>
        <main><askwerk-person token="${token}"></askwerk-person></main></body></html>`,
    }),
  );
  await page.goto(`${host}/donors/104552`);
  const frame = page.locator("askwerk-person").frameLocator("iframe");
  await expect(frame.getByRole("navigation", { name: "Questionnaires" })).toBeVisible({ timeout: 20_000 });
  await expect(frame.getByRole("heading", { level: 2, name: "Donor satisfaction 2026" })).toBeVisible();
  await expect(frame.getByText(/· Completed$/).first()).toBeVisible();
  await expect(frame.getByRole("img", { name: "4 on a scale from 1 to 5" })).toBeVisible();
  await expect(frame.getByText("Newspaper advert")).toBeVisible();
  await expect(frame.getByText("Fewer letters in December, a longer annual report.")).toBeVisible();
  const embedded = page.frames().find((each) => each.url().includes("/embed/person"))!;
  expect((await new AxeBuilder({ page }).include("askwerk-person").analyze()).violations.map((violation) => violation.id)).toEqual([]);
  expect(await embedded.evaluate(() => document.documentElement.style.getPropertyValue("--aw-signal").trim())).toBe("#185FA5");
  await page.screenshot({ path: info.outputPath("person-host.png"), fullPage: true });
});

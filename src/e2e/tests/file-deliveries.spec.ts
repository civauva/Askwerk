// SPDX-License-Identifier: AGPL-3.0-only
// W49 (AWK-105): Connections → File deliveries. An owner sets up a daily Excel delivery of the answers to an SFTP
// server, sends a test file, and sees in the activity why it did not arrive. The screenshots are the documentation's.
import { expect, test } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

test("an owner sets up a file delivery to SFTP, tests it and reads the result in the activity", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-en", "Set up on a desktop.");
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys" })).toBeVisible();
  const created = await page.request.post("/api/app/samples/lodge", { data: { title: "Spring donor survey" } });
  expect(created.ok()).toBe(true);

  // Connections → File deliveries: the second way to connect a lead system.
  await page.goto("/connections?tab=files");
  await expect(page.getByRole("tab", { name: "File deliveries" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "+ New file delivery" }).click();
  const form = page.getByRole("form", { name: "New file delivery" });
  await form.getByRole("button", { name: /^Survey/ }).click();
  await page.getByRole("option", { name: "Spring donor survey" }).click();
  // No SFTP server listens there: the test shows how a failure reads.
  await form.getByLabel("Server").fill("localhost");
  await form.getByLabel("Port").fill("2222");
  await form.getByLabel("User name").fill("askwerk");
  await form.getByLabel("Folder").fill("/inbox");
  await form.getByLabel(/^Password or private key/).fill("not-a-real-password");
  await form.getByLabel("Name", { exact: true }).fill("Answers to the fundraising office");
  await page.screenshot({ path: info.outputPath("files-new.png") });
  await form.getByRole("button", { name: "Save" }).click();

  // Saved: it opens with its plan; a test shows its result in the activity.
  const delivery = page.getByRole("region", { name: "Answers to the fundraising office" });
  await expect(delivery.getByText(/Next run/)).toBeVisible();
  await delivery.getByRole("button", { name: "Send a test file now" }).click();
  await expect(delivery.getByRole("list", { name: "Activity" }).getByText("The SFTP server could not be reached.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("table", { name: "File deliveries" }).getByText("Every day at 06:00")).toBeVisible();
  await page.screenshot({ path: info.outputPath("files-activity.png") });

  // Changing it keeps the password: the field says so instead of showing it.
  await delivery.getByRole("button", { name: "Change" }).click();
  await expect(page.getByRole("form", { name: "Answers to the fundraising office" }).getByLabel(/^Password or private key/)).toHaveAttribute("placeholder", "Saved. Type a new one to replace it.");
});

// W70 (AWK-127): a Fetch people delivery takes lists by upload only; one is uploaded on its page.
test("an owner takes lists of people by upload only and uploads one on the delivery's page", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-en", "Set up on a desktop.");
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys" })).toBeVisible();
  const created = await page.request.post("/api/app/samples/lodge", { data: { title: "Customer survey 2027" } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  expect((await page.request.post(`/api/app/surveys/${id}/publish`)).ok()).toBe(true);

  await page.goto("/connections?tab=files");
  await page.getByRole("button", { name: "+ New file delivery" }).click();
  const form = page.getByRole("form", { name: "New file delivery" });
  await form.getByText("Fetch people").click();
  await form.getByRole("button", { name: /^Survey/ }).click();
  await page.getByRole("option", { name: "Customer survey 2027" }).click();
  await form.getByText("Upload only").click();
  await expect(form.getByLabel("Server")).toHaveCount(0);
  await form.getByLabel("Name", { exact: true }).fill("Lists from the CRM");
  await page.screenshot({ path: info.outputPath("files-upload-new.png") });
  await form.getByRole("button", { name: "Save" }).click();

  // Made-up people; the list is in Windows-1252, as Excel on Windows writes it.
  const list = "firstname;lastname;email;attribute_1 <personnr>\r\nJördis;Müller;joerdis.mueller@example.org;4711\r\nÖmer;Größ;oemer.groess@example.org;4712\r\n";
  const bytes = Buffer.from([...list].map((char) => ({ ö: 0xf6, ü: 0xfc, Ö: 0xd6, ß: 0xdf })[char] ?? char.charCodeAt(0)));
  const delivery = page.getByRole("region", { name: "Lists from the CRM" });
  await delivery.getByLabel("Upload a list…").setInputFiles({ name: "people-2027-01.csv", mimeType: "text/csv", buffer: bytes });
  await expect(page.getByRole("status").filter({ hasText: "people-2027-01.csv: 2 people from 1 list." })).toBeVisible();
  await expect(delivery.getByRole("list", { name: "Activity" }).getByText("2 people from 1 list.")).toBeVisible();
  await expect(delivery.getByText(/^POST http.*\/api\/v1\/file-deliveries\/.+\/lists$/)).toBeVisible();
  await page.screenshot({ path: info.outputPath("files-upload.png") });

  const people = await page.request.get(`/api/app/surveys/${id}/participants`);
  expect(JSON.stringify(await people.json())).toContain("Größ");
});

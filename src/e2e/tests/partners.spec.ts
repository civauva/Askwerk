// SPDX-License-Identifier: AGPL-3.0-only
// Partners (W52, AWK-85): an installation administrator makes an organisation a partner; its owner creates a customer
// from the organisation menu, sees it on All customers, sets the team's roles on Members, switches into the customer and
// finds the partner's offered kit there read-only, and the partner's people marked on the customer's Members page.
// The partner is a new organisation of its own, so the other flows' owner keeps exactly one organisation.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { goTo } from "./nav";
import { owner, readTwoFactorKey, totp } from "./owner";
import { expectRoomInRows } from "./rows";

const noViolations = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations.map((violation) => violation.id)).toEqual([]);

test("a partner creates a customer, sees it in its overview and works in it with its library", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "desktop-en", "Partners are managed from a desktop.");
  test.setTimeout(120_000);

  // The installation administrator makes Northwind Partners GmbH, with Paul Wagner invited as its owner, and marks it a partner.
  await page.goto("/");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys" })).toBeVisible();
  await goTo(page, "Organisations");
  await page.getByRole("button", { name: "New organisation" }).click();
  const create = page.getByRole("dialog", { name: "New organisation" });
  await create.getByRole("textbox", { name: "Name", exact: true }).fill("Northwind Partners GmbH");
  await create.getByRole("textbox", { name: "Short name" }).fill("northwind");
  await create.getByRole("textbox", { name: /First owner/ }).fill("paul.wagner@northwind.example");
  await create.getByRole("button", { name: "Create" }).click();
  const link = (await page.locator(".admin__link").textContent())!.trim();
  const organisations = page.getByRole("grid", { name: "Organisations" });
  const partnerSwitch = organisations.getByRole("switch", { name: "Partner: Northwind Partners GmbH" });
  await partnerSwitch.click();
  await expect(partnerSwitch).toHaveAttribute("aria-checked", "true");
  await expectRoomInRows(page);
  await page.screenshot({ path: info.outputPath("partners-organisations-desktop-en.png") });

  // Paul joins as the partner's owner and sets up two-factor, as owners must.
  const context = await browser.newContext({ ...info.project.use });
  const paul = await context.newPage();
  await paul.goto(new URL(link).pathname);
  await paul.getByRole("textbox", { name: "Name" }).fill("Paul Wagner");
  await paul.getByLabel("Password").fill("a long enough password");
  await paul.getByRole("button", { name: /^Join / }).click();
  await expect(paul.getByRole("heading", { name: "Set up two-factor" })).toBeVisible();
  const key = (await paul.locator(".auth__secret").textContent())!.replace(/\s/g, "");
  await paul.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(key));
  await paul.getByRole("button", { name: "Confirm and continue" }).click();
  await paul.getByRole("button", { name: "I have saved them" }).click();
  await expect(paul.getByRole("button", { name: "Organisation: Northwind Partners GmbH" })).toBeVisible();
  // An organisation with customers opens on All customers (W53, AWK-86).
  await expect(paul).toHaveURL(/\/customers$/);
  await expect(paul.getByRole("heading", { level: 1, name: "All customers" })).toBeVisible();

  // A kit of the partner's, offered to its customers.
  const kit = (await (await paul.request.post("/api/app/templates/new", { data: { name: "Customer satisfaction", language: "en" } })).json()) as { id: string };
  expect((await paul.request.post(`/api/app/templates/${kit.id}/offer`, { data: { offered: true } })).ok()).toBe(true);

  // A new customer from the organisation menu.
  await paul.getByRole("button", { name: "Organisation: Northwind Partners GmbH" }).click();
  await paul.getByRole("menuitem", { name: "+ New customer" }).click();
  const dialog = paul.getByRole("dialog", { name: "New customer" });
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Hotel Alpenblick");
  await dialog.getByRole("textbox", { name: "Short name" }).fill("alpenblick");
  await dialog.getByLabel("Email of the person to invite").fill("m.huber@alpenblick.example");
  await expect(dialog.getByText("1 kit offered", { exact: true })).toBeVisible();
  await noViolations(paul);
  await dialog.screenshot({ path: info.outputPath("partners-new-customer-desktop-en.png") });
  await dialog.getByRole("button", { name: "Create customer" }).click();
  await expect(paul.getByText(/^Hotel Alpenblick is ready/)).toBeVisible();
  const customers = paul.getByRole("grid", { name: "All customers" });
  await expect(customers.getByRole("row", { name: /Hotel Alpenblick/ })).toBeVisible();
  await expect(paul.getByText("The organisations Northwind Partners GmbH supports.")).toBeVisible();
  await noViolations(paul);
  await paul.screenshot({ path: info.outputPath("partners-all-customers-desktop-en.png"), fullPage: true });

  // The organisation menu: your organisation, then the customers with All customers in their heading (W53).
  await paul.getByRole("button", { name: "Organisation: Northwind Partners GmbH" }).click();
  const menu = paul.getByRole("menu");
  await expect(menu.getByText("Your organisation", { exact: true })).toBeVisible();
  await expect(menu.getByText("Partner", { exact: true })).toHaveCount(0);
  await expect(menu.getByRole("menuitem", { name: "All customers ›" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /Hotel Alpenblick/ })).toBeVisible();
  await paul.screenshot({ path: info.outputPath("partners-menu-desktop-en.png") });
  await paul.keyboard.press("Escape");

  // The team's roles in customers on Members.
  await goTo(paul, "Members");
  const paulRow = paul.getByRole("row", { name: /Paul Wagner/ });
  await expect(paulRow.getByRole("button", { name: "Roles of Paul Wagner in customers" })).toHaveText("Admin in all");
  await noViolations(paul);
  await expectRoomInRows(paul);
  await paul.screenshot({ path: info.outputPath("partners-members-desktop-en.png"), fullPage: true });

  // Into the customer: the partner's kit is there read-only, Paul shows as from the partner.
  await paul.getByRole("button", { name: "Organisation: Northwind Partners GmbH" }).click();
  await paul.getByRole("menuitem", { name: /All customers/ }).click();
  await paul.getByRole("grid", { name: "All customers" }).getByRole("row", { name: /Hotel Alpenblick/ }).click();
  await expect(paul.getByRole("button", { name: "Organisation: Hotel Alpenblick" })).toBeVisible();
  await expect(paul.getByRole("heading", { level: 1, name: "Surveys" })).toBeVisible();
  await goTo(paul, "Survey kits");
  const kitRow = paul.getByRole("grid", { name: "Survey kits" }).getByRole("row", { name: /Customer satisfaction/ });
  await expect(kitRow.locator(".partner-chip")).toHaveText("Northwind Partners GmbH");
  await expect(kitRow.getByRole("button", { name: /^Delete/ })).toHaveCount(0);
  await noViolations(paul);
  await paul.screenshot({ path: info.outputPath("partners-kits-desktop-en.png"), fullPage: true });

  await goTo(paul, "Members");
  await expect(paul.getByRole("row", { name: /Paul Wagner/ }).getByText("from Northwind Partners GmbH")).toBeVisible();
  await expect(paul.getByText(/^Supported by Northwind Partners GmbH\./)).toBeVisible();
  await noViolations(paul);
  await paul.screenshot({ path: info.outputPath("partners-customer-members-desktop-en.png"), fullPage: true });
  await context.close();
});

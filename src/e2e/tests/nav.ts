// SPDX-License-Identifier: AGPL-3.0-only
// The app's sidebar (AWK-38, W29): on phones it is a drawer behind the menu button, opened here first.
import { expect, type Page } from "@playwright/test";

/** Opens the sidebar on phones (760 px and narrower); on desktops it is always there. */
export async function openSidebar(page: Page): Promise<void> {
  const side = page.getByRole("complementary", { name: "Navigation" });

  if ((page.viewportSize()?.width ?? 1440) <= 760) {
    const menu = page.getByRole("button", { name: /^(Menu|Menü)$/ });

    await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
  }

  await expect(side).toBeVisible();
}

/** Goes to a place of the sidebar by its name, e.g. "Members" or "Domains"; a folded Administration opens first (W50). */
export async function goTo(page: Page, name: string | RegExp): Promise<void> {
  await openSidebar(page);
  const side = page.getByRole("complementary", { name: "Navigation" });
  const link = side.getByRole("link", { name, exact: typeof name === "string" });
  const administration = side.getByRole("button", { name: /^(Administration|Verwaltung)/ });

  // The places render with the app; wait for them before looking for the place or the folded group.
  await expect(link.or(administration).first()).toBeVisible();

  if ((await link.count()) === 0 && (await administration.getAttribute("aria-expanded")) === "false") {
    await administration.click();
  }

  await link.click();
}

/** Opens the menu of the person at the sidebar's foot. */
export async function openAccountMenu(page: Page, name: string | RegExp): Promise<void> {
  await openSidebar(page);
  await page.getByRole("button", { name }).click();
}

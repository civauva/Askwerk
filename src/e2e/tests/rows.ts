// SPDX-License-Identifier: AGPL-3.0-only
// Controls in a row keep space above and below (AWK-80): every control in a table row, or in a row's card on a
// phone, lies inside the row's box with at least 6 px between it and the row's lines.
import { expect, type Locator, type Page } from "@playwright/test";

export type RowGap = { readonly control: string; readonly above: number; readonly below: number };

/** The controls in every visible table row of the scope that come closer than 6 px to the row's top or bottom line. */
export async function crampedControls(scope: Page | Locator): Promise<RowGap[]> {
  const gaps = await scope.locator("tbody tr").evaluateAll((rows) =>
    rows.flatMap((row) => {
      const box = row.getBoundingClientRect();

      if (box.height === 0) {
        return [];
      }

      return [...row.querySelectorAll<HTMLElement>("button, input, select, textarea, [role=combobox]")]
        .filter((control) => {
          const own = control.getBoundingClientRect();

          return own.width > 1 && own.height > 1 && getComputedStyle(control).visibility !== "hidden";
        })
        .map((control) => {
          const own = control.getBoundingClientRect();
          const cell = control.closest("td, th") ?? row;
          const line = (element: Element, side: "Top" | "Bottom") => parseFloat(getComputedStyle(element)[`border${side}Width`]) || 0;
          const top = box.top + Math.max(line(row, "Top"), line(cell, "Top"));
          const bottom = box.bottom - Math.max(line(row, "Bottom"), line(cell, "Bottom"));
          const name = control.getAttribute("aria-label") ?? control.textContent?.trim() ?? control.tagName;

          return { control: `${control.tagName.toLowerCase()} "${name}"`, above: Math.round((own.top - top) * 10) / 10, below: Math.round((bottom - own.bottom) * 10) / 10 };
        });
    }),
  );

  return gaps.filter((gap) => gap.above < 6 || gap.below < 6);
}

/** Fails, naming each control, when a control in a row of the scope touches or nearly touches the row's lines. */
export async function expectRoomInRows(scope: Page | Locator): Promise<void> {
  expect(await crampedControls(scope)).toEqual([]);
}

// SPDX-License-Identifier: AGPL-3.0-only
// Versions as major.minor.patch (W51, AWK-84), compared by their numbers, as the server orders them.
import type { Locale } from "@askwerk/schema";

type Parts = { numbers: [number, number, number]; preRelease: string };

function parse(version: string): Parts | null {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(version);

  if (match === null) {
    return null;
  }

  return { numbers: [Number(match[1]), Number(match[2]), Number(match[3])], preRelease: match[4] ?? "" };
}

/** Negative when a is older than b, positive when newer, 0 when the same; text that is no version counts as oldest. */
export function compareVersions(a: string, b: string): number {
  const [left, right] = [parse(a), parse(b)];

  if (left === null || right === null) {
    return Number(left !== null) - Number(right !== null);
  }

  for (const index of [0, 1, 2] as const) {
    if (left.numbers[index] !== right.numbers[index]) {
      return left.numbers[index] - right.numbers[index];
    }
  }

  // A release comes after its pre-releases (1.5.0-rc.1 < 1.5.0).
  if (left.preRelease === "" || right.preRelease === "") {
    return right.preRelease.length - left.preRelease.length;
  }

  return left.preRelease < right.preRelease ? -1 : Number(left.preRelease > right.preRelease);
}

/** Whether a running version is a development build: no version, 0.0.0, or ending in -dev. */
export function isDevelopment(version: string): boolean {
  const parts = parse(version);

  return parts === null || parts.numbers.every((number) => number === 0) || parts.preRelease.endsWith("dev");
}

/** A release day (YYYY-MM-DD) as people read it: 14 Nov 2026, or without the year: 14 Nov. */
export function releaseDate(date: string, locale: Locale, withYear = true): string {
  const format = new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-GB", { day: "numeric", month: "short", ...(withYear && { year: "numeric" }), timeZone: "UTC" });

  return format.format(new Date(`${date}T00:00:00Z`));
}

// SPDX-License-Identifier: AGPL-3.0-only
import type { Locale } from "@askwerk/schema";

/**
 * The tag dates, times and numbers are formatted with: the app's English is British ("25 Nov 2026", "14:12"),
 * never the browser's or the US default that a bare "en" gives.
 */
export const formatTag = (locale: Locale | string): string => (locale === "de" ? "de" : "en-GB");

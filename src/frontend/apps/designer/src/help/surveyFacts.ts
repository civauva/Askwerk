// SPDX-License-Identifier: AGPL-3.0-only
// What Help says about an open survey (AWK-128, W72 B), from its summary: where it is, its state, a next step.
import type { SurveySummary } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import type { HelpFacts } from "./HelpContext";
import { helpMessages } from "./messages";

type Names = { surveys: string; templates: string; place: string | undefined; status: string; canEdit: boolean };

/** The languages' names in the screen's language: "German, English". */
export function languageNames(codes: readonly string[], locale: Locale): string {
  const names = new Intl.DisplayNames([locale], { type: "language" });

  return codes.map((code) => names.of(code) ?? code).join(", ");
}

export function surveyHelpFacts(locale: Locale, summary: SurveySummary, { surveys, templates, place, status, canEdit }: Names): HelpFacts {
  const t = createTranslator(helpMessages, locale);
  const template = summary.templateId != null;
  const where = [template ? templates : surveys, summary.title, ...(place === undefined || template ? [] : [place])];
  const state = [status, ...(summary.languages.length > 0 ? [languageNames(summary.languages, locale)] : []), ...(summary.publishedVersion !== null ? [summary.responses === 1 ? t("stateResponsesOne") : t("stateResponses", { count: summary.responses })] : [])];

  if (template || !canEdit) {
    return { where, state };
  }

  // Only what the status says for sure; the editor adds what its checks find (missing translations).
  const next =
    summary.status === "archived"
      ? { text: t("nextArchived"), target: "survey-status", tip: t("nextArchivedTip") }
      : summary.status === "closed"
        ? { text: t("nextClosed"), target: "survey-status", tip: t("nextClosedTip") }
        : summary.publishedVersion === null
          ? { text: t("nextDraft"), target: "publish", tip: t("nextDraftTip") }
          : summary.hasChanges
            ? { text: t("nextChanges", { version: summary.publishedVersion }), target: "publish", tip: t("nextChangesTip") }
            : null;

  return { where, state, next };
}

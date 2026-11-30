// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type SurveysClient } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { shellMessages } from "./messages";
import { PageBar } from "./PageBar";

/**
 * An address without a page (AWK-99): says so plainly, with the way back to Surveys, instead of landing on the list
 * or waiting forever. "survey" for a survey that does not exist or is not this organisation's.
 */
export function NotFoundPage({ locale, kind = "page", onBack }: { locale: Locale; kind?: "page" | "survey"; onBack: () => void }) {
  const t = useMemo(() => createTranslator(shellMessages, locale), [locale]);

  return (
    <main className="not-found" lang={locale}>
      <PageBar title={t(kind === "survey" ? "surveyNotFound" : "notFound")} />
      <p className="not-found__text">{t(kind === "survey" ? "surveyNotFoundText" : "notFoundText")}</p>
      <a
        href="/"
        className="not-found__back"
        onClick={(event) => {
          event.preventDefault();
          onBack();
        }}
      >
        {t("toSurveys")}
      </a>
    </main>
  );
}

/**
 * A survey's screens, unless the survey does not exist (AWK-99): they show at once, and a survey the server does not
 * know turns into "Survey not found" instead of placeholders that never fill.
 */
export function SurveyGate({ surveys, surveyId, notFound, children }: { surveys: Pick<SurveysClient, "summary">; surveyId: string; notFound: ReactNode; children: ReactNode }) {
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let current = true;
    surveys.summary(surveyId).then(
      () => undefined,
      (error: unknown) => current && setMissing(error instanceof ApiError && (error.status === 404 || error.status === 400)),
    );

    return () => {
      current = false;
    };
  }, [surveys, surveyId]);

  return missing ? notFound : children;
}

// SPDX-License-Identifier: AGPL-3.0-only
import "./seen.css";
import type { ResponseSeen } from "@askwerk/app-client";
import { createTranslator, route, type SurveyDefinition, type ThemeTokens } from "@askwerk/schema";
import type { HostLook } from "@askwerk/ui";
import { Fragment, useEffect, useState } from "react";
import { runnerMessages } from "./messages";
import { QuestionField, ReadOnly, textOf, withPerson } from "./QuestionField";
import type { ComponentProps, ComponentType } from "react";
/**
 * A response as the person saw it (W77, AWK-139): the pages they went through in the survey's look and the language
 * they answered in, their answers chosen, nothing to click. A page the logic skipped is one line saying why; a partial
 * response ends with "Stopped here".
 */
type FrameProps = { organisation: string; t: (key: "language" | "previewBanner" | "savedNote" | "testAs" | "testBanner" | "testClose") => string; screen?: "questions"; children: ComponentProps<"div">["children"] };

/** The runner's Frame and look loader come in from Runner, so this chunk shares nothing with the first page but its exports. */
export default function SeenScreens({ seen, page, onTheme, Frame, welcomeStylesFor }: {
  seen: ResponseSeen<SurveyDefinition>;
  page?: string | undefined;
  onTheme: (theme: ThemeTokens | undefined, own?: SurveyDefinition["headerImage"], host?: HostLook | null) => void;
  Frame: ComponentType<FrameProps>;
  welcomeStylesFor: (survey: SurveyDefinition, theme: ThemeTokens | undefined, preview: boolean) => Promise<unknown>;
}) {
  const survey = seen.survey.definition;
  const language = seen.response.language;
  const t = createTranslator(runnerMessages, language === "de" ? "de" : "en");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const theme = seen.survey.theme as ThemeTokens | undefined;
    withPerson(survey, seen.survey.person);
    document.documentElement.dataset.runSeen = "on";
    void welcomeStylesFor(survey, theme, false).then(() => {
      onTheme(theme, survey.headerImage, null);
      setReady(true);
    });
  }, [seen, survey, onTheme, welcomeStylesFor]);

  if (!ready) {
    return null;
  }

  const answers = seen.response.answers;
  const routed = route(survey, answers, seen.survey.person ?? undefined);
  const time = (at: string) => new Date(at).toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const pages = seen.pages.filter((each) => page === undefined || each.id === page);
  const stopAt = pages.findIndex((each) => each.state === "not-reached");

  return (
    <Frame organisation={seen.survey.organisation} t={t} screen="questions">
      <ReadOnly.Provider value>
        <div className="run-page run-seen">
          <h1 className="run-visually-hidden">{textOf(survey.welcome?.title, language, survey) || t("welcome")}</h1>
          {pages.map((each, at) => {
            const number = survey.pages.findIndex((one) => one.id === each.id) + 1;

            if (each.state === "skipped") {
              return (
                <p key={each.id} className="run-seen__skipped">
                  {each.title ? t("seenSkippedTitled", { page: number, title: each.title }) : t("seenSkipped", { page: number })}
                  {each.why ? `: ${each.why}` : ""}
                </p>
              );
            }

            if (each.state === "not-reached") {
              return at === stopAt ? (
                <p key={each.id} className="run-seen__stopped">
                  {t("seenStopped")}
                </p>
              ) : null;
            }

            return (
              <section key={each.id} className="run-seen__page" aria-label={t("pageOf", { page: number, pages: survey.pages.length })}>
                <div className="run-pagehead">
                  <p className="run-eyebrow">
                    {t("pageOf", { page: number, pages: survey.pages.length })}
                    {each.savedAt !== null && <span className="run-seen__time"> · {t("seenAt", { time: time(each.savedAt) })}</span>}
                  </p>
                  {each.title && <h2 className="run-ptitle">{each.title}</h2>}
                </div>
                <fieldset className="run-seen__answers" disabled>
                  {(routed.find((one) => one.page.id === each.id)?.questions ?? []).map((question, order) => (
                    <Fragment key={question.id}>
                      <QuestionField t={t} definition={survey} language={language} question={question} value={answers[question.id]} order={order} onChange={() => undefined} />
                      {seen.changed[question.id] !== undefined && (
                        <p className="run-seen__was">
                          <span aria-hidden="true">✎ </span>
                          {t("seenWas", { answer: seen.changed[question.id]! })}
                        </p>
                      )}
                    </Fragment>
                  ))}
                </fieldset>
              </section>
            );
          })}
        </div>
      </ReadOnly.Provider>
    </Frame>
  );
}

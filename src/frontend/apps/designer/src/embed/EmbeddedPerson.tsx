// SPDX-License-Identifier: AGPL-3.0-only
import type { PersonAnswer, PersonResponse, PersonResponses } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { useEffect, useMemo, useState } from "react";
import { embedMessages } from "./messages";
import { LoadFailed } from "../shell/failure";

type EmbeddedPersonProps = {
  list: () => Promise<PersonResponses>;
  open: (responseId: string) => Promise<PersonResponse>;
  locale: Locale;
};

/**
 * One person's answers inside a host app (W48, <askwerk-person>; design/AWK-76-person/w48a.html, variant B): the
 * person's questionnaires on the left, the chosen one read-only on the right, the newest open. A narrow frame shows the
 * list, then one questionnaire with a way back.
 */
export function EmbeddedPerson({ list, open, locale }: EmbeddedPersonProps) {
  const t = useMemo(() => createTranslator(embedMessages, locale), [locale]);
  const [items, setItems] = useState<PersonResponses | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [response, setResponse] = useState<PersonResponse | null>(null);
  const [reading, setReading] = useState(false);
  const [failed, setFailed] = useState<{ title: "questionnairesNotLoaded" | "questionnaireNotLoaded"; error: unknown } | null>(null);
  const day = useMemo(() => new Intl.DateTimeFormat(locale === "de" ? "de-AT" : "en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }), [locale]);
  const moment = useMemo(() => new Intl.DateTimeFormat(locale === "de" ? "de-AT" : "en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }), [locale]);

  useEffect(() => {
    list().then(
      (loaded) => {
        setItems(loaded);
        setChosen(loaded.items[0]?.id ?? null);
      },
      (error: unknown) => setFailed({ title: "questionnairesNotLoaded", error }),
    );
  }, [list]);

  useEffect(() => {
    if (chosen === null) {
      return;
    }

    setResponse(null);
    open(chosen).then(setResponse, (error: unknown) => setFailed({ title: "questionnaireNotLoaded", error }));
  }, [chosen, open]);

  if (failed !== null) {
    return <LoadFailed title={t(failed.title)} caught={failed.error} locale={locale} />;
  }

  if (items === null) {
    return <p aria-busy="true">{t("starting")}</p>;
  }

  if (items.items.length === 0) {
    return (
      <main className="embed-person" lang={locale}>
        <p className="embed-muted">{t("noResponses")}</p>
      </main>
    );
  }

  const state = (item: { status: string; answered: number; questions: number; completedAt?: string | null; startedAt: string }) =>
    item.status === "complete" ? t("completeOn", { date: day.format(new Date(item.completedAt ?? item.startedAt)) }) : t("partialOf", { date: day.format(new Date(item.startedAt)), answered: item.answered, questions: item.questions });

  return (
    <main className={reading ? "embed-person embed-person--reading" : "embed-person"} lang={locale}>
      <nav className="embed-person__list" aria-labelledby="embed-person-title">
        <h1 id="embed-person-title">{t("questionnaires")}</h1>
        <p className="embed-muted">{t("personLead", { count: items.items.length, person: items.person })}</p>
        <ul>
          {items.items.map((item) => (
            <li key={item.id}>
              <button type="button" className="embed-person__item" aria-current={item.id === chosen ? "true" : undefined} onClick={() => (setChosen(item.id), setReading(true))}>
                <b>{item.survey}</b>
                <span>{state(item)}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <section className="embed-person__answer" aria-live="polite" aria-busy={response === null}>
        <button type="button" className="embed-person__back" onClick={() => setReading(false)}>
          {t("allQuestionnaires")}
        </button>
        {response !== null && (
          <>
            <h2>{response.survey}</h2>
            <p className="embed-person__meta">
              <span>{response.status === "complete" && response.completedAt ? t("completedAt", { date: moment.format(new Date(response.completedAt)) }) : t("startedAt", { date: moment.format(new Date(response.startedAt)) })}</span>
              <span>{t("questionCount", { count: response.answers.filter((answer) => answer.number !== null).length })}</span>
            </p>
            <ol className="embed-person__questions">
              {response.answers.map((answer) => (
                <li key={answer.id}>
                  <span className="embed-person__number" aria-hidden="true">
                    {answer.number === null ? "" : `${answer.number}.`}
                  </span>
                  <span className="embed-person__text">{answer.text}</span>
                  <Answer answer={answer} t={t} />
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
    </main>
  );
}

function Answer({ answer, t }: { answer: PersonAnswer; t: ReturnType<typeof createTranslator<keyof typeof embedMessages.en>> }) {
  if (answer.kind === "none") {
    return <span className="embed-person__value embed-muted">{t("notAnswered")}</span>;
  }

  if (answer.kind === "scale" && answer.scale) {
    const { min, max } = answer.scale;
    const value = Number(answer.scale.value);

    return (
      <span className="embed-person__value embed-person__scale" role="img" aria-label={t("scaleValue", { value: answer.value ?? String(value), min, max })}>
        {Array.from({ length: Number(max) - Number(min) + 1 }, (_, index) => Number(min) + index).map((step) => (
          <i key={step} data-on={step === value ? "" : undefined}>
            {step}
          </i>
        ))}
      </span>
    );
  }

  if (answer.kind === "choice" && answer.chosen) {
    return (
      <span className="embed-person__value">
        {answer.chosen.map((label) => (
          <span key={label} className="embed-person__chip">
            {label}
          </span>
        ))}
      </span>
    );
  }

  return <span className="embed-person__value embed-person__long">{answer.value}</span>;
}

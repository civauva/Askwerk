// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type ParticipantDetail, type ParticipantEvent, type ParticipantsClient, type ParticipantStatus, type ResponseDetail } from "@askwerk/app-client";
import { useFailure } from "../shell/failure";
import { createTranslator, type Locale } from "@askwerk/schema";
import { ComboBox, Dialog } from "@askwerk/ui";
import { useEffect, useId, useMemo, useState } from "react";
import { dayTimeText, fieldLabel, sendingText, shortLink } from "./peopleFormat";
import { peopleMessages, type PeopleMessageKey } from "./peopleMessages";
import { Locked } from "../workspace/Locked";

const historyKeys: Record<ParticipantEvent["kind"], PeopleMessageKey> = {
  invited: "historyInvited",
  sent: "historySent",
  reminded: "historyReminded",
  opened: "historyOpened",
  started: "historyStarted",
  answered: "historyAnswered",
  bounced: "historyBounced",
  unsubscribed: "historyUnsubscribed",
};

type PersonPanelProps = {
  client: ParticipantsClient;
  surveyId: string;
  participantId: string;
  locale: Locale;
  timeZone?: string;
  /** The status the list shows, for its colour. */
  status?: ParticipantStatus;
  /** The status the list shows, e.g. "Opened, not started". */
  statusText: string;
  writeClipboard: (text: string) => Promise<void>;
  onClose: (changed: boolean) => void;
  onRemove: () => void;
  /** After a save or a reminders change, so the list behind shows it at once (AWK-99). */
  onChanged?: () => void;
  /** An archived survey (AWK-95): the person is shown, nothing changes. */
  readOnly?: boolean;
  /** Their response, for the answers in short (AWK-136, W75); without it the panel shows none. */
  loadResponse?: (responseId: string) => Promise<ResponseDetail>;
  /** Opens their response in Results. */
  onSeeAnswers?: (responseId: string) => void;
};

/** What happened, in words (W35): where they came from, and whether a reminder was automatic. */
function eventText(t: ReturnType<typeof createTranslator<PeopleMessageKey>>, entry: ParticipantEvent): string {
  if (entry.kind === "invited" && entry.source != null) {
    if (entry.source === "contacts") {
      return t("historyInvitedContacts");
    }

    if (entry.source.startsWith("import:")) {
      const file = entry.source.slice("import:".length);
      return file === "" ? t("historyInvitedPasted") : t("historyInvitedImport", { file });
    }
  }

  if (entry.kind === "reminded") {
    const count = entry.count ?? 1;
    return entry.automatic === true ? t("historyRemindedAuto", { count }) : entry.automatic === false ? t("historyRemindedManual", { count }) : t("historyReminded", { count });
  }

  return t(historyKeys[entry.kind]);
}

/**
 * One person (W35): email, name, language, fields and External ID to change; the personal link; what happened and the
 * next automatic reminder; a reminder now, no more reminders, remove, save.
 */
/**
 * A person's link opened to test it (AWK-130, W73), on the designer's own address where the member is signed in: in
 * their language, nothing saved, the link not marked as opened.
 */
export function testLink(surveyId: string, person: { link: string; language: string | null }): string | null {
  let token: string | null;

  try {
    token = new URL(person.link, window.location.origin).searchParams.get("t");
  } catch {
    return null;
  }

  return token === null ? null : `/s/${encodeURIComponent(surveyId)}?t=${encodeURIComponent(token)}&test${person.language === null ? "" : `&lang=${encodeURIComponent(person.language)}`}`;
}

export function PersonPanel({ client, surveyId, participantId, locale, timeZone, status, statusText, writeClipboard, onClose, onRemove, onChanged, readOnly = false, loadResponse, onSeeAnswers }: PersonPanelProps) {
  const toasts = useFailure();
  const t = useMemo(() => createTranslator(peopleMessages, locale), [locale]);
  const id = useId();
  const [person, setPerson] = useState<ParticipantDetail | null>(null);
  const [email, setEmail] = useState("");
  const [language, setLanguage] = useState("");
  const [externalId, setExternalId] = useState("");
  // W59: the fixed details; first and last name are needed.
  const [details, setDetails] = useState<Details>(emptyDetails);
  const [fields, setFields] = useState<[string, string][]>([]);
  const [errors, setErrors] = useState<Partial<Record<"email" | "externalId" | "firstName" | "lastName" | "birthdate", PeopleMessageKey>>>({});
  const [copied, setCopied] = useState(false);
  // Hidden until asked for (AWK-102): the link lets anyone answer as this person.
  const [linkShown, setLinkShown] = useState(false);
  const [changed, setChanged] = useState(false);
  const [removing, setRemoving] = useState(false);
  const when = (at: string) => dayTimeText(locale, at, timeZone);
  // Someone who answered (W75 A): their answers come first, their details fold away until asked for.
  const answered = status === "answered";
  const [detailsOpen, setDetailsOpen] = useState(!answered);
  const [response, setResponse] = useState<ResponseDetail | null>(null);
  const responseId = person?.responseId ?? null;

  useEffect(() => {
    let current = true;
    setResponse(null);
    responseId !== null && loadResponse?.(responseId).then((detail) => current && setResponse(detail), () => undefined);

    return () => {
      current = false;
    };
    // loadResponse is the same for the panel's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [responseId]);

  const load = () =>
    client.detail(surveyId, participantId).then((detail) => {
      setPerson(detail);
      setEmail(detail.email);
      setDetails(detailsOf(detail));
      setLanguage(detail.language ?? "");
      setExternalId(detail.externalId ?? "");
      setFields(Object.entries(detail.fields));
    });

  useEffect(() => {
    void load();
    // load depends on the ids only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, surveyId, participantId]);

  const save = () => {
    setErrors({});
    client
      .change(surveyId, participantId, {
        email,
        name: null,
        ...Object.fromEntries(Object.entries(details).map(([key, value]) => [key, value.trim() || null])),
        language: language || null,
        externalId: externalId || null,
        fields: Object.fromEntries(fields.filter(([key, value]) => key.trim() !== "" && value.trim() !== "")),
      })
      .then(
        () => {
          setChanged(true);
          toasts.done(t("changed"));
          onChanged?.();
          void load();
        },
        (caught: unknown) => {
          const problem = caught instanceof ApiError ? caught.problem.errors : undefined;
          const codes: Record<string, PeopleMessageKey> = {
            "email-invalid": "emailInvalid",
            "email-taken": "emailTaken",
            "external-id-taken": "externalIdTaken",
            "first-name-required": "firstNameRequired",
            "last-name-required": "lastNameRequired",
            "birthdate-invalid": "birthdateInvalid",
          };
          const next: typeof errors = {};

          for (const key of ["email", "externalId", "firstName", "lastName", "birthdate"] as const) {
            const code = problem?.[key]?.[0];
            code !== undefined && (next[key] = codes[code] ?? "failed");
          }

          setErrors(next);
          Object.keys(next).length === 0 && toasts.fail(t("personNotSaved"), caught);
        },
      );
  };

  const remind = () =>
    client.remind(surveyId, { participantIds: [participantId] }).then(
      (sending) => toasts.done(sendingText(t, "reminder", sending)),
      (caught: unknown) => toasts.fail(t("notSent"), caught, { reasons: { "email-not-set-up": t("noEmail") } }),
    );

  const toggleReminders = () =>
    person !== null &&
    client.setRemindersOff(surveyId, participantId, !person.remindersOff).then(() => {
      setChanged(true);
      onChanged?.();
      void load();
    });

  const nextReminder = person === null ? 1 : Math.max(0, ...person.history.filter((entry) => entry.kind === "reminded").map((entry) => entry.count ?? 1)) + 1;

  return (
    <Dialog
      title={person?.name ?? person?.email ?? t("participant")}
      kicker={t("participant")}
      onClose={() => onClose(changed)}
      closeLabel={t("close")}
      className="person-panel"
      head={
        <p className="person-panel__status" data-status={status}>
          <i className="participants__dot" aria-hidden="true" />
          {statusText}
          {person?.contactId != null && ` · ${t("inContacts")}`}
        </p>
      }
      footer={
        person === null ? null : readOnly ? (
          <button type="button" className="participants__button" onClick={() => onClose(changed)}>
            {t("close")}
          </button>
        ) : removing ? (
          // The same question as the list's Remove (AWK-99): the link stops working, and it cannot be undone.
          <>
            <span className="person-panel__ask">{t("removeAskOne")}</span>
            <button type="button" className="participants__button person-panel__remove" onClick={onRemove}>
              {t("removeYes")}
            </button>
            <button type="button" className="participants__button" autoFocus onClick={() => setRemoving(false)}>
              {t("keep")}
            </button>
          </>
        ) : (
          <>
            {/* A reminder only for people who got the invitation and have not answered (AWK-100). */}
            {(status === undefined || status === "sent" || status === "opened" || status === "started") && (
              <button type="button" className="participants__button" onClick={() => void remind()}>
                {t("remindNow")}
              </button>
            )}
            <button type="button" className="participants__button" onClick={() => void toggleReminders()}>
              {person.remindersOff ? t("remindersOn") : t("remindersOff")}
            </button>
            <button type="button" className="participants__button person-panel__remove" onClick={() => setRemoving(true)}>
              {t("remove")}
            </button>
            <button type="button" className="participants__button participants__button--primary" onClick={save}>
              {t("save")}
            </button>
          </>
        )
      }
    >
      {person === null ? (
        <p role="status" aria-busy="true" className="participants__muted">
          …
        </p>
      ) : (
        <div className="person-panel__body">
          {!detailsOpen && (
            <button type="button" className="person-panel__fold" aria-expanded="false" onClick={() => setDetailsOpen(true)}>
              <span>{t("detailsFold")}</span>
              <span aria-hidden="true">▸</span>
            </button>
          )}
          {detailsOpen && (
          <Locked locked={readOnly}>
          <div className="person-panel__form">
            <label htmlFor={`${id}-email`}>
              {t("email")}
              <b className="person-panel__required" aria-hidden="true">
                *
              </b>
            </label>
            <span>
              <input id={`${id}-email`} className="designer-input" type="email" value={email} aria-invalid={errors.email !== undefined} onChange={(event) => setEmail(event.target.value)} />
              {errors.email !== undefined && <span className="designer-error">{t(errors.email)}</span>}
            </span>
            <DetailRow id={`${id}-first`} label={t("firstName")} required value={details.firstName} error={errors.firstName && t(errors.firstName)} onChange={(firstName) => setDetails({ ...details, firstName })} />
            <DetailRow id={`${id}-last`} label={t("lastName")} required value={details.lastName} error={errors.lastName && t(errors.lastName)} onChange={(lastName) => setDetails({ ...details, lastName })} />
            <DetailRow id={`${id}-birthdate`} label={t("birthdate")} type="date" value={details.birthdate} error={errors.birthdate && t(errors.birthdate)} onChange={(birthdate) => setDetails({ ...details, birthdate })} />
            <DetailRow id={`${id}-street`} label={t("street")} value={details.street} onChange={(street) => setDetails({ ...details, street })} />
            <span id={`${id}-place`}>{t("zipCity")}</span>
            <span className="person-panel__place" role="group" aria-labelledby={`${id}-place`}>
              <input className="designer-input" aria-label={t("zip")} value={details.zip} onChange={(event) => setDetails({ ...details, zip: event.target.value })} />
              <input className="designer-input" aria-label={t("city")} value={details.city} onChange={(event) => setDetails({ ...details, city: event.target.value })} />
            </span>
            <span id={`${id}-language`}>{t("language")}</span>
            <ComboBox
              labelledBy={`${id}-language`}
              options={[
                { value: "", label: t("languageNone") },
                { value: "de", label: "Deutsch" },
                { value: "en", label: "English" },
              ]}
              value={language}
              onChange={setLanguage}
              texts={{ choose: t("languageNone") }}
            />
            <p className="person-panel__section">{t("fromYourSystem")}</p>
            <label htmlFor={`${id}-external`}>{t("externalId")}</label>
            <span>
              <input id={`${id}-external`} className="designer-input person-panel__mono" value={externalId} aria-invalid={errors.externalId !== undefined} aria-describedby={`${id}-external-hint`} onChange={(event) => setExternalId(event.target.value)} />
              <span id={`${id}-external-hint`} className="look-visually-hidden">
                {t("externalIdHint")}
              </span>
              {errors.externalId !== undefined && <span className="designer-error">{t(errors.externalId)}</span>}
            </span>
            <label htmlFor={`${id}-customer`}>{t("customerId")}</label>
            <input id={`${id}-customer`} className="designer-input person-panel__mono" value={details.customerId} onChange={(event) => setDetails({ ...details, customerId: event.target.value })} />
            {fields.map(([key, value], index) => (
              <FieldRow key={key} id={`${id}-field-${index}`} label={fieldLabel(key)} value={value} onChange={(next) => setFields((current) => current.map((field, at) => (at === index ? [key, next] : field)))} />
            ))}
          </div>
          </Locked>
          )}
          {(person.anonymous === true ? status === "answered" || status === "started" : response !== null) && (
            <PersonAnswers t={t} id={`${id}-answers`} response={response} anonymous={person.anonymous === true} onSee={onSeeAnswers === undefined || response === null ? undefined : () => onSeeAnswers(response.id)} />
          )}

          <p className="person-panel__label" id={`${id}-link`}>
            {t("personalLink")}
          </p>
          <div className="person-panel__link">
            {linkShown ? <code>{shortLink(person.link)}</code> : <span className="person-panel__hidden-link">{t("linkHidden")}</span>}
            {person.ownToken === true && <span className="person-panel__own-token">{t("ownToken")}</span>}
            {linkShown ? (
              <button type="button" className="participants__button participants__button--small" aria-describedby={`${id}-link`} onClick={() => void writeClipboard(person.link).then(() => setCopied(true), () => undefined)}>
                {copied ? t("copied") : t("copy")}
              </button>
            ) : (
              <button type="button" className="participants__button participants__button--small" aria-describedby={`${id}-link`} onClick={() => setLinkShown(true)}>
                {t("showLink")}
              </button>
            )}
            {testLink(surveyId, person) !== null && (
              <a className="participants__button participants__button--small" href={testLink(surveyId, person)!} target="_blank" rel="noopener" title={t("testAsPersonHint")}>
                {t("testAsPerson")}
              </a>
            )}
          </div>

          <p className="person-panel__label">{t("history")}</p>
          <ol className="person-panel__history">
            {person.history.map((entry, index) => (
              <li key={index} data-done="">
                <span>{eventText(t, entry)}</span>
                <time dateTime={entry.at}>{when(entry.at)}</time>
              </li>
            ))}
            {person.nextReminderAt !== null && (
              <li data-next="">
                <span>{t("historyNext", { count: nextReminder })}</span>
                <time dateTime={person.nextReminderAt}>{when(person.nextReminderAt)}</time>
              </li>
            )}
          </ol>

        </div>
      )}
    </Dialog>
  );
}

/** The fixed details (W59), as the form holds them. */
type Details = { firstName: string; lastName: string; birthdate: string; street: string; zip: string; city: string; customerId: string };

const emptyDetails: Details = { firstName: "", lastName: "", birthdate: "", street: "", zip: "", city: "", customerId: "" };

function detailsOf(person: ParticipantDetail): Details {
  return {
    firstName: person.firstName ?? "",
    lastName: person.lastName ?? "",
    birthdate: person.birthdate ?? "",
    street: person.street ?? "",
    zip: person.zip ?? "",
    city: person.city ?? "",
    customerId: person.customerId ?? "",
  };
}

/** One of the fixed details: its label (with * when needed), the input, and what is wrong. */
function DetailRow({ id, label, value, onChange, required = false, type = "text", error }: { id: string; label: string; value: string; onChange: (value: string) => void; required?: boolean; type?: "text" | "date"; error?: string | undefined }) {
  return (
    <>
      <label htmlFor={id}>
        {label}
        {required && (
          <b className="person-panel__required" aria-hidden="true">
            *
          </b>
        )}
      </label>
      <span>
        <input id={id} className="designer-input" type={type} value={value} required={required} aria-invalid={error !== undefined} onChange={(event) => onChange(event.target.value)} />
        {error !== undefined && <span className="designer-error">{error}</span>}
      </span>
    </>
  );
}

/** A field and its value. */
function FieldRow({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <input id={id} className="designer-input" value={value} onChange={(event) => onChange(event.target.value)} />
    </>
  );
}

/** Minutes for the answers in short: "3 min", "< 1 min". */
function minutes(t: ReturnType<typeof createTranslator<PeopleMessageKey>>, seconds: number | null | undefined): string | null {
  return seconds == null ? null : seconds < 60 ? t("answersUnderMinute") : t("answersMinutes", { count: Math.round(seconds / 60) });
}

/**
 * A person's answers in short (AWK-136, W75): finished or not, how many questions, how long and which version; the
 * first three answers; See all answers opens the response in Results. An anonymous survey says why there are none.
 */
function PersonAnswers({ t, id, response, anonymous, onSee }: { t: ReturnType<typeof createTranslator<PeopleMessageKey>>; id: string; response: ResponseDetail | null; anonymous: boolean; onSee: (() => void) | undefined }) {
  if (anonymous || response === null) {
    return (
      <section className="person-panel__answers person-panel__answers--anonymous" aria-labelledby={id}>
        <p className="person-panel__label" id={id}>
          {t("answersTitle")}
        </p>
        <p className="person-panel__anonymous">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <rect x="5" y="11" width="14" height="9" rx="2" />
            <path d="M8 11V8a4 4 0 0 1 8 0v3" />
          </svg>
          <span>{t("answersAnonymous")}</span>
        </p>
      </section>
    );
  }

  const given = response.answers.filter((answer) => answer.value !== null);
  const complete = response.status === "complete";
  const took = complete ? minutes(t, response.durationSeconds) : null;

  return (
    <section className="person-panel__answers" aria-labelledby={id}>
      <p className="person-panel__label" id={id}>
        {t("answersTitle")}
      </p>
      <div className="person-panel__answers-box">
        <p className="person-panel__answers-meta">
          <span>
            <b>{complete ? t("answersComplete") : t("answersPartial")}</b>
            {" · "}
            {[complete ? t("answersCount", { answered: given.length, total: response.answers.length }) : t("answersSoFar", { answered: given.length, total: response.answers.length }), took].filter((part) => part !== null).join(" · ")}
          </span>
          <span>{t("answersVersion", { number: response.version })}</span>
        </p>
        <ul className="person-panel__answers-list">
          {given.slice(0, 3).map((answer) => (
            <li key={answer.id + answer.text}>
              <span>{answer.text}</span>
              <b>{answer.value}</b>
            </li>
          ))}
        </ul>
        <div className="person-panel__answers-more">
          <span>{given.length > 3 ? t("answersMore", { count: given.length - 3 }) : ""}</span>
          {onSee !== undefined && (
            <button type="button" className={complete ? "participants__button participants__button--primary" : "participants__button"} onClick={onSee}>
              {complete ? t("seeAllAnswers") : t("seeAnswersSoFar")}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

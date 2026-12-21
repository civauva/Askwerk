// SPDX-License-Identifier: AGPL-3.0-only
import "./participants.css";
import { type AutoReminders, type ContactsClient, type ParticipantItem, type ParticipantList, type ParticipantsClient, type ParticipantSelection, type ParticipantStatus, type ResponseDetail } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { ComboBox, DataGrid, dataGridTexts, Dialog, DialogActions, Menu, MenuItem, MenuLink, MenuSeparator, type DataGridColumn, copyText } from "@askwerk/ui";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ContactsPicker } from "./ContactsPicker";
import { ImportDialog } from "./ImportDialog";
import { AddPeopleSheet } from "./AddPeopleSheet";
import { dayText, fieldLabel, relativeDay, sendingText, whenText } from "./peopleFormat";
import { Locked } from "../workspace/Locked";
import { PersonPanel } from "./PersonPanel";
import { useFailure } from "../shell/failure";
import { peopleMessages, type PeopleMessageKey } from "./peopleMessages";

type ParticipantsPanelProps = {
  /** After each load, e.g. so the sidebar's count follows (W35). */
  onLoaded?: () => void;
  client: ParticipantsClient;
  surveyId: string;
  locale: Locale;
  preview?: (language: string) => Promise<{ subject: string; text: string }>;
  writeClipboard?: (text: string) => Promise<void>;
  timeZone?: string;
  /** The address book (W35): From contacts, and saving people there. */
  contacts?: ContactsClient;
  /** Saves a file, e.g. the chosen people as CSV. */
  saveFile?: (name: string, file: Blob) => void;
  /** Today, for "today" and "yesterday". */
  now?: () => Date;
  /** An archived survey (AWK-95): the people are shown, exported and saved to contacts, but nobody is added, invited or changed. */
  readOnly?: boolean;
  /** The survey is a draft (W71): the import says so on its first step. */
  draft?: boolean;
  /** Opens the survey's Status. */
  onOpenStatus?: () => void;
  /** A person whose panel opens at once (AWK-136): from Results' Open in Participants. */
  initialPerson?: string | undefined;
  /** Their response in Results (AWK-136, W75). */
  loadResponse?: ((responseId: string) => Promise<ResponseDetail>) | undefined;
  onSeeAnswers?: ((participantId: string, responseId: string) => void) | undefined;
};

/** A page of 50, with ‹ › (W35). */
const size = 50;

/** Where each status stands in an invitation's life, for its trail: sent, opened, started, answered. */
const progress: Record<ParticipantStatus, number> = { waiting: 0, "link-only": 0, sent: 1, opened: 2, started: 3, answered: 4, bounced: -1, unsubscribed: 0 };

/** The status chips (W35): a status, or everyone who has not answered; and what the chosen are "of". */
const chips: [string | null, PeopleMessageKey, PeopleMessageKey][] = [
  [null, "all", "ofAll"],
  ["not-answered", "notAnswered", "ofNotAnswered"],
  ["started", "startedChip", "ofStarted"],
  ["answered", "answeredChip", "ofAnswered"],
  ["bounced", "bouncedChip", "ofBounced"],
  ["unsubscribed", "unsubscribedChip", "ofUnsubscribed"],
];

/**
 * Participants (AWK-7, W12 D, W35): the funnel says where people stop; search and filter by status and any field;
 * the chosen get a reminder, the invitation again, an export or a contacts group; people come by typing, a file or
 * Contacts; one person opens with their fields and history; reminders go out by themselves.
 */
/** How a person is named in labels: people invited by letter (AWK-77) have no address, only an External ID. */
function who(item: ParticipantItem): string {
  return item.email || item.name || item.externalId || "";
}

export function ParticipantsPanel({ client, surveyId, locale, onLoaded, preview, writeClipboard = copyText, timeZone, contacts, saveFile = download, now = () => new Date(), readOnly = false, draft = false, onOpenStatus, initialPerson, loadResponse, onSeeAnswers }: ParticipantsPanelProps) {
  const toasts = useFailure();
  const t = useMemo(() => createTranslator(peopleMessages, locale), [locale]);
  const id = useId();
  const [list, setList] = useState<ParticipantList | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState<"typed" | "file" | "contacts" | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [field, setField] = useState<{ key: string; value: string } | null>(null);
  const [filtering, setFiltering] = useState<{ key: string; value: string } | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [all, setAll] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // More → Remove everyone… (AWK-130, W73): how many have and have not answered, counted before anything goes.
  const [clearing, setClearing] = useState<{ unanswered: number; answered: number } | null>(null);
  const [grouping, setGrouping] = useState<string | null>(null);
  const [opened, setOpened] = useState<ParticipantItem | null>(null);
  // After the filter editor closes, the focus goes back to "+ Filter", not to the page (AWK-99).
  const filterButton = useRef<HTMLButtonElement>(null);
  const [refocusFilter, setRefocusFilter] = useState(false);
  const query = { ...(search.trim() === "" ? {} : { search }), ...(status === null ? {} : { status }), ...(field === null ? {} : { field: `${field.key}:${field.value}` }) };
  const reload = useCallback(() => {
    setFailed(false);

    return client.list(surveyId, { ...query, offset: (page - 1) * size, limit: size }).then((next) => {
      setList(next);
      onLoaded?.();
    }, () => setFailed(true));
    // query is rebuilt from these each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, surveyId, page, search, status, field]);

  useEffect(() => {
    const timer = setTimeout(() => void reload(), 200);
    return () => clearTimeout(timer);
  }, [reload]);

  // Open in Participants (AWK-136): the person's row, found by their email, opens their panel.
  useEffect(() => {
    let current = true;
    initialPerson !== undefined &&
      client
        .detail(surveyId, initialPerson)
        .then((detail) => client.list(surveyId, { search: detail.email || detail.externalId || "", limit: size }))
        .then((found) => {
          const item = found.items.find((each) => each.id === initialPerson);
          current && item !== undefined && setOpened(item);
        }, () => undefined);

    return () => {
      current = false;
    };
  }, [client, surveyId, initialPerson]);

  useEffect(() => {
    if (refocusFilter && filtering === null) {
      filterButton.current?.focus();
      setRefocusFilter(false);
    }
  }, [refocusFilter, filtering]);

  const stopFiltering = () => {
    setFiltering(null);
    setRefocusFilter(true);
  };

  const day = (at: string) => dayText(locale, at, timeZone);
  const matching = list?.matching ?? list?.total ?? 0;
  const chosenCount = all ? matching : selected.size;
  // With all, the list's filter goes along: the server acts on exactly the people shown (AWK-130).
  const chosen = (): ParticipantSelection => (all ? { all: true, ...query } : { participantIds: [...selected] });
  const clearChoice = () => {
    setSelected(new Set());
    setAll(false);
    setConfirming(false);
    setGrouping(null);
  };
  const failure = (error: unknown) => toasts.fail(t("notChanged"), error, { reasons: { "email-not-set-up": t("noEmail") } });
  const act = <T,>(action: Promise<T>, done: string | ((result: T) => string), refresh = true) => {
    action.then((result) => {
      toasts.done(typeof done === "string" ? done : done(result));
      clearChoice();
      refresh && void reload();
    }, failure);
  };
  const fieldColumn = field?.key ?? list?.fieldKeys?.[0];
  const closed = (item: ParticipantItem) => item.status === "bounced" || item.status === "unsubscribed";

  /** The last activity with what it was (W35): "answered 3 Oct", "mailbox full · 2 Oct", "yesterday". */
  const activity = (item: ParticipantItem) => {
    if (item.lastActivity == null) {
      return "—";
    }

    const date = relativeDay(locale, item.lastActivity, { today: t("today"), yesterday: t("yesterday") }, now(), timeZone);
    const kinds: Partial<Record<NonNullable<ParticipantItem["lastActivityKind"]>, PeopleMessageKey>> = { answered: "activityAnswered", opened: "activityOpened", reminded: "activityReminded", sent: "activitySent", invited: "activityInvited" };
    const kind = item.lastActivityKind == null ? undefined : kinds[item.lastActivityKind];

    return item.lastActivityKind === "bounced" ? t("activityBounced", { reason: t(item.bounceReason ?? "refused"), date }) : kind === undefined ? date : t(kind, { date });
  };

  const columns: DataGridColumn<ParticipantItem>[] = [
    {
      key: "name",
      header: t("person"),
      phone: "title",
      cell: (item) => (
        <span className="participants__who">
          <b>{item.name ?? "—"}</b>
          <span>{[item.email, item.externalId].filter(Boolean).join(" · ")}</span>
        </span>
      ),
    },
    { key: "language", header: t("language"), cell: (item) => item.language?.toUpperCase() ?? "—" },
    ...(fieldColumn === undefined ? [] : [{ key: `field-${fieldColumn}`, header: fieldLabel(fieldColumn), cell: (item: ParticipantItem) => item.fields?.[fieldColumn] ?? "—" }]),
    {
      key: "status",
      header: t("status"),
      cell: (item) => (
        <span className="participants__status" data-status={item.status}>
          <span className="participants__state">
            <i className="participants__dot" aria-hidden="true" />
            {item.status === "started" && item.page != null && item.pages != null
              ? t("startedPage", { page: item.page, pages: item.pages })
              : item.status === "waiting" && item.sendAt != null
                ? t("waitingAt", { when: whenText(locale, item.sendAt, timeZone) })
                : t(item.status)}
          </span>
          {item.status !== "unsubscribed" && (
            <span className="participants__trail" aria-hidden="true">
              {[1, 2, 3, 4].map((step) => (
                <i
                  key={step}
                  data-on={progress[item.status] >= step ? "" : undefined}
                  data-done={item.status === "answered" && step === 4 ? "" : undefined}
                  data-bad={item.status === "bounced" && step === 1 ? "" : undefined}
                />
              ))}
            </span>
          )}
        </span>
      ),
    },
    { key: "invited", header: t("invitedOn"), cell: (item) => <span className="participants__small">{item.invitedAt != null ? day(item.invitedAt) : item.sentAt != null ? day(item.sentAt) : "—"}</span> },
    { key: "activity", header: t("lastActivity"), cell: (item) => <span className="participants__small">{activity(item)}</span> },
    {
      key: "reminders",
      header: t("reminders"),
      cell: (item) => <span className="participants__small">{closed(item) ? "—" : item.reminders === 0 ? "0" : `${item.reminders}${item.remindedAt == null ? "" : ` · ${day(item.remindedAt)}`}`}</span>,
    },
    {
      key: "action",
      header: t("link"),
      hideHeader: true,
      cell: (item) =>
        // Personal links are shown only in the person panel, behind Show (AWK-102).
        item.status === "bounced" ? (
          <button
            type="button"
            className="participants__button participants__button--small"
            onClick={(event) => {
              event.stopPropagation();
              setOpened(item);
            }}
          >
            {t("fixEmail")}
          </button>
        ) : null,
    },
  ];

  const counts = list?.counts ?? {};
  const count = (statuses: ParticipantStatus[]) => statuses.reduce((sum, each) => sum + (counts[each] ?? 0), 0);
  const total = list?.total ?? 0;
  const share = (part: number) => (total === 0 ? 0 : Math.round((part / total) * 100));
  // Sent counts everyone the invitation went to, also those who unsubscribed since (AWK-100).
  const sent = list?.sent ?? count(["sent", "opened", "started", "answered"]);
  const funnel = [
    { label: t("funnelInvited"), value: total, width: 100 },
    { label: t("funnelSent", { share: share(sent) }), value: sent },
    { label: t("funnelOpened", { share: share(count(["opened", "started", "answered"])) }), value: count(["opened", "started", "answered"]) },
    { label: t("funnelStarted", { share: share(count(["started", "answered"])) }), value: count(["started", "answered"]) },
    { label: t("funnelAnswered", { share: share(count(["answered"])) }), value: count(["answered"]), last: true },
  ];
  const applyFilter = () => {
    if (filtering !== null) {
      setField({ key: filtering.key, value: filtering.value.trim() });
      stopFiltering();
      setPage(1);
    }
  };
  const side = count(["bounced", "unsubscribed", "waiting"]) > 0;
  const chipCount = (key: string | null) => (key === null ? total : key === "not-answered" ? total - count(["answered", "bounced", "unsubscribed"]) : (counts[key as ParticipantStatus] ?? 0));
  // What the chosen are of (W35): the status shown; with all shown, "not answered" when none of the chosen has answered.
  const chosenRows = (list?.items ?? []).filter((item) => selected.has(item.id));
  const ofStatus = status ?? (!all && chosenRows.length > 0 && chosenRows.every((item) => !["answered", "bounced", "unsubscribed"].includes(item.status)) ? "not-answered" : null);
  const [, , ofKey] = chips.find(([key]) => key === ofStatus) ?? chips[0]!;

  return (
    <div className="participants">
      <div className="participants__head">
        <div>
          <p className="participants__lead">{t("lead")}</p>
        </div>
        <span className="participants__grow" />
        <Menu
          label={t("export")}
          trigger={(props) => (
            <button type="button" className="participants__button" data-help="participants-export" {...props}>
              {t("export")} ▾
            </button>
          )}
        >
          <MenuLink href={client.exportUrl(surveyId)}>{t("exportAll")}</MenuLink>
          <MenuLink href={client.exportUrl(surveyId, query)}>{t("exportShown")}</MenuLink>
          <MenuSeparator />
          <MenuLink href={client.linksUrl(surveyId)}>{t("exportLinks")}</MenuLink>
        </Menu>
        {!readOnly && total > 0 && (
          <Menu
            label={t("more")}
            trigger={(props) => (
              <button type="button" className="participants__button" {...props}>
                {t("more")} ▾
              </button>
            )}
          >
            <MenuItem
              onSelect={() => void client.remove(surveyId, { all: true }, { check: true }).then(({ removed, kept }) => setClearing({ unanswered: removed, answered: kept }), failure)}
              description={t("removeEveryoneHint")}
            >
              {t("removeEveryone")}
            </MenuItem>
          </Menu>
        )}
        {!readOnly && (
        <Menu
          label={t("addPeople")}
          trigger={(props) => (
            <button type="button" className="participants__button participants__button--primary" data-help="participants-add" {...props}>
              {t("addPeople")} ▾
            </button>
          )}
        >
          <MenuItem onSelect={() => setAdding("typed")} description={t("addTypedHint")}>
            {t("addTyped")}
          </MenuItem>
          <MenuItem onSelect={() => setAdding("file")} description={t("addFileHint")}>
            {t("addFile")}
          </MenuItem>
          {contacts !== undefined && (
            <MenuItem onSelect={() => setAdding("contacts")} description={t("addContactsHint")}>
              {t("addContacts")}
            </MenuItem>
          )}
        </Menu>
        )}
      </div>

      {list !== null && total > 0 && (
        <div className={side ? "participants__funnel participants__funnel--side" : "participants__funnel"} data-help="participants-funnel">
          {funnel.map((step, index) => (
            <div key={index} className="participants__step" data-last={step.last ? "" : undefined}>
              <b>{step.value}</b>
              <span>{step.label}</span>
              <i aria-hidden="true">
                <i style={{ width: `${total === 0 ? 0 : (step.value / total) * 100}%` }} />
              </i>
            </div>
          ))}
          {side && (
          <div className="participants__side">
            {count(["bounced"]) > 0 && (
              <span>
                <b>{count(["bounced"])}</b> {t("sideBounced")}
              </span>
            )}
            {count(["unsubscribed"]) > 0 && (
              <span>
                <b>{count(["unsubscribed"])}</b> {t("sideUnsubscribed")}
              </span>
            )}
            {count(["waiting"]) > 0 && <span>{t("waitingCount", { count: count(["waiting"]) })}</span>}
          </div>
          )}
        </div>
      )}

      {list !== null && total > 0 && (
        <div className="participants__tools">
          <input
            type="search"
            className="participants__search"
            data-help="participants-search"
            aria-label={t("search")}
            placeholder={t("search")}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
          <span className="participants__chips" role="group" aria-label={t("statuses")} data-help="participants-chips">
            {chips.map(([key, label]) => (
              <button
                key={label}
                type="button"
                aria-pressed={status === key}
                onClick={() => {
                  setStatus(key);
                  setPage(1);
                }}
              >
                {t(label, { count: chipCount(key) })}
              </button>
            ))}
          </span>
          <span className="participants__grow" />
          {field !== null && (
            <button type="button" className="participants__filter" aria-label={t("removeFilter", { filter: `${fieldLabel(field.key)}: ${field.value}` })} onClick={() => setField(null)}>
              {fieldLabel(field.key)}: {field.value} ✕
            </button>
          )}
          {(list.fieldKeys?.length ?? 0) > 0 && filtering === null && (
            <button ref={filterButton} type="button" className="participants__filter" onClick={() => setFiltering({ key: list.fieldKeys![0]!, value: "" })}>
              {t("addFilter")}
            </button>
          )}
          {filtering !== null && (
            <span className="participants__filtering" onKeyDown={(event) => event.key === "Escape" && !event.defaultPrevented && (event.preventDefault(), stopFiltering())}>
              <span id={`${id}-field`} className="look-visually-hidden">
                {t("filterField")}
              </span>
              <ComboBox labelledBy={`${id}-field`} options={(list.fieldKeys ?? []).map((key) => ({ value: key, label: fieldLabel(key) }))} value={filtering.key} onChange={(key) => setFiltering({ ...filtering, key })} texts={{ choose: t("filterField") }} />
              <input
                className="designer-input"
                aria-label={t("filterValue")}
                placeholder={t("filterValue")}
                value={filtering.value}
                autoFocus
                onChange={(event) => setFiltering({ ...filtering, value: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && filtering.value.trim() !== "") {
                    event.preventDefault();
                    applyFilter();
                  }
                }}
              />
              <button type="button" className="participants__button" disabled={filtering.value.trim() === ""} onClick={applyFilter}>
                {t("apply")}
              </button>
              <button type="button" className="participants__button" onClick={stopFiltering}>
                {t("cancel")}
              </button>
            </span>
          )}
        </div>
      )}

      {list !== null && total === 0 && (readOnly ? (
        <p className="participants__muted">{t("none")}</p>
      ) : (
        // W60: nobody yet, so the ways to add people.
        <div className="participants__ways">
          <section>
            <h2>{t("waysTable")}</h2>
            <p>{t("waysTableText")}</p>
            <button type="button" className="participants__button participants__button--dark" onClick={() => setAdding("typed")}>
              {t("sheetTitle")}
            </button>
          </section>
          <section>
            <h2>{t("waysFile")}</h2>
            <p>{t("waysFileText")}</p>
            <button type="button" className="participants__button" onClick={() => setAdding("file")}>
              {t("sheetImport")}
            </button>
          </section>
          <section>
            <h2>{t("waysApi")}</h2>
            <p>{t("waysApiText")}</p>
            <a className="participants__button" href="/developers">
              {t("waysApiLink")}
            </a>
          </section>
        </div>
      ))}
      {(list === null || total > 0) && (
        <DataGrid
          label={t("title")}
          columns={columns}
          rows={list?.items ?? null}
          rowKey={(item) => item.id}
          onOpen={setOpened}
          paging={{
            page,
            pageSize: size,
            total: matching,
            compact: true,
            ...(field === null ? {} : { of: total, note: t("fieldCount", { field: fieldLabel(field.key), count: matching }) }),
            onPage: setPage,
            onPageSize: () => undefined,
          }}
          selection={{
            selected,
            all,
            boxed: true,
            count: (chosenOnes) => t("chosen", { count: chosenOnes }),
            context: t(ofKey, { count: chipCount(ofStatus) }),
            rowLabel: who,
            onChange: (next, nextAll) => {
              setSelected(next);
              setAll(nextAll);
              setConfirming(false);
              setGrouping(null);
            },
            actions: confirming ? (
              <>
                <span>{chosenCount === 1 ? t("removeAskOne") : t("removeAsk", { count: chosenCount })}</span>
                <button type="button" onClick={() => client.remove(surveyId, chosen()).then(({ removed, kept }) => act(Promise.resolve(), kept === 0 ? t("removed", { removed }) : t("removedKept", { removed, kept })), failure)}>
                  {t("removeYes")}
                </button>
                <button type="button" onClick={() => setConfirming(false)}>
                  {t("keep")}
                </button>
              </>
            ) : grouping !== null ? (
              <>
                <input className="participants__group" aria-label={t("groupName")} placeholder={t("groupName")} value={grouping} onChange={(event) => setGrouping(event.target.value)} />
                <button type="button" onClick={() => client.saveToContacts(surveyId, chosen(), grouping.trim() || null).then(({ added, updated }) => act(Promise.resolve(), t("savedToContacts", { added, updated })), failure)}>
                  {t("save")}
                </button>
                <button type="button" onClick={() => setGrouping(null)}>
                  {t("cancel")}
                </button>
              </>
            ) : (
              <>
                {!readOnly && (
                  <>
                    <button type="button" onClick={() => act(client.remind(surveyId, chosen()), (sending) => sendingText(t, "reminder", sending), false)}>
                      {t("remindChosen")}
                    </button>
                    <button type="button" onClick={() => act(client.resend(surveyId, chosen()), (sending) => sendingText(t, "invitation", sending))}>
                      {/* "again" only when one of the chosen was sent it before (AWK-100). */}
                      {!all && chosenRows.length > 0 && chosenRows.every((item) => item.sentAt == null) ? t("sendChosen") : t("resendChosen")}
                    </button>
                  </>
                )}
                <button type="button" onClick={() => void client.exportChosen(surveyId, chosen()).then(({ blob, fileName }) => saveFile(fileName, blob), failure)}>
                  {t("exportChosen")}
                </button>
                {contacts !== undefined && (
                  <button type="button" onClick={() => setGrouping("")}>
                    {t("toContacts")}
                  </button>
                )}
                {!readOnly && (
                  <button type="button" onClick={() => setConfirming(true)}>
                    {t("remove")}
                  </button>
                )}
              </>
            ),
          }}
          error={failed}
          onRetry={() => void reload()}
          texts={dataGridTexts(locale)}
        />
      )}

      {list?.autoReminders != null && (
        <Locked locked={readOnly}>
          <ReminderBar t={t} id={id} settings={list.autoReminders} when={(at) => whenText(locale, at, timeZone)} onChange={(on, days, max) => client.setAutoReminders(surveyId, on, days, max).then(() => reload(), failure)} />
        </Locked>
      )}

      {adding === "typed" && (
        <AddPeopleSheet
          locale={locale}
          check={(people) => client.checkPeople(surveyId, people)}
          onAdd={(people, sendNow) => client.invite(surveyId, { participants: people, send: sendNow }).then(({ invited }) => t("imported", { count: invited }))}
          onImportFile={() => setAdding("file")}
          onClose={(done) => {
            setAdding(null);
            done !== undefined && toasts.done(done);
            void reload();
          }}
        />
      )}
      {adding === "file" && (
        <ImportDialog
          draft={draft}
          {...(onOpenStatus === undefined ? {} : { onOpenStatus })}
          locale={locale}
          mode="participants"
          contacts={contacts !== undefined}
          knownFields={list?.fieldKeys ?? []}
          read={(source) => client.table(surveyId, source)}
          check={(people) => client.checkPeople(surveyId, people)}
          onImport={(people, choice) =>
            client
              .invite(surveyId, { participants: people, send: choice.sendNow, saveToContacts: choice.saveToContacts, importedFrom: choice.fileName ?? "", ...(choice.group === "" ? {} : { contactGroup: choice.group }) })
              .then(({ invited }) => t("imported", { count: invited }))
          }
          onClose={(done) => {
            setAdding(null);
            done !== undefined && toasts.done(done);
            void reload();
          }}
        />
      )}
      {adding === "contacts" && contacts !== undefined && (
        <ContactsPicker
          contacts={contacts}
          locale={locale}
          onInvite={(contactIds) => client.invite(surveyId, { participants: [], contactIds }).then(({ invited }) => t("imported", { count: invited }))}
          onClose={(done) => {
            setAdding(null);
            done !== undefined && toasts.done(done);
            void reload();
          }}
        />
      )}
      {clearing !== null && (
        <ClearDialog
          counts={clearing}
          locale={locale}
          t={t}
          onCancel={() => setClearing(null)}
          onRemove={(answered) => {
            setClearing(null);
            act(client.remove(surveyId, { all: true }, { answered }), ({ removed, kept }) =>
              answered && clearing.answered > 0 ? t(clearing.answered === 1 ? "removedAllOne" : "removedAll", { removed: number(locale, removed), answered: number(locale, clearing.answered) }) : kept === 0 ? t("removed", { removed: number(locale, removed) }) : t("removedKept", { removed: number(locale, removed), kept: number(locale, kept) }),
            );
          }}
        />
      )}
      {opened !== null && (
        <PersonPanel
          client={client}
          surveyId={surveyId}
          participantId={opened.id}
          locale={locale}
          {...(timeZone === undefined ? {} : { timeZone })}
          status={opened.status}
          statusText={opened.status === "started" && opened.page != null && opened.pages != null ? t("startedPage", { page: opened.page, pages: opened.pages }) : t(opened.status)}
          writeClipboard={writeClipboard}
          readOnly={readOnly}
          {...(loadResponse === undefined ? {} : { loadResponse })}
          {...(onSeeAnswers === undefined ? {} : { onSeeAnswers: (responseId: string) => onSeeAnswers(opened.id, responseId) })}
          onChanged={() => void reload()}
          onClose={(changed) => {
            setOpened(null);
            changed && void reload();
          }}
          onRemove={() => {
            const person = opened;
            setOpened(null);
            client.remove(surveyId, { participantIds: [person.id] }).then(({ removed, kept }) => act(Promise.resolve(), kept === 0 ? t("removed", { removed }) : t("removedKept", { removed, kept })), failure);
          }}
        />
      )}
    </div>
  );
}

/**
 * Automatic reminders (W35), as one sentence: "Automatic reminders · after 7 days ▾ to people who have not answered,
 * at most 2 ▾ · next: 23 Oct, 09:00 to 392 people", the switch before it and the reminder text after it.
 */
function ReminderBar({ t, id, settings, when, onChange }: { t: ReturnType<typeof createTranslator<PeopleMessageKey>>; id: string; settings: AutoReminders; when: (at: string) => string; onChange: (on: boolean, days: number, max: number) => void }) {
  return (
    <div className="participants__reminders" data-help="participants-reminders">
      <button type="button" role="switch" aria-checked={settings.on} aria-labelledby={`${id}-auto`} className="participants__switch" onClick={() => onChange(!settings.on, settings.days, settings.max)} />
      <span className="participants__sentence">
        <b id={`${id}-auto`}>{t("autoReminders")}</b>
        {" · "}
        <ComboBox
          labelledBy={`${id}-auto`}
          options={[3, 5, 7, 10, 14].map((days) => ({ value: String(days), label: t("autoDays", { days }) }))}
          value={String(settings.days)}
          onChange={(days) => onChange(settings.on, Number(days), settings.max)}
          texts={{ choose: t("autoDays", { days: settings.days }) }}
        />{" "}
        <span id={`${id}-most`}>{t("autoMost")}</span>{" "}
        <span id={`${id}-max`} className="look-visually-hidden">
          {t("autoMax")}
        </span>
        <ComboBox
          labelledBy={`${id}-max`}
          options={[1, 2, 3, 4, 5].map((max) => ({ value: String(max), label: String(max) }))}
          value={String(settings.max)}
          onChange={(max) => onChange(settings.on, settings.days, Number(max))}
          texts={{ choose: String(settings.max) }}
        />
        {settings.on && (
          <>
            {" · "}
            <span className="participants__small">
              {settings.nextAt === null ? t("autoNone") : settings.nextCount === 1 ? t("autoNextOne", { when: when(settings.nextAt) }) : t("autoNext", { when: when(settings.nextAt), count: settings.nextCount })}
            </span>
          </>
        )}
      </span>
      <a className="participants__button participants__button--small" href="/messages">
        {t("editReminderText")}
      </a>
    </div>
  );
}

/** Saves a file through a temporary link, as a download. */
function download(name: string, file: Blob) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const number = (locale: Locale, value: number) => new Intl.NumberFormat(locale).format(value);

/**
 * Remove everyone… (AWK-130, W73): how many have and have not answered, then three choices. The safer one, only those
 * who have not answered, is the primary button; with nobody answered, Remove all is the only one.
 */
function ClearDialog({ counts, locale, t, onCancel, onRemove }: { counts: { unanswered: number; answered: number }; locale: Locale; t: (key: "clearTitle" | "clearUnanswered" | "clearAnswered" | "clearOnlyLabel" | "clearOnlyText" | "clearOnlyTextOne" | "clearAllLabel" | "clearAllText" | "clearAllTextOne" | "clearUndone" | "clearAll" | "clearOnly" | "cancel", values?: Record<string, string>) => string; onCancel: () => void; onRemove: (answered: boolean) => void }) {
  const values = { unanswered: number(locale, counts.unanswered), answered: number(locale, counts.answered), total: number(locale, counts.unanswered + counts.answered) };
  const both = counts.answered > 0 && counts.unanswered > 0;

  return (
    <Dialog title={t("clearTitle")} onClose={onCancel} className="participants-clear">
      <div className="participants-clear__counts">
        {counts.unanswered > 0 && (
          <p className="participants-clear__count participants-clear__count--go">
            <b>{values.unanswered}</b>
            {t("clearUnanswered")}
          </p>
        )}
        {counts.answered > 0 && (
          <p className="participants-clear__count">
            <b>{values.answered}</b>
            {t("clearAnswered")}
          </p>
        )}
      </div>
      {both && (
        <p className="participants-clear__text">
          <b>{t("clearOnlyLabel")}</b> {t(counts.answered === 1 ? "clearOnlyTextOne" : "clearOnlyText", values)}
        </p>
      )}
      {counts.answered > 0 && (
        <p className="participants-clear__text">
          <b>{t("clearAllLabel")}</b> {t(counts.answered === 1 ? "clearAllTextOne" : "clearAllText", values)}
        </p>
      )}
      <p className="participants-clear__undone">{t("clearUndone")}</p>
      <DialogActions>
        <button type="button" className="aw-button aw-button--secondary participants-clear__cancel" autoFocus onClick={onCancel}>
          {t("cancel")}
        </button>
        <button type="button" className={both ? "aw-button aw-button--secondary" : "aw-button participants-clear__danger"} onClick={() => onRemove(true)}>
          {t("clearAll", values)}
        </button>
        {both && (
          <button type="button" className="aw-button participants-clear__danger" onClick={() => onRemove(false)}>
            {t("clearOnly", values)}
          </button>
        )}
      </DialogActions>
    </Dialog>
  );
}

// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type ParticipantCheck, type ParticipantInput } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { ConfirmDialog, Dialog } from "@askwerk/ui";
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { peopleMessages, type PeopleMessageKey } from "./peopleMessages";

type T = ReturnType<typeof createTranslator<PeopleMessageKey>>;

/** The table's columns (W60): the fields a participant has, the needed ones first. */
export const sheetColumns = ["firstName", "lastName", "email", "birthdate", "street", "zip", "city", "language", "externalId", "customerId", "token"] as const;
export type SheetColumn = (typeof sheetColumns)[number];
export type SheetRow = Record<SheetColumn, string>;

const labels: Record<SheetColumn, PeopleMessageKey> = {
  firstName: "firstName",
  lastName: "lastName",
  email: "email",
  birthdate: "birthdate",
  street: "street",
  zip: "zip",
  city: "city",
  language: "language",
  externalId: "sheetExternalId",
  customerId: "sheetCustomerId",
  token: "sheetToken",
};
const needed = new Set<SheetColumn>(["email"]);
const address = /^[^@\s<>",;]+@[^@\s<>",;]+\.[a-z]{2,}$/i;
const tokenPattern = /^[A-Za-z0-9_-]{8,100}$/;
const emptyRow = (): SheetRow => Object.fromEntries(sheetColumns.map((column) => [column, ""])) as SheetRow;
const isEmpty = (row: SheetRow) => sheetColumns.every((column) => row[column].trim() === "");

/** A birthdate as people write it, as the server reads it: 1986-03-14, 14.03.1986, 14/03/1986, or an Excel date number. */
export function readableDate(text: string): boolean {
  const value = text.trim();
  const parts = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value) ?? /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(value);

  if (parts === null) {
    return /^\d{1,5}$/.test(value) && Number(value) > 1 && Number(value) < 80000;
  }

  const [year, month, day] = value.includes("-") ? [parts[1], parts[2], parts[3]] : [parts[3], parts[2], parts[1]];
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));

  return date.getUTCFullYear() === Number(year) && date.getUTCMonth() === Number(month) - 1 && date.getUTCDate() === Number(day) && Number(year) >= 1900;
}

/** What is wrong in a filled row, by column; an empty row has nothing wrong. */
export function rowProblems(row: SheetRow): Partial<Record<SheetColumn, PeopleMessageKey>> {
  if (isEmpty(row)) {
    return {};
  }

  const problems: Partial<Record<SheetColumn, PeopleMessageKey>> = {};
  // Names are optional (AWK-102): an email address is enough.
  !address.test(row.email.trim()) && (problems.email = row.email.trim() === "" ? "emailInvalid" : "emailNotAddress");
  row.birthdate.trim() !== "" && !readableDate(row.birthdate) && (problems.birthdate = "birthdateInvalid");
  row.token.trim() !== "" && !tokenPattern.test(row.token.trim()) && (problems.token = "tokenInvalid");
  row.language.trim() !== "" && languageOf(row.language) === null && (problems.language = "languageUnknown");

  return problems;
}

/** A language as people write it, in English or German: "en", "English", "Englisch", "de-AT", "German"; null when not known. */
export function languageOf(text: string): "de" | "en" | null {
  const value = text.trim().toLowerCase();
  const known: ["de" | "en", string[]][] = [
    ["de", ["de", "deu", "ger", "deutsch", "german"]],
    ["en", ["en", "eng", "english", "englisch"]],
  ];

  return known.find(([, names]) => names.includes(value) || names.includes(value.split(/[-_]/)[0]!))?.[0] ?? null;
}

/** A header cell as a column, in English or German, the sheet's own titles too; null for one that is not known. */
export function columnOf(header: string): SheetColumn | null {
  const cell = header.trim().toLowerCase().replace(/[\s_.\-]+/g, "");
  const known: [SheetColumn, string[]][] = [
    ["firstName", ["firstname", "givenname", "vorname"]],
    ["lastName", ["lastname", "surname", "familyname", "nachname", "familienname"]],
    ["email", ["email", "mail", "emailaddress", "emailadresse"]],
    ["birthdate", ["birthdate", "dateofbirth", "birthday", "dob", "geburtsdatum", "geburtstag"]],
    ["street", ["street", "streetandnumber", "address", "strasse", "straße", "straßeundhausnummer", "strasseundhausnummer"]],
    ["zip", ["zip", "zipcode", "postalcode", "postcode", "plz", "postleitzahl"]],
    ["city", ["city", "town", "ort", "stadt", "wohnort"]],
    ["language", ["language", "lang", "sprache"]],
    ["externalId", ["externalid", "externalpersonid", "extpersonid", "personid", "persnr", "personalnummer", "externeid", "externepersonenid", "extpersonenid", "personenid"]],
    ["customerId", ["customerid", "externalcustomerid", "extcustomerid", "customerno", "customernumber", "kundennummer", "kundennr", "kundenid", "externekundenid", "extkundenid"]],
    ["token", ["token", "linktoken"]],
  ];

  return known.find(([, names]) => names.includes(cell))?.[0] ?? null;
}

/** "Anna Berger <anna@acme.at>" or "anna@acme.at" as a row's names and email. */
function namedAddress(line: string): Partial<SheetRow> | null {
  const named = /^\s*"?([^<>"]*?)"?\s*<([^<>]+)>\s*$/.exec(line);
  const [name, email] = named === null ? ["", line.trim()] : [named[1]!.trim(), named[2]!.trim()];

  if (!address.test(email)) {
    return null;
  }

  const space = name.lastIndexOf(" ");

  return { firstName: space < 0 ? name : name.slice(0, space).trim(), lastName: space < 0 ? "" : name.slice(space + 1).trim(), email };
}

/**
 * Pasted text put into the table at a cell (W60): rows from Excel fill from that cell to the right and down; a header
 * row names the columns instead; lines like "Anna Berger <anna@acme.at>" fill the names and the email.
 */
export function pasteInto(rows: readonly SheetRow[], at: { row: number; column: SheetColumn }, text: string): SheetRow[] | null {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").filter((line, index, all) => line.trim() !== "" || index < all.length - 1);

  if (lines.length === 0 || (lines.length === 1 && !lines[0]!.includes("\t") && namedAddress(lines[0]!) === null)) {
    return null;
  }

  const next = rows.filter((row, index) => index < at.row || !isEmpty(row) || index === at.row).map((row) => ({ ...row }));
  const tabbed = lines.some((line) => line.includes("\t"));
  const cells = lines.map((line) => (tabbed ? line.split("\t") : [line]));
  const header = tabbed ? cells[0]!.map(columnOf) : [];
  const named = tabbed && header.filter((column) => column !== null).length >= 2;
  const body = named ? cells.slice(1) : cells;
  const start = sheetColumns.indexOf(at.column);

  body.forEach((line, offset) => {
    const index = at.row + offset;
    const row = next[index] ?? emptyRow();
    next[index] = row;

    if (!tabbed) {
      Object.assign(row, namedAddress(line[0]!) ?? { email: line[0]!.trim() });
      return;
    }

    line.forEach((value, place) => {
      const column = named ? header[place] : sheetColumns[start + place];
      column != null && (row[column] = column === "language" ? (languageOf(value) ?? value.trim()) : value.trim());
    });
  });

  return next;
}

/** The people the table holds, as the server takes them: the filled rows without problems. */
export function readyPeople(rows: readonly SheetRow[]): ParticipantInput[] {
  return rows
    .filter((row) => !isEmpty(row) && Object.keys(rowProblems(row)).length === 0)
    .map((row) => ({
      email: row.email.trim(),
      name: null,
      firstName: row.firstName.trim(),
      lastName: row.lastName.trim(),
      birthdate: row.birthdate.trim() || null,
      street: row.street.trim() || null,
      zip: row.zip.trim() || null,
      city: row.city.trim() || null,
      language: languageOf(row.language) ?? null,
      externalId: row.externalId.trim() || null,
      customerId: row.customerId.trim() || null,
      token: row.token.trim() || null,
    }));
}

/**
 * The rows the server's check left out (W60): each ready row takes one of the people the check kept, by email; a row
 * with none left (already invited, unsubscribed, a second time, a token in use) is skipped.
 */
export function skippedRows(rows: readonly SheetRow[], kept: readonly ParticipantInput[]): number[] {
  const left = kept.map((person) => person.email.trim().toLowerCase());

  return rows.flatMap((row, index) => {
    if (isEmpty(row) || Object.keys(rowProblems(row)).length > 0) {
      return [];
    }

    const at = left.indexOf(row.email.trim().toLowerCase());
    at >= 0 && left.splice(at, 1);

    return at >= 0 ? [] : [index];
  });
}

const withEmptyLast = (rows: SheetRow[]) => (rows.length > 0 && isEmpty(rows[rows.length - 1]!) ? rows : [...rows, emptyRow()]);
const helpKey = "askwerk.addPeopleHelpClosed";

type AddPeopleSheetProps = {
  locale: Locale;
  /** What the survey would do with the people: already invited, unsubscribed, a token in use. */
  check: (people: readonly ParticipantInput[]) => Promise<ParticipantCheck>;
  /** Adds the people; resolves with what to tell the user. */
  onAdd: (people: readonly ParticipantInput[], sendNow: boolean) => Promise<string>;
  onImportFile: () => void;
  onClose: (notice?: string) => void;
  /** Pause after typing before the server checks; tests use 0. */
  checkDelayMs?: number;
};

/**
 * Add people (W60): a table to fill in like a spreadsheet, one row per person with every field. Rows pasted from
 * Excel land in their columns; what is wrong is marked in its cell; the server's check says who is skipped. The help
 * beside it says how; it opens the first time and stays closed once closed.
 */
export function AddPeopleSheet({ locale, check, onAdd, onImportFile, onClose, checkDelayMs = 300 }: AddPeopleSheetProps) {
  const t = useMemo(() => createTranslator(peopleMessages, locale), [locale]);
  const [rows, setRows] = useState<SheetRow[]>(() => [emptyRow(), emptyRow(), emptyRow()]);
  const [sendNow, setSendNow] = useState(true);
  const [checked, setChecked] = useState<ParticipantCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [help, setHelp] = useState(() => {
    try {
      return window.localStorage.getItem(helpKey) !== "1";
    } catch {
      return true;
    }
  });
  const table = useRef<HTMLTableElement>(null);
  // The row being typed is not marked yet; it is once the cursor leaves it.
  const [typing, setTyping] = useState<number | null>(null);
  const people = useMemo(() => readyPeople(rows), [rows]);
  const problems = rows.map((row, index) => (index === typing ? {} : rowProblems(row)));
  const wrong = problems.map((found, index) => ({ index, found })).filter(({ found }) => Object.keys(found).length > 0);
  const typingFilled = typing !== null && rows[typing] !== undefined && !isEmpty(rows[typing]!) && Object.keys(rowProblems(rows[typing]!)).length > 0;

  useEffect(() => {
    if (people.length === 0) {
      setChecked(null);
      return;
    }

    let current = true;
    const timer = setTimeout(
      () =>
        check(people).then(
          (result) => current && setChecked(result),
          () => current && setChecked(null),
        ),
      checkDelayMs,
    );

    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [people, check, checkDelayMs]);

  const set = (index: number, column: SheetColumn, value: string) =>
    setRows((current) => withEmptyLast(current.map((row, at) => (at === index ? { ...row, [column]: value } : row))));
  // At once, not on the next frame: what is typed right after Enter goes into the next row (AWK-99).
  const focus = (index: number, column: SheetColumn) => table.current?.querySelector<HTMLElement>(`[data-cell="${index}-${column}"]`)?.focus();
  const paste = (index: number, column: SheetColumn) => (event: ClipboardEvent<HTMLElement>) => {
    const next = pasteInto(rows, { row: index, column }, event.clipboardData.getData("text"));

    if (next !== null) {
      event.preventDefault();
      setRows(withEmptyLast(next));
    }
  };
  const keys = (index: number, column: SheetColumn) => (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      flushSync(() => setRows((current) => withEmptyLast(current)));
      focus(index + 1, column);
    }
  };
  const closeHelp = () => {
    setHelp(false);

    try {
      window.localStorage.setItem(helpKey, "1");
    } catch {
      // Without storage the help opens again next time.
    }
  };
  const add = () => {
    setBusy(true);
    setError(null);
    onAdd(checked?.participants ?? people, sendNow).then(onClose, (caught: unknown) => {
      setError(caught instanceof ApiError && caught.problem.code === "email-not-set-up" ? t("sheetNoEmail") : t("failed"));
      setBusy(false);
    });
  };
  const count = checked?.participants.length ?? people.length;
  const skipped = checked === null ? 0 : checked.alreadyInvited + checked.unsubscribed + checked.duplicates + (checked.tokensTaken ?? 0) + (checked.missingNames ?? 0);
  const filled = rows.filter((row) => !isEmpty(row)).length;
  const skippedAt = checked === null ? [] : skippedRows(rows, checked.participants);
  // Typed people are not thrown away without a question (AWK-99).
  const close = () => (filled > 0 ? setAsking(true) : onClose());

  return (
    <>
    <Dialog
      title={t("sheetTitle")}
      onClose={close}
      closeLabel={t("close")}
      wide
      className="add-people"
      head={
        <>
          <span className="participants__grow" />
          <button type="button" className="participants__button" onClick={onImportFile}>
            {t("sheetImport")}
          </button>
          <button type="button" className="participants__button" aria-expanded={help} onClick={() => (help ? closeHelp() : setHelp(true))}>
            ? {t("helpTitle")}
          </button>
        </>
      }
      footer={
        <>
          <p className="add-people__summary" aria-live="polite">
            <b className="add-people__ready">{t("sheetReady", { count })}</b>
            {skipped > 0 &&
              ` · ${
                skippedAt.length === 0
                  ? t("sheetSkipped", { count: skipped })
                  : t(skippedAt.length === 1 ? "sheetSkippedOne" : "sheetSkippedMany", { count: skipped, rows: skippedAt.map((index) => index + 1).join(", ") })
              }`}
            {wrong.length > 0 && <span className="add-people__wrong"> · {wrong.map(({ index, found }) => t("sheetRowProblems", { row: index + 1, problems: Object.values(found).map((key) => t(key!)).join(" ") })).join(" · ")}</span>}
            {typingFilled && ` · ${t("sheetTyping", { row: typing! + 1 })}`}
            {filled === 0 && ` · ${t("sheetStart")}`}
          </p>
          <span className="add-people__actions">
          <label className="add-people__send">
            <input type="radio" name="add-people-send" checked={sendNow} onChange={() => setSendNow(true)} /> {t("sendNow")}
          </label>
          <label className="add-people__send">
            <input type="radio" name="add-people-send" checked={!sendNow} onChange={() => setSendNow(false)} /> {t("sendLater")}
          </label>
          <button type="button" className="participants__button" onClick={close}>
            {t("cancel")}
          </button>
          <button type="button" className="participants__button participants__button--primary" disabled={busy || count === 0} onClick={add}>
            {count === 1 ? t("sheetAddOne") : t("sheetAdd", { count })}
          </button>
          </span>
        </>
      }
    >
      <div className={`add-people__body${help ? " add-people__body--help" : ""}`}>
        <div className="add-people__scroll">
          <table ref={table} className="add-people__table">
            <thead>
              <tr>
                <th scope="col">
                  <span className="look-visually-hidden">{t("sheetRow")}</span>
                </th>
                {sheetColumns.map((column) => (
                  <th key={column} scope="col" data-column={column}>
                    {t(labels[column])}
                    {needed.has(column) && (
                      <b className="add-people__needed" aria-hidden="true">
                        {" "}
                        *
                      </b>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index} data-skipped={skippedAt.includes(index) ? "" : undefined} onFocus={() => setTyping(index)} onBlur={() => setTyping(null)}>
                  <th scope="row" className="add-people__number" title={skippedAt.includes(index) ? t("sheetRowSkipped") : undefined}>
                    {index + 1}
                    {skippedAt.includes(index) && <span className="look-visually-hidden"> {t("sheetRowSkipped")}</span>}
                  </th>
                  {sheetColumns.map((column) => {
                    const problem = problems[index]![column];
                    const name = `${t(labels[column])}, ${t("sheetRow")} ${index + 1}`;

                    return (
                      <td key={column} data-column={column} data-bad={problem === undefined ? undefined : ""}>
                        {column === "language" ? (
                          <select
                            data-cell={`${index}-${column}`}
                            aria-label={name}
                            aria-invalid={problem !== undefined || undefined}
                            title={problem === undefined ? undefined : t(problem)}
                            value={row.language}
                            onChange={(event) => set(index, column, event.target.value)}
                            onPaste={paste(index, column)}
                          >
                            <option value="">{t("languageNone")}</option>
                            <option value="de">Deutsch</option>
                            <option value="en">English</option>
                            {problem !== undefined && <option value={row.language}>{row.language}</option>}
                          </select>
                        ) : (
                          <input
                            data-cell={`${index}-${column}`}
                            aria-label={name}
                            aria-invalid={problem !== undefined || undefined}
                            title={problem === undefined ? undefined : t(problem)}
                            value={row[column]}
                            placeholder={column === "token" && !isEmpty(row) ? t("sheetTokenEmpty") : undefined}
                            onChange={(event) => set(index, column, event.target.value)}
                            onPaste={paste(index, column)}
                            onKeyDown={keys(index, column)}
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {help && <AddPeopleHelp t={t} onClose={closeHelp} />}
      </div>
      {error !== null && (
        <p className="designer-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
    {asking && (
      <ConfirmDialog
        title={t("discardTitle")}
        text={filled === 1 ? t("discardOne") : t("discardMany", { count: filled })}
        confirm={t("discard")}
        cancel={t("keepEditing")}
        onConfirm={() => {
          // The question goes first, so the focus goes back to what opened the sheet.
          flushSync(() => setAsking(false));
          onClose();
        }}
        onCancel={() => setAsking(false)}
      />
    )}
    </>
  );
}

/** How to add people (W60): the ways, what is needed, the link token, and what comes later. */
export function AddPeopleHelp({ t, onClose }: { t: T; onClose?: () => void }) {
  return (
    <aside className="add-people__help" aria-label={t("helpTitle")}>
      <div className="add-people__help-head">
        <h3>{t("helpTitle")}</h3>
        {onClose !== undefined && (
          <button type="button" className="add-people__help-close" aria-label={t("helpClose")} onClick={onClose}>
            ×
          </button>
        )}
      </div>
      <ol>
        <li>
          <b>{t("helpTypeTitle")}</b> {t("helpType")}
        </li>
        <li>
          <b>{t("helpPasteTitle")}</b> {t("helpPaste")}
        </li>
        <li>
          <b>{t("helpFileTitle")}</b> {t("helpFile")}
        </li>
        <li>
          <b>{t("helpApiTitle")}</b> {t("helpApi")} <code>POST /api/v1/surveys/{"{id}"}/participants</code>
        </li>
      </ol>
      <h4>{t("helpNeededTitle")}</h4>
      <p>{t("helpNeeded")}</p>
      <h4>{t("helpTokenTitle")}</h4>
      <p>{t("helpToken")}</p>
      <h4>{t("helpLaterTitle")}</h4>
      <p>{t("helpLater")}</p>
    </aside>
  );
}

// SPDX-License-Identifier: AGPL-3.0-only
import "../admin/admin.css";
import "./partners.css";
import { ApiError, type CreatedCustomer, type CustomerRow, type CustomersOverview, type NewCustomer, type PartnerClient, type SurveyTemplate } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { Checkbox, ComboBox, DataGrid, dataGridTexts, Dialog, DialogActions, Field, type DataGridColumn } from "@askwerk/ui";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { initialsOf } from "../account/ProfileMenu";
import { PageBar } from "../shell/PageBar";
import { partnersMessages, type PartnersMessageKey } from "./messages";

type T = (key: PartnersMessageKey, values?: Record<string, string | number>) => string;

/** What the partner's library offers a new customer, for the dialog's notes (W52 section 3). */
export type PartnerLibrarySize = { readonly kits: number; readonly themes: number; readonly defaultTheme: string | null };

const roles = ["owner", "admin", "editor", "analyst", "viewer"] as const;
const roleKeys: Record<(typeof roles)[number], PartnersMessageKey> = { owner: "roleOwner", admin: "roleAdmin", editor: "roleEditor", analyst: "roleAnalyst", viewer: "roleViewer" };
const fieldCode = (error: unknown, field: string) => (error instanceof ApiError ? error.problem.errors?.[field]?.[0] : undefined);
const dayMs = 86_400_000;

/** The partner's kits a new customer gets: only those offered to customers (AWK-100). */
export function offeredKits(kits: readonly Pick<SurveyTemplate, "scope" | "offered">[]): number {
  return kits.filter((kit) => kit.scope === "organisation" && kit.offered === true).length;
}

/** A short name made from a name, as the server suggests it: umlauts spelled out, accents dropped, words joined by hyphens. */
export function suggestSlug(name: string): string {
  const spelled = name.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
  const plain = spelled.normalize("NFD").replace(/\p{Mn}/gu, "");

  return plain.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
}

export type CustomersPageProps = {
  client: Pick<PartnerClient, "customers" | "createCustomer">;
  locale: Locale;
  /** The partner's name, for the lead. */
  partner: string;
  /** Opens a customer: switches into it. */
  onOpen: (customerId: string) => void;
  /** After a customer was made: the organisation menu reads it again. */
  onCreated?: (created: CreatedCustomer, name: string) => void;
  /** What the library holds, for the New customer dialog. */
  library?: () => Promise<PartnerLibrarySize>;
  /** Opens with the New customer dialog (from the menu's "+ New customer"). */
  startNew?: boolean;
  /** A customer just made, to say so after the menu was read again. */
  justCreated?: { readonly name: string; readonly answer: CreatedCustomer } | null;
  now?: () => Date;
};

/**
 * All customers (W52 section 2, AWK-85): the organisations a partner supports, four tiles and one row of counts per
 * customer. A row opens that customer. Only counts cross from the customers; answers stay in each organisation.
 */
export function CustomersPage({ client, locale, partner, onOpen, onCreated, library, startNew = false, justCreated = null, now = () => new Date() }: CustomersPageProps) {
  const t: T = useMemo(() => createTranslator(partnersMessages, locale), [locale]);
  const [overview, setOverview] = useState<CustomersOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(startNew);
  // New customer from the organisation menu while All customers is already open (W53: the team lands here).
  useEffect(() => {
    if (startNew) {
      setCreating(true);
    }
  }, [startNew]);
  const [created, setCreated] = useState(justCreated);
  const number = useMemo(() => new Intl.NumberFormat(locale === "de" ? "de-DE" : "en-GB"), [locale]);
  const load = useCallback(() => {
    setFailed(false);
    client.customers().then(setOverview, () => setFailed(true));
  }, [client]);

  useEffect(load, [load]);

  const columns: DataGridColumn<CustomerRow>[] = [
    {
      key: "customer",
      header: t("colCustomer"),
      phone: "title",
      cell: (row) => (
        <span className="customers__who" data-help="customer-row">
          <span className="customers__mark" aria-hidden="true">
            {initialsOf(row.name)}
          </span>
          <span>
            <b>{row.name}</b>
            <small className="customers__slug">{row.slug}</small>
          </span>
        </span>
      ),
    },
    { key: "open", header: t("colSurveysOpen"), align: "end", cell: (row) => number.format(Number(row.surveysOpen)) },
    { key: "responses", header: t("colResponses"), align: "end", cell: (row) => number.format(Number(row.responsesThisMonth)) },
    { key: "closing", header: t("colNextClosing"), cell: (row) => <NextClosing t={t} locale={locale} at={row.nextClosing ?? null} now={now()} /> },
    { key: "people", header: t("colPeople"), align: "end", cell: (row) => (Number(row.people) === 0 ? t("none") : number.format(Number(row.people))) },
    { key: "activity", header: t("colLastActivity"), cell: (row) => lastActivity(t, locale, row.lastActivity ?? null, now()) },
  ];

  return (
    <main className="admin admin--wide customers" lang={locale}>
      <PageBar
        path={[{ label: partner }]}
        title={t("allCustomers")}
        actions={
          overview?.canCreate === true && (
            <button type="button" className="admin__button admin__button--primary" data-help="new-customer" onClick={() => setCreating(true)}>
              {t("newCustomer")}
            </button>
          )
        }
      />
      <p className="admin__lead">{t("lead", { partner })}</p>
      {created !== null && (
        <p className="admin__done" role="status">
          {created.answer.invitationLink == null ? t("created", { name: created.name }) : created.answer.invitationSent ? t("createdSent", { name: created.name }) : t("createdInvited", { name: created.name })}
          {created.answer.invitationLink != null && !created.answer.invitationSent && <code className="admin__link">{created.answer.invitationLink}</code>}
        </p>
      )}
      {overview !== null && (
        <dl className="customers__tiles" data-help="customer-tiles">
          {(
            [
              ["tileCustomers", Number(overview.totals.customers)],
              ["tileSurveysOpen", Number(overview.totals.surveysOpen)],
              ["tileResponses", Number(overview.totals.responsesThisMonth)],
              ["tileClosing", Number(overview.totals.closeThisWeek)],
            ] as [PartnersMessageKey, number][]
          ).map(([key, value]) => (
            <div key={key}>
              <dd>{number.format(value)}</dd>
              <dt>{t(key)}</dt>
            </div>
          ))}
        </dl>
      )}
      <DataGrid
        label={t("allCustomers")}
        columns={columns}
        rows={overview?.customers ?? null}
        rowKey={(row) => row.id}
        onOpen={(row) => onOpen(row.id)}
        empty={<p className="customers__empty">{t("empty")}</p>}
        error={failed}
        onRetry={load}
        texts={dataGridTexts(locale === "de" ? "de" : "en")}
      />
      <p className="customers__note" data-help="customers-note">{t("footnote")}</p>
      {creating && (
        <NewCustomerDialog
          t={t}
          {...(library !== undefined && { library })}
          onCancel={() => setCreating(false)}
          onCreate={(customer) =>
            client.createCustomer(customer).then((answer) => {
              setCreating(false);
              setCreated({ name: customer.name, answer });
              load();
              onCreated?.(answer, customer.name);
            })
          }
        />
      )}
    </main>
  );
}

/** The next closing date; within 7 days an amber chip with the weekday (W52). */
function NextClosing({ t, locale, at, now }: { t: T; locale: Locale; at: string | null; now: Date }) {
  if (at === null) {
    return <>{t("none")}</>;
  }

  const date = new Date(at);
  const soon = date.getTime() - now.getTime() <= 7 * dayMs;
  const format = new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-GB", soon ? { weekday: "short", day: "numeric", month: "short" } : { day: "numeric", month: "short" });

  return soon ? <span className="customers__chip">{format.format(date)}</span> : <>{format.format(date)}</>;
}

/** When the customer was last active: today with the time, yesterday, else the day (W52). */
function lastActivity(t: T, locale: Locale, at: string | null, now: Date): string {
  if (at === null) {
    return t("none");
  }

  const date = new Date(at);
  const tag = locale === "de" ? "de-DE" : "en-GB";
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  if (date.getTime() >= startOfToday) {
    return t("today", { time: new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit" }).format(date) });
  }

  if (date.getTime() >= startOfToday - dayMs) {
    return t("yesterday");
  }

  return new Intl.DateTimeFormat(tag, { day: "numeric", month: "short" }).format(date);
}

/**
 * New customer, in one step (W52 section 3): name and short name, what it starts with from the partner's library, and
 * optionally one of its people to invite. The organisation is made with the team's access in place.
 */
export function NewCustomerDialog({ t, library, onCancel, onCreate }: { t: T; library?: () => Promise<PartnerLibrarySize>; onCancel: () => void; onCreate: (customer: NewCustomer) => Promise<void> }) {
  const id = useId();
  const [name, setName] = useState("");
  // The short name follows the name while typing (AWK-100), until it is changed by hand.
  const [typedSlug, setSlug] = useState<string | null>(null);
  const [kits, setKits] = useState(true);
  const [themes, setThemes] = useState(true);
  const [messages, setMessages] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<(typeof roles)[number]>("editor");
  const [busy, setBusy] = useState(false);
  const [size, setSize] = useState<PartnerLibrarySize | null>(null);
  const [errors, setErrors] = useState<{ name?: string; slug?: string; email?: string; other?: string }>({});
  const suggested = suggestSlug(name);
  const slug = typedSlug ?? suggested;

  useEffect(() => {
    library?.().then(setSize, () => undefined);
    // Read once when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Dialog title={t("dialogTitle")} onClose={onCancel}>
      <form
        className="admin__form customers__form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setErrors({});
          setBusy(true);
          onCreate({ name: name.trim(), slug: slug.trim() === "" ? suggested : slug.trim(), kits, themes, messages, inviteEmail: email.trim() === "" ? null : email.trim(), inviteRole: role }).catch((error: unknown) => {
            const slugCode = fieldCode(error, "slug");
            const known = fieldCode(error, "name") ?? slugCode ?? fieldCode(error, "inviteEmail");
            setBusy(false);
            setErrors({
              ...(fieldCode(error, "name") !== undefined && { name: t("nameRequired") }),
              ...(slugCode !== undefined && { slug: slugCode === "slug-taken" ? t("slugTaken") : t("slugInvalid") }),
              ...(fieldCode(error, "inviteEmail") !== undefined && { email: t("emailInvalid") }),
              ...(known === undefined && { other: t("createFailed") }),
            });
          });
        }}
      >
        <Field label={t("name")} {...(errors.name !== undefined && { error: errors.name })}>
          <input id={`${id}-name`} className="admin__input" maxLength={200} autoFocus value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label={t("shortName")} {...(errors.slug !== undefined && { error: errors.slug })}>
          <input className="admin__input admin__mono" maxLength={40} value={slug} onChange={(event) => setSlug(event.target.value)} />
        </Field>
        <fieldset className="customers__start">
          <legend className="customers__legend">{t("startWith")}</legend>
          <Checkbox label={t("ourKits")} checked={kits} onChange={setKits} {...(size !== null && { hint: size.kits === 1 ? t("ourKitsCountOne") : t("ourKitsCount", { count: size.kits }) })} />
          <Checkbox
            label={t("ourThemes")}
            checked={themes}
            onChange={setThemes}
            {...(size !== null && { hint: size.defaultTheme === null ? t("ourThemesCountPlain", { count: size.themes }) : size.themes === 1 ? t("ourThemesCountOne", { theme: size.defaultTheme }) : t("ourThemesCount", { count: size.themes, theme: size.defaultTheme }) })}
          />
          <Checkbox label={t("ourMessages")} checked={messages} onChange={setMessages} />
        </fieldset>
        <span id={`${id}-invite`} className="customers__legend">
          {t("invite")}
        </span>
        <div className="customers__invite">
          <input className="admin__input" type="email" aria-label={t("inviteEmail")} aria-describedby={`${id}-invite`} {...(errors.email !== undefined && { "aria-invalid": true })} value={email} onChange={(event) => setEmail(event.target.value)} />
          <span id={`${id}-role`} className="customers__hidden">
            {t("inviteRole")}
          </span>
          <ComboBox labelledBy={`${id}-role`} options={roles.map((each) => ({ value: each, label: t(roleKeys[each]) }))} value={role} onChange={(value) => setRole(value as (typeof roles)[number])} texts={{ choose: t("inviteRole") }} />
        </div>
        {errors.email !== undefined && (
          <p className="admin__problem" role="alert">
            {errors.email}
          </p>
        )}
        {errors.other !== undefined && (
          <p className="admin__problem" role="alert">
            {errors.other}
          </p>
        )}
        <DialogActions>
          <button type="button" className="admin__button" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button type="submit" className="admin__button admin__button--primary" disabled={busy || name.trim() === ""}>
            {t("create")}
          </button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

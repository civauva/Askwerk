// SPDX-License-Identifier: AGPL-3.0-only
import "./admin.css";
import { ApiError, organisationLogoUrl, type CreatedOrganisation, type InstallationAdministrator, type InstallationClient, type InstallationInfo, type InstallationOrganisations, type MembersClient, type OrganisationClient, type OrganisationDetails, type RemovalCounts, type RetentionPreview, keepResponsesChoices } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { ComboBox, ConfirmDialog, DataGrid, dataGridTexts, Dialog, DialogActions, Field, RowTools, Switch, type DataGridColumn, type RowTool } from "@askwerk/ui";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { adminMessages, type AdminMessageKey } from "./messages";
import { PageBar } from "../shell/PageBar";
import { suggestSlug } from "../partners/CustomersPage";
import { initialsOf } from "../account/ProfileMenu";
import { LoadFailed, useFailure } from "../shell/failure";

type T = (key: AdminMessageKey, values?: Record<string, string | number>) => string;
const useT = (locale: Locale): T => useMemo(() => createTranslator(adminMessages, locale), [locale]);
const day = (locale: Locale, at: string) => new Intl.DateTimeFormat(locale === "de" ? "de" : "en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(at));
const fieldCode = (error: unknown, field: string) => (error instanceof ApiError ? error.problem.errors?.[field]?.[0] : undefined);

/** A list that could not load (W71): what, why and the reference in its place, and Try again. */
export function ListFailed({ title, caught, locale, onRetry }: { title: string; caught: unknown; locale: Locale; onRetry: () => void }) {
  return (
    <div className="admin__failed">
      <LoadFailed title={title} caught={caught} locale={locale} />
      <button type="button" className="admin__button" onClick={onRetry}>
        {dataGridTexts(locale === "de" ? "de" : "en").retry}
      </button>
    </div>
  );
}

/**
 * Administration → Organisation (AWK-38, W29): the organisation's name and short name, its time zone, and for owners
 * transferring ownership and deleting it.
 */
/**
 * The organisation's logo (AWK-102): shown beside its name in the sidebar, and the logo of its surveys, emails and PDFs
 * whose theme has none. Owners and admins upload, replace and remove it; everyone else sees it.
 */
/** Keep responses (W65, AWK-113): owners choose a period; a shorter one first says what goes tonight. */
function PrivacySection({ t, details, client, onChanged }: { t: T; details: OrganisationDetails; client: Pick<OrganisationClient, "previewRetention" | "setRetention">; onChanged: () => void }) {
  const id = useId();
  const { fail, done } = useFailure();
  const [asking, setAsking] = useState<{ months: number; preview: RetentionPreview } | null>(null);
  const current = details.keepResponsesMonths == null ? null : Number(details.keepResponsesMonths);
  const label = (months: number | null) => (months === null ? t("keepAlways") : t(`keep${months}` as AdminMessageKey));
  const options = [{ value: "", label: t("keepAlways") }, ...keepResponsesChoices.map((months) => ({ value: String(months), label: label(months) }))];
  const save = (months: number | null) => {
    setAsking(null);
    client.setRetention(months).then(
      () => (done(t("retentionSaved")), onChanged()),
      (caught: unknown) => fail(t("retentionNotSaved"), caught),
    );
  };
  const choose = (value: string) => {
    const months = value === "" ? null : Number(value);

    if (months === current) {
      return;
    }

    // Longer than before, or always: nothing goes that would not have gone anyway.
    if (months === null || (current !== null && months > current)) {
      save(months);

      return;
    }

    client.previewRetention(months).then(
      (preview) => (Number(preview.responses) > 0 ? setAsking({ months, preview }) : save(months)),
      (caught: unknown) => fail(t("retentionNotSaved"), caught),
    );
  };

  return (
    <section className="admin__section" aria-labelledby={`${id}-privacy`} data-help="organisation-privacy">
      <div>
        <h2 id={`${id}-privacy`}>{t("privacy")}</h2>
        <p>{t("privacyText")}</p>
      </div>
      <div className="admin__form">
        {details.role === "owner" ? (
          <div className="admin__row admin__keep">
            <b id={`${id}-keep`}>{t("keepResponses")}</b>
            <ComboBox labelledBy={`${id}-keep`} options={options} value={asking === null ? (current === null ? "" : String(current)) : String(asking.months)} onChange={choose} texts={{ choose: t("keepResponses") }} />
          </div>
        ) : (
          <p className="admin__value">
            <b id={`${id}-keep`}>{t("keepResponses")}</b> {label(current)}
          </p>
        )}
        {asking !== null && (
          <div className="admin__ask" role="group" aria-labelledby={`${id}-ask`}>
            <b id={`${id}-ask`}>{Number(asking.preview.responses) === 1 ? t("retentionAskOne") : t("retentionAsk", { count: asking.preview.responses })}</b>
            <p>
              {t(Number(asking.preview.files) > 0 ? "retentionAskText" : "retentionAskTextNoFiles", {
                surveys: Number(asking.preview.surveys) === 1 ? t("oneSurvey") : t("manySurveys", { count: asking.preview.surveys }),
                period: label(asking.months),
                files: asking.preview.files,
              })}
            </p>
            <div className="admin__row">
              <button type="button" className="admin__button admin__button--danger" onClick={() => save(asking.months)}>
                {t("retentionConfirm", { period: label(asking.months) })}
              </button>
              <button type="button" className="admin__button" onClick={() => setAsking(null)}>
                {t("cancel")}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function LogoSection({ t, details, manager, client, onChanged }: { t: T; details: OrganisationDetails; manager: boolean; client: Pick<OrganisationClient, "uploadLogo" | "removeLogo">; onChanged: () => void }) {
  const id = useId();
  const { fail } = useFailure();
  // What is wrong with the chosen file stays here; anything else says why in a toast (W71).
  const [problem, setProblem] = useState<"logoTooLarge" | "logoNotImage" | null>(null);
  const [busy, setBusy] = useState(false);
  const logo = details.logo ?? null;
  const upload = (file: File | undefined) => {
    if (file === undefined) {
      return;
    }

    setProblem(null);
    setBusy(true);
    client.uploadLogo(file).then(
      () => (setBusy(false), onChanged()),
      (error: unknown) => {
        const code = fieldCode(error, "file");
        setBusy(false);
        code === "file-too-large" ? setProblem("logoTooLarge") : code === "file-type-not-allowed" ? setProblem("logoNotImage") : fail(t("logoNotUploaded"), error);
      },
    );
  };

  return (
    <section className="admin__section" aria-labelledby={`${id}-logo`} data-help="organisation-logo">
      <div>
        <h2 id={`${id}-logo`}>{t("logo")}</h2>
        <p>{t("logoText")}</p>
      </div>
      <div className="admin__form">
        <div className="admin__logo">
          <div className={logo === null ? "admin__logo-well admin__logo-well--empty" : "admin__logo-well"}>{logo === null ? t("noLogo") : <img src={organisationLogoUrl(details.id, logo)} alt={t("logoOf", { name: details.name })} />}</div>
          {manager && (
            <div className="admin__row">
              <label className="admin__button admin__file" aria-busy={busy}>
                <input type="file" accept="image/png,image/jpeg,image/webp" className="admin__file-input" aria-describedby={`${id}-logo-hint`} onChange={(event) => (upload(event.target.files?.[0]), (event.target.value = ""))} />
                {t(logo === null ? "uploadLogo" : "replaceLogo")}
              </label>
              {logo !== null && (
                <button type="button" className="admin__plain-link" onClick={() => void client.removeLogo().then(onChanged, (caught: unknown) => fail(t("logoNotRemoved"), caught))}>
                  {t("removeLogo")}
                </button>
              )}
            </div>
          )}
        </div>
        {problem !== null && (
          <p className="admin__problem" role="alert">
            {t(problem)}
          </p>
        )}
        {manager && (
          <p className="admin__hint" id={`${id}-logo-hint`}>
            {t("logoHint")}
          </p>
        )}
      </div>
    </section>
  );
}

export function OrganisationPage({
  client,
  members,
  locale,
  onDeleted,
  onContactsChanged = () => undefined,
  onRenamed = () => undefined,
}: {
  client: OrganisationClient;
  members: Pick<MembersClient, "list">;
  locale: Locale;
  onDeleted: () => void;
  /** Contacts were switched on or off (W59): the menu follows. */
  onContactsChanged?: () => void;
  /** The name was saved: the sidebar follows. */
  onRenamed?: () => void;
}) {
  const t = useT(locale);
  const id = useId();
  const { fail, done } = useFailure();
  const [details, setDetails] = useState<OrganisationDetails | null>(null);
  const [failed, setFailed] = useState<{ caught: unknown } | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [errors, setErrors] = useState<{ name?: string; slug?: string }>({});
  const [dialog, setDialog] = useState<"transfer" | "delete" | null>(null);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [newOwner, setNewOwner] = useState("");

  const load = useCallback(() => {
    client.get().then(
      (loaded) => {
        setDetails(loaded);
        setName(loaded.name);
        setSlug(loaded.slug);
      },
      (caught: unknown) => setFailed({ caught }),
    );
  }, [client]);

  useEffect(load, [load]);

  if (details === null) {
    return <main className="admin" aria-busy={failed === null}>{failed !== null && <LoadFailed title={t("organisationNotLoaded")} caught={failed.caught} locale={locale} />}</main>;
  }

  const manager = details.role === "owner" || details.role === "admin";
  const save = () => {
    setErrors({});
    client.change(name.trim(), slug.trim()).then(
      () => (done(t("organisationSaved")), load(), onRenamed()),
      (error: unknown) => {
        const nameCode = fieldCode(error, "name");
        const slugCode = fieldCode(error, "slug");
        setErrors({
          ...(nameCode !== undefined && { name: t("nameRequired") }),
          ...(slugCode !== undefined && { slug: slugCode === "slug-taken" ? t("slugTaken") : t("slugInvalid") }),
        });

        // Not about a field: says why in a toast (W71).
        nameCode === undefined && slugCode === undefined && fail(t("organisationNotSaved"), error);
      },
    );
  };

  return (
    <main className="admin" lang={locale}>
      <PageBar path={[{ place: "administration" }]} title={t("organisation")} />
      <p className="admin__lead">{t("organisationLead", { name: details.name, date: day(locale, details.createdAt), members: details.members === 1 ? t("oneMember") : t("manyMembers", { count: details.members }), surveys: details.surveys === 1 ? t("oneSurvey") : t("manySurveys", { count: details.surveys }) })}</p>

      <section className="admin__section" aria-labelledby={`${id}-name`}>
        <div>
          <h2 id={`${id}-name`}>{t("nameAndMark")}</h2>
          <p>{t("nameAndMarkText")}</p>
        </div>
        <div className="admin__form">
          <Field label={t("name")} {...(errors.name !== undefined && { error: errors.name })}>
            <input className="admin__input" data-help="organisation-name" maxLength={200} value={name} readOnly={!manager} onChange={(event) => setName(event.target.value)} />
          </Field>
        </div>
      </section>
      <section className="admin__section" aria-labelledby={`${id}-address`}>
        <div>
          <h2 id={`${id}-address`}>{t("address")}</h2>
          <p>{t("addressText")}</p>
        </div>
        <div className="admin__form">
          <Field label={t("shortName")} {...(errors.slug !== undefined && { error: errors.slug })}>
            <input className="admin__input admin__mono" data-help="organisation-short-name" maxLength={40} value={slug} readOnly={!manager} onChange={(event) => setSlug(event.target.value)} />
          </Field>
          {manager && (
            <div className="admin__row">
              <button type="button" className="admin__button admin__button--primary" disabled={name.trim() === details.name && slug.trim() === details.slug} onClick={save}>
                {t("save")}
              </button>
            </div>
          )}
        </div>
      </section>
      <LogoSection t={t} details={details} manager={manager} client={client} onChanged={() => (load(), onRenamed())} />
      <section className="admin__section" aria-labelledby={`${id}-zone`} data-help="organisation-time-zone">
        <div>
          <h2 id={`${id}-zone`}>{t("defaults")}</h2>
          <p>{t("defaultsText")}</p>
        </div>
        <div className="admin__form">
          <p className="admin__value admin__mono">{details.timeZone}</p>
        </div>
      </section>
      <section className="admin__section" aria-labelledby={`${id}-contacts`}>
        <div>
          <h2 id={`${id}-contacts`}>{t("contacts")}</h2>
          <p>{t("contactsText")}</p>
        </div>
        <div className="admin__form">
          <label className="admin__checkbox" data-help="organisation-contacts">
            <input
              type="checkbox"
              checked={details.contactsOn !== false}
              disabled={!manager || details.contactsSetBy != null}
              onChange={(event) => {
                const on = event.target.checked;
                setDetails({ ...details, contactsOn: on });
                void client.setContacts(on).then(onContactsChanged, (caught: unknown) => (setDetails(details), fail(t("contactsNotChanged"), caught)));
              }}
            />
            <span>
              <b>{t("contactsOn")}</b>
              {details.contactsSetBy != null && <span className="admin__pill">{t("contactsSetBy", { partner: details.contactsSetBy })}</span>}
              <small>{details.contactsSetBy != null ? t("contactsPartnerDecides") : details.isPartner === true ? t("contactsForCustomers") : t("contactsOffText")}</small>
            </span>
          </label>
        </div>
      </section>
      <PrivacySection t={t} details={details} client={client} onChanged={load} />
      {details.role === "owner" && (
        <section className="admin__section" aria-labelledby={`${id}-owner`} data-help="organisation-ownership">
          <div>
            <h2 id={`${id}-owner`}>{t("ownership")}</h2>
            <p>{t("ownershipText")}</p>
          </div>
          <div className="admin__form">
            <div className="admin__danger">
              <div>
                <b>{t("transfer")}</b>
                <p>{t("transferText")}</p>
              </div>
              <button
                type="button"
                className="admin__button"
                data-help="organisation-transfer"
                onClick={() => {
                  setDialog("transfer");
                  members.list().then((list) => setPeople(list.members.filter((member) => !member.you).map((member) => ({ id: member.id, name: member.name }))), (caught: unknown) => (setPeople([]), fail(t("membersNotLoaded"), caught)));
                }}
              >
                {t("transferButton")}
              </button>
            </div>
            <div className="admin__danger admin__danger--red">
              <div>
                <b>{t("deleteOrganisation")}</b>
                <p>{t("deleteText")}</p>
              </div>
              <button type="button" className="admin__button admin__button--red" data-help="organisation-delete" onClick={() => setDialog("delete")}>
                {t("deleteButton")}
              </button>
            </div>
          </div>
        </section>
      )}
      {dialog === "transfer" && (
        <Dialog title={t("transfer")} onClose={() => setDialog(null)}>
          <span className="admin__label" id={`${id}-to`}>
            {t("transferTo")}
          </span>
          <ComboBox id={`${id}-owner`} labelledBy={`${id}-to`} options={people.map((person) => ({ value: person.id, label: person.name }))} value={newOwner} onChange={setNewOwner} texts={{ choose: t("transferTo") }} />
          <DialogActions>
            <button type="button" className="admin__button" onClick={() => setDialog(null)}>
              {t("cancel")}
            </button>
            <button type="button" className="admin__button admin__button--primary" disabled={newOwner === ""} onClick={() => void client.transfer(newOwner).then(() => (setDialog(null), load()), (caught: unknown) => fail(t("transferNotDone"), caught))}>
              {t("transferConfirm")}
            </button>
          </DialogActions>
        </Dialog>
      )}
      {dialog === "delete" && (
        <ConfirmDialog title={t("deleteOrganisation")} text={t("deleteAsk", { name: details.name })} confirm={t("deleteConfirm")} cancel={t("cancel")} onCancel={() => setDialog(null)} onConfirm={() => void client.remove().then(onDeleted, (caught: unknown) => (setDialog(null), fail(t("organisationNotDeleted"), caught)))} />
      )}
    </main>
  );
}

/** Administration → This Askwerk → Organisations (AWK-38, W29): every organisation, create, suspend, resume, delete. */
/** Whole days until a deleted organisation's data is removed, at least 0. */
const daysUntil = (at: string) => Math.max(0, Math.ceil((new Date(at).getTime() - Date.now()) / 86_400_000));

export function OrganisationsPage({ client, locale, startNew = false }: { client: Pick<InstallationClient, "organisations" | "createOrganisation" | "suspend" | "resume" | "deleteOrganisation" | "restore" | "removal" | "removeData" | "markPartner" | "supportedBy">; locale: Locale; startNew?: boolean }) {
  const t = useT(locale);
  const id = useId();
  const { fail, done } = useFailure();
  const [list, setList] = useState<InstallationOrganisations | null>(null);
  const [failed, setFailed] = useState<{ caught: unknown } | null>(null);
  const [creating, setCreating] = useState(startNew);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [created, setCreated] = useState<{ name: string; answer: CreatedOrganisation } | null>(null);
  const [purging, setPurging] = useState<{ id: string; name: string; slug: string } | null>(null);
  const load = useCallback(() => {
    client.organisations().then(
      (loaded) => (setList(loaded), setFailed(null)),
      (caught: unknown) => setFailed({ caught }),
    );
  }, [client]);
  const after = (work: Promise<unknown>, title: AdminMessageKey) => void work.then(load, (caught: unknown) => fail(t(title), caught));

  useEffect(load, [load]);

  type Row = InstallationOrganisations["items"][number];
  // Partners (W52, AWK-85): who is one, and which partner supports each other organisation.
  const partners = (list?.items ?? []).filter((item) => item.isPartner === true && item.status !== "deleted");
  const partnerChange = (work: Promise<void>) => work.then(load, (error: unknown) => fail(t("partnerNotChanged"), error, { reasons: { "has-customers": t("partnerHasCustomers") } }));
  const columns: DataGridColumn<Row>[] = [
    {
      key: "name",
      header: t("colOrganisation"),
      phone: "title",
      cell: (row) => (
        <span className="admin__org">
          <span className="admin__mark" aria-hidden="true">
            {/* The same initials as the sidebar's organisation menu (AWK-100). */}
            {initialsOf(row.name)}
          </span>
          {/* The short name under the name, not a column of its own, so the table fits beside the sidebar (AWK-100). */}
          <span className="admin__org-name">
            <b>{row.name}</b>
            <span className="admin__mono admin__muted">{row.slug}</span>
          </span>
        </span>
      ),
    },
    { key: "owner", header: t("colOwner"), cell: (row) => row.owner ?? <span className="admin__muted">{t("ownerPending")}</span> },
    { key: "members", header: t("colMembers"), align: "end", cell: (row) => row.members },
    { key: "surveys", header: t("colSurveys"), align: "end", cell: (row) => row.surveys },
    { key: "responses", header: t("colResponses"), align: "end", cell: (row) => row.responses.toLocaleString(locale === "de" ? "de" : "en-GB") },
    { key: "created", header: t("colCreated"), cell: (row) => new Intl.DateTimeFormat(locale === "de" ? "de" : "en-GB", { day: "numeric", month: "short" }).format(new Date(row.createdAt)) },
    {
      key: "partner",
      header: t("colPartner"),
      cell: (row) =>
        row.status === "deleted" ? null : (
          // The column says Partner; a label on every row read as a fact ("has customers") and widened the table (AWK-100).
          <Switch
            label={<span className="admin__hidden">{t("partnerOf", { name: row.name })}</span>}
            checked={row.isPartner === true}
            disabled={row.partnerId != null}
            onChange={(on) => void partnerChange(client.markPartner(row.id, on))}
          />
        ),
    },
    {
      key: "supportedBy",
      header: t("colSupportedBy"),
      cell: (row) =>
        row.isPartner === true ? (
          <span className="admin__muted">{Number(row.customers ?? 0) === 1 ? t("customerCountOne") : t("customerCount", { count: Number(row.customers ?? 0) })}</span>
        ) : row.status === "deleted" || partners.length === 0 ? (
          (row.partnerName ?? <span className="admin__muted">{t("noPartner")}</span>)
        ) : (
          <SupportedBy t={t} row={row} partners={partners} onChange={(partnerId) => void partnerChange(client.supportedBy(row.id, partnerId))} />
        ),
    },
    {
      key: "status",
      header: t("colStatus"),
      cell: (row) => (
        <>
          <span className={`admin__status admin__status--${row.status}`} data-help="organisations-status">{t(row.status)}</span>
          {row.status === "deleted" && row.removesAt != null && <span className="admin__countdown">{t("daysLeft", { days: daysUntil(row.removesAt) })}</span>}
        </>
      ),
    },
    {
      key: "actions",
      header: t("colActions"),
      align: "end",
      // One small toolbar (W42b B): icons with tooltips; destructive ones ask before they act.
      cell: (row) => {
        const tool = (icon: RowTool["icon"], label: string, run: () => void, danger = false): RowTool => ({ icon, label: label.replace("…", ""), name: `${label.replace("…", "")}: ${row.name}`, danger, onClick: run });

        return (
          <RowTools
            label={row.name}
            tools={
              row.status === "deleted"
                ? [tool("rotate-ccw", t("restore"), () => after(client.restore(row.id), "organisationNotRestored")), tool("trash-2", t("removeNow"), () => setPurging({ id: row.id, name: row.name, slug: row.slug }), true)]
                : [
                    row.status === "active" ? tool("circle-pause", t("suspend"), () => after(client.suspend(row.id), "organisationNotSuspended")) : tool("circle-play", t("resume"), () => after(client.resume(row.id), "organisationNotResumed")),
                    tool("trash-2", t("remove"), () => setRemoving({ id: row.id, name: row.name }), true),
                  ]
            }
          />
        );
      },
    },
  ];

  return (
    <main className="admin admin--wide" lang={locale}>
      <PageBar
        path={[{ place: "thisAskwerk" }]}
        title={t("organisations")}
        actions={
          <button type="button" className="admin__button admin__button--primary" data-help="organisations-new" onClick={() => setCreating(true)}>
            {t("newOrganisation")}
          </button>
        }
      />
      <p className="admin__lead">{t("organisationsLead")}</p>
      {created !== null && (
        <p className="admin__done" role="status">
          {created.answer.ownerJoined
            ? t("createdJoined", { name: created.name })
            : created.answer.invitationSent
              ? t("createdSent", { name: created.name })
              : t("createdInvited", { name: created.name })}
          {!created.answer.ownerJoined && !created.answer.invitationSent && created.answer.invitationLink !== null && <code className="admin__link">{created.answer.invitationLink}</code>}
        </p>
      )}
      {list !== null && (
        <dl className="admin__totals" data-help="organisations-totals">
          <div>
            <dt>{t("totalOrganisations")}</dt>
            <dd>{list.items.filter((item) => item.status !== "deleted").length}</dd>
          </div>
          <div>
            <dt>{t("totalMembers")}</dt>
            <dd>{list.members}</dd>
          </div>
          <div>
            <dt>{t("totalSurveys")}</dt>
            <dd>{list.surveys}</dd>
          </div>
          <div>
            <dt>{t("totalResponses")}</dt>
            <dd>{list.recentResponses.toLocaleString(locale === "de" ? "de" : "en-GB")}</dd>
          </div>
        </dl>
      )}
      {failed !== null && list === null ? (
        <ListFailed title={t("organisationsNotLoaded")} caught={failed.caught} locale={locale} onRetry={load} />
      ) : (
        <DataGrid label={t("organisations")} columns={columns} rows={list?.items ?? null} rowKey={(row) => row.id} empty={null} texts={dataGridTexts(locale === "de" ? "de" : "en")} />
      )}
      {creating && (
        <NewOrganisationDialog
          t={t}
          id={id}
          onCancel={() => setCreating(false)}
          onCreate={(name, slug, owner) =>
            client.createOrganisation(name, slug, owner).then((answer) => {
              setCreated({ name, answer });
              setCreating(false);
              load();
            })
          }
        />
      )}
      {removing !== null && (
        <ConfirmDialog
          title={t("remove").replace("…", "")}
          text={t("removeAsk", { name: removing.name })}
          confirm={t("remove").replace("…", "")}
          cancel={t("cancel")}
          onCancel={() => setRemoving(null)}
          onConfirm={() => void client.deleteOrganisation(removing.id).then(() => (setRemoving(null), load()), (caught: unknown) => (setRemoving(null), fail(t("organisationNotDeleted"), caught)))}
        />
      )}
      {purging !== null && (
        <RemoveDataDialog
          t={t}
          organisation={purging}
          locale={locale}
          counts={() => client.removal(purging.id)}
          onCancel={() => setPurging(null)}
          onRemove={() =>
            client.removeData(purging.id, purging.slug).then(() => {
              done(t("removedData", { name: purging.name }));
              setPurging(null);
              load();
            })
          }
        />
      )}
    </main>
  );
}

/** Which partner supports an organisation (W52): a choice of the partners, or none. */
function SupportedBy({ t, row, partners, onChange }: { t: T; row: InstallationOrganisations["items"][number]; partners: InstallationOrganisations["items"]; onChange: (partnerId: string | null) => void }) {
  const id = useId();
  const none = "none";

  return (
    <span className="admin__choice" data-help="organisations-supported-by">
      <span id={id} className="admin__hidden">
        {t("supportedByOf", { name: row.name })}
      </span>
      <ComboBox
        labelledBy={id}
        options={[{ value: none, label: t("noPartner") }, ...partners.filter((partner) => partner.id !== row.id).map((partner) => ({ value: partner.id, label: partner.name }))]}
        value={row.partnerId ?? none}
        onChange={(value) => value !== (row.partnerId ?? none) && onChange(value === none ? null : value)}
        texts={{ choose: t("colSupportedBy") }}
      />
    </span>
  );
}

/** Removing a deleted organisation's data now (AWK-39, W30): what goes, confirmed by typing the short name. */
function RemoveDataDialog({ t, organisation, locale, counts, onCancel, onRemove }: { t: T; organisation: { name: string; slug: string }; locale: Locale; counts: () => Promise<RemovalCounts>; onCancel: () => void; onRemove: () => Promise<void> }) {
  const id = useId();
  const { fail } = useFailure();
  const [loaded, setLoaded] = useState<RemovalCounts | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ caught: unknown } | null>(null);

  useEffect(() => {
    counts().then(setLoaded, (caught: unknown) => setFailed({ caught }));
    // Counted once when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows: [AdminMessageKey, number][] = loaded === null ? [] : [["countSurveys", Number(loaded.surveys)], ["countResponses", Number(loaded.responses)], ["countMembers", Number(loaded.members)], ["countOther", Number(loaded.other)]];

  return (
    <Dialog title={t("removeTitle", { name: organisation.name })} onClose={onCancel}>
      <p>{t("removeText")}</p>
      <dl className="admin__counts" aria-busy={loaded === null && failed === null}>
        {rows.map(([key, value]) => (
          <div key={key}>
            <dt>{t(key)}</dt>
            <dd>{value.toLocaleString()}</dd>
          </div>
        ))}
      </dl>
      <label className="admin__label" htmlFor={`${id}-slug`}>
        {t("typeToConfirm", { slug: organisation.slug })}
      </label>
      <input id={`${id}-slug`} className="admin__input admin__mono" autoComplete="off" spellCheck={false} value={typed} onChange={(event) => setTyped(event.target.value)} />
      {failed !== null && <LoadFailed title={t("countsNotLoaded")} caught={failed.caught} locale={locale} />}
      <DialogActions>
        <button type="button" className="admin__button" onClick={onCancel}>
          {t("cancel")}
        </button>
        <button
          type="button"
          className="admin__button admin__button--red"
          disabled={typed.trim() !== organisation.slug || busy}
          onClick={() => {
            setBusy(true);
            onRemove().catch((caught: unknown) => (setBusy(false), fail(t("dataNotRemoved"), caught)));
          }}
        >
          {t("removeData")}
        </button>
      </DialogActions>
    </Dialog>
  );
}

function NewOrganisationDialog({ t, id, onCancel, onCreate }: { t: T; id: string; onCancel: () => void; onCreate: (name: string, slug: string, owner: string) => Promise<void> }) {
  const [name, setName] = useState("");
  // The short name follows the name while typing (AWK-100), until it is changed by hand.
  const [typedSlug, setSlug] = useState<string | null>(null);
  const slug = typedSlug ?? suggestSlug(name);
  const [owner, setOwner] = useState("");
  const [errors, setErrors] = useState<{ name?: string; slug?: string; owner?: string }>({});
  const { fail } = useFailure();

  return (
    <Dialog title={t("newOrganisation")} onClose={onCancel}>
      <form
        className="admin__form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setErrors({});
          onCreate(name.trim(), slug.trim(), owner.trim()).catch((error: unknown) => {
            const slugCode = fieldCode(error, "slug");
            const found = {
              ...(fieldCode(error, "name") !== undefined && { name: t("nameRequired") }),
              ...(slugCode !== undefined && { slug: slugCode === "slug-taken" ? t("slugTaken") : t("slugInvalid") }),
              ...(fieldCode(error, "ownerEmail") !== undefined && { owner: t("emailInvalid") }),
            };
            setErrors(found);
            // Not about a field: says why in a toast (W71).
            Object.keys(found).length === 0 && fail(t("organisationNotCreated"), error);
          });
        }}
      >
        <Field label={t("name")} {...(errors.name !== undefined && { error: errors.name })}>
          <input id={`${id}-new-name`} className="admin__input" maxLength={200} value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label={t("shortName")} {...(errors.slug !== undefined && { error: errors.slug })}>
          <input className="admin__input admin__mono" maxLength={40} value={slug} onChange={(event) => setSlug(event.target.value)} />
        </Field>
        <Field label={t("ownerEmail")} hint={t("ownerEmailNote")} {...(errors.owner !== undefined && { error: errors.owner })}>
          <input className="admin__input" type="email" value={owner} onChange={(event) => setOwner(event.target.value)} />
        </Field>
        <DialogActions>
          <button type="button" className="admin__button" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button type="submit" className="admin__button admin__button--primary">
            {t("create")}
          </button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** Administration → This Askwerk → Administrators (AWK-38, W29). */
export function AdministratorsPage({ client, locale }: { client: Pick<InstallationClient, "administrators" | "addAdministrator" | "removeAdministrator">; locale: Locale }) {
  const t = useT(locale);
  const { fail } = useFailure();
  const [items, setItems] = useState<InstallationAdministrator[] | null>(null);
  const [failed, setFailed] = useState<{ caught: unknown } | null>(null);
  const [email, setEmail] = useState("");
  const [leaving, setLeaving] = useState<InstallationAdministrator | null>(null);
  const load = useCallback(() => {
    client.administrators().then(
      (loaded) => (setItems(loaded), setFailed(null)),
      (caught: unknown) => setFailed({ caught }),
    );
  }, [client]);

  useEffect(load, [load]);

  const columns: DataGridColumn<InstallationAdministrator>[] = [
    { key: "name", header: t("name"), phone: "title", cell: (row) => <b data-help="administrators-list">{row.name}{row.me && <span className="admin__muted"> · {t("you")}</span>}</b> },
    { key: "email", header: "Email", cell: (row) => row.email },
    {
      key: "remove",
      header: t("colActions"),
      align: "end",
      cell: (row) => <RowTools label={row.name} tools={[{ icon: "user-x", label: t("removeAdministrator"), name: `${t("removeAdministrator")}: ${row.name}`, danger: true, onClick: () => setLeaving(row) }]} />,
    },
  ];

  return (
    <main className="admin" lang={locale}>
      <PageBar path={[{ place: "thisAskwerk" }]} title={t("administrators")} />
      <p className="admin__lead">{t("administratorsLead")}</p>
      <form
        className="admin__row admin__add"
        data-help="administrators-add"
        onSubmit={(event) => {
          event.preventDefault();
          client.addAdministrator(email.trim()).then(
            () => (setEmail(""), load()),
            (error: unknown) => fail(t("administratorNotAdded"), error, { reasons: { "user-not-found": t("userNotFound") } }),
          );
        }}
      >
        <Field label={t("administratorEmail")}>
          <input className="admin__input" type="email" value={email} data-help="administrators-email" onChange={(event) => setEmail(event.target.value)} />
        </Field>
        <button type="submit" className="admin__button" disabled={email.trim() === ""}>
          {t("addAdministrator")}
        </button>
      </form>
      {failed !== null && items === null ? (
        <ListFailed title={t("administratorsNotLoaded")} caught={failed.caught} locale={locale} onRetry={load} />
      ) : (
        <DataGrid label={t("administrators")} columns={columns} rows={items} rowKey={(row) => row.id} empty={null} texts={dataGridTexts(locale === "de" ? "de" : "en")} />
      )}
      {leaving !== null && (
        <ConfirmDialog
          title={t("removeAdministratorAsk", { name: leaving.name })}
          text={t("removeAdministratorText")}
          confirm={t("removeAdministrator")}
          cancel={t("cancel")}
          onCancel={() => setLeaving(null)}
          onConfirm={() => {
            const row = leaving;
            setLeaving(null);
            client.removeAdministrator(row.id).then(load, (error: unknown) => fail(t("administratorNotRemoved"), error, { reasons: { "last-admin": t("lastAdmin") } }));
          }}
        />
      )}
    </main>
  );
}

/** Every time zone the browser knows, with the installation's own first if it is missing. */
function timeZones(current: string): string[] {
  const known = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];

  return known.includes(current) || current === "" ? known : [current, ...known];
}

type InstallationForm = { name: string; defaultLanguage: string; timeZone: string; smtpHost: string; smtpPort: string; smtpUserName: string; smtpPassword: string; smtpSender: string; smtpPlain: boolean };

const formOf = (info: InstallationInfo): InstallationForm => ({
  name: info.name,
  defaultLanguage: info.defaultLanguage,
  timeZone: info.timeZone,
  smtpHost: info.smtpHost ?? "",
  smtpPort: String(info.smtpPort ?? 587),
  smtpUserName: info.smtpUserName ?? "",
  smtpPassword: "",
  smtpSender: info.smtpSender ?? "",
  smtpPlain: info.smtpPlain === true,
});

/**
 * Administration → This Askwerk → Installation (AWK-38, W29; editable since AWK-39, W30): the name, the defaults for
 * new organisations, email with a test, and the address. What the configuration fixes is shown, locked.
 */
export function InstallationPage({ client, locale }: { client: Pick<InstallationClient, "info" | "change" | "testEmail">; locale: Locale }) {
  const t = useT(locale);
  const id = useId();
  const [info, setInfo] = useState<InstallationInfo | null>(null);
  const { fail, done } = useFailure();
  const [form, setForm] = useState<InstallationForm | null>(null);
  const [failed, setFailed] = useState<{ caught: unknown } | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof InstallationForm, string>>>({});
  const [test, setTest] = useState<{ to: string; at: Date } | null>(null);
  const zones = useMemo(() => timeZones(info?.timeZone ?? "").map((zone) => ({ value: zone, label: zone })), [info?.timeZone]);

  const load = useCallback(() => {
    client.info().then((loaded) => (setInfo(loaded), setForm(formOf(loaded))), (caught: unknown) => setFailed({ caught }));
  }, [client]);

  useEffect(load, [load]);

  if (info === null || form === null) {
    return (
      <main className="admin" lang={locale} aria-busy={failed === null}>
        {failed !== null && <LoadFailed title={t("installationNotLoaded")} caught={failed.caught} locale={locale} />}
      </main>
    );
  }

  const locked = new Set(info.locked ?? ["baseAddress"]);
  const emailLocked = locked.has("email");
  // Nothing left to change here when the configuration sets it all (AWK-100): Save is off then.
  const allLocked = ["name", "defaultLanguage", "timeZone", "email"].every((key) => locked.has(key));
  const set = (key: keyof InstallationForm) => (value: string | boolean) => setForm({ ...form, [key]: value });
  const lock = (key: string) => locked.has(key) && <span className="admin__lock">{t("lockedByConfiguration")}</span>;
  const port = Number.parseInt(form.smtpPort, 10);
  const email = { host: form.smtpHost.trim(), port: Number.isNaN(port) ? null : port, userName: form.smtpUserName.trim() || null, password: form.smtpPassword === "" ? null : form.smtpPassword, sender: form.smtpSender.trim(), plain: form.smtpPlain };

  const save = () => {
    setErrors({});
    client
      .change({ name: form.name.trim(), defaultLanguage: form.defaultLanguage, timeZone: form.timeZone, smtpHost: email.host, smtpPort: email.port, smtpUserName: email.userName, smtpPassword: email.password, smtpSender: email.sender, smtpPlain: email.plain })
      .then(
        () => (done(t("installationSaved")), load()),
        (error: unknown) => {
          const found: Partial<Record<keyof InstallationForm, string>> = {
            ...(fieldCode(error, "name") !== undefined && { name: t("nameRequired") }),
            ...(fieldCode(error, "timeZone") !== undefined && { timeZone: t("timeZoneInvalid") }),
            ...(fieldCode(error, "smtpPort") !== undefined && { smtpPort: t("portInvalid") }),
            ...(fieldCode(error, "smtpSender") !== undefined && { smtpSender: t("senderInvalid") }),
          };
          setErrors(found);
          // Not about a field: says why in a toast (W71).
          Object.keys(found).length === 0 && fail(t("installationNotSaved"), error);
        },
      );
  };

  return (
    <main className="admin" lang={locale}>
      <PageBar path={[{ place: "thisAskwerk" }]} title={t("installation")} />
      <p className="admin__lead">{t("installationVersionLead", { version: info.version })}</p>

      <section className="admin__section" aria-labelledby={`${id}-name`} data-help="installation-name">
        <div>
          <h2 id={`${id}-name`}>{t("installationName")}</h2>
          <p>{t("installationNameText")}</p>
        </div>
        <div className="admin__form">
          <Field label={t("name")} {...(errors.name !== undefined && { error: errors.name })}>
            <input className="admin__input" maxLength={200} value={form.name} readOnly={locked.has("name")} onChange={(event) => set("name")(event.target.value)} />
          </Field>
          {lock("name")}
        </div>
      </section>
      <section className="admin__section" aria-labelledby={`${id}-defaults`} data-help="installation-defaults">
        <div>
          <h2 id={`${id}-defaults`}>{t("installationDefaults")}</h2>
          <p>{t("installationDefaultsText")}</p>
        </div>
        <div className="admin__form admin__pair">
          <div>
            <span className="aw-label" id={`${id}-language`}>
              {t("installationLanguage")}
              {lock("defaultLanguage")}
            </span>
            {locked.has("defaultLanguage") ? (
              <input className="admin__input" readOnly aria-labelledby={`${id}-language`} value={form.defaultLanguage === "de" ? t("languageGerman") : t("languageEnglish")} />
            ) : (
              <ComboBox labelledBy={`${id}-language`} options={[{ value: "de", label: t("languageGerman") }, { value: "en", label: t("languageEnglish") }]} value={form.defaultLanguage} onChange={set("defaultLanguage")} texts={{ choose: t("installationLanguage") }} />
            )}
          </div>
          <div>
            <span className="aw-label" id={`${id}-zone`}>
              {t("installationTimeZone")}
              {lock("timeZone")}
            </span>
            {locked.has("timeZone") ? (
              <input className="admin__input admin__mono" readOnly aria-labelledby={`${id}-zone`} value={form.timeZone} />
            ) : (
              <ComboBox
                labelledBy={`${id}-zone`}
                options={zones}
                value={form.timeZone}
                onChange={set("timeZone")}
                invalid={errors.timeZone !== undefined}
                texts={{ choose: t("chooseTimeZone"), search: t("searchTimeZone"), results: (shown, total) => `${shown} / ${total}`, noResults: "—" }}
              />
            )}
            {errors.timeZone !== undefined && (
              <p className="admin__problem" role="alert">
                {errors.timeZone}
              </p>
            )}
          </div>
        </div>
      </section>
      <section className="admin__section" aria-labelledby={`${id}-email`} data-help="installation-email">
        <div>
          <h2 id={`${id}-email`}>{t("installationEmail")}</h2>
          <p>{t("emailText")}</p>
        </div>
        <div className="admin__form">
          <div className="admin__pair">
            <Field label={t("smtpServer")}>
              <input className="admin__input admin__mono" value={form.smtpHost} readOnly={emailLocked} onChange={(event) => set("smtpHost")(event.target.value)} />
            </Field>
            <Field label={t("smtpPort")} {...(errors.smtpPort !== undefined && { error: errors.smtpPort })}>
              <input className="admin__input admin__mono" inputMode="numeric" value={form.smtpPort} readOnly={emailLocked} onChange={(event) => set("smtpPort")(event.target.value)} />
            </Field>
          </div>
          <div className="admin__pair">
            <Field label={t("smtpUser")}>
              <input className="admin__input admin__mono" autoComplete="off" value={form.smtpUserName} readOnly={emailLocked} onChange={(event) => set("smtpUserName")(event.target.value)} />
            </Field>
            <Field label={t("smtpPassword")}>
              <input className="admin__input admin__mono" type="password" autoComplete="new-password" placeholder={info.smtpPasswordSet ? t("smtpPasswordKept") : ""} value={form.smtpPassword} readOnly={emailLocked} onChange={(event) => set("smtpPassword")(event.target.value)} />
            </Field>
          </div>
          <Field label={t("smtpSender")} {...(errors.smtpSender !== undefined && { error: errors.smtpSender })}>
            <input className="admin__input" value={form.smtpSender} readOnly={emailLocked} onChange={(event) => set("smtpSender")(event.target.value)} />
          </Field>
          {/* STARTTLS is required; plain mail only when an administrator allows it, for a relay inside the network (AWK-102). */}
          <label className="admin__checkbox">
            <input type="checkbox" checked={form.smtpPlain} disabled={emailLocked} onChange={(event) => set("smtpPlain")(event.target.checked)} />
            <span>
              <b>{t("smtpPlain")}</b>
              <small>{t("smtpPlainText")}</small>
            </span>
          </label>
          {/* Below the fields, as under Name and Address (AWK-100). */}
          {lock("email")}
          <div className="admin__row">
            <button
              type="button"
              className="admin__button"
              data-help="installation-test-email"
              disabled={!emailLocked && (email.host === "" || email.sender === "")}
              onClick={() => {
                setTest(null);
                client.testEmail(email).then((to) => setTest({ to, at: new Date() }), (caught: unknown) => fail(t("testNotSent"), caught, { reasons: { "smtp-failed": t("testFailed") } }));
              }}
            >
              {t("sendTest")}
            </button>
            {test !== null && (
              <span className="admin__ok" role="status">
                ✓ {t("testSent", { to: test.to, time: new Intl.DateTimeFormat(locale === "de" ? "de" : "en-GB", { hour: "2-digit", minute: "2-digit" }).format(test.at) })}
              </span>
            )}
            <span className="admin__grow" />
            <button type="button" className="admin__button admin__button--primary" disabled={allLocked} data-help="installation-save" onClick={save}>
              {t("save")}
            </button>
          </div>
        </div>
      </section>
      <section className="admin__section" aria-labelledby={`${id}-address`} data-help="installation-address">
        <div>
          <h2 id={`${id}-address`}>{t("installationAddress")}</h2>
          <p>{t("installationAddressText")}</p>
        </div>
        <div className="admin__form">
          <Field label={t("installationAddress")}>
            <input className="admin__input admin__mono" readOnly value={info.baseAddress} />
          </Field>
          {lock("baseAddress")}
        </div>
      </section>
    </main>
  );
}

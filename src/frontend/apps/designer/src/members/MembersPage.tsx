// SPDX-License-Identifier: AGPL-3.0-only
import "../designer/designer.css";
import "./members.css";
import "../partners/partners.css";
import { ApiError, type CustomerRole, type Invited, type Member, type MemberInvitation, type MemberRole, type MembersClient, type MembersPage as Page, type PartnerAccess, type PartnerClient, type PartnerTeam, type PartnerTeamMember } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { ComboBox, ConfirmDialog, DataGrid, dataGridTexts, Dialog as SharedDialog, DialogActions, RadioGroup, RowTools, type DataGridColumn } from "@askwerk/ui";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { membersMessages, type MembersMessageKey } from "./messages";
import { PageBar } from "../shell/PageBar";
import { formatTag } from "../shell/dates";
import { LoadFailed, useFailure } from "../shell/failure";

type T = (key: MembersMessageKey, values?: Record<string, string | number>) => string;

const roles: readonly MemberRole[] = ["owner", "admin", "editor", "analyst", "viewer"];
const roleKey = (role: MemberRole) => role as MembersMessageKey;
const longKey = (role: MemberRole) => `${role}Long` as MembersMessageKey;
const hintKey = (role: MemberRole) => `${role}Hint` as MembersMessageKey;
const addressPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type MembersPageProps = {
  client: MembersClient;
  locale: Locale;
  /** The organisation's name, for the removal question. */
  organisation: string;
  writeClipboard?: (text: string) => Promise<void>;
  timeZone?: string;
  now?: () => Date;
  /** A partner's team and its customers (W52, AWK-85): in a partner, each member's roles in the customers. */
  partner?: Pick<PartnerClient, "team" | "changeAccess" | "endPartnership">;
  /** Whether the organisation is a partner; its owners and admins then set the team's roles in customers. */
  isPartner?: boolean;
  /** After the customer's owner ended the partnership. */
  onPartnershipEnded?: () => void;
};

/**
 * Organisation → Members (AWK-30, W18 A and B): the members with their role in the row, the open invitations under
 * them, inviting in one step, and removal after asking. Owners are managed by owners only; there is always an owner.
 */
export function MembersPage({ client, locale, organisation, writeClipboard = (text) => navigator.clipboard.writeText(text), timeZone, now = () => new Date(), partner, isPartner = false, onPartnershipEnded }: MembersPageProps) {
  const t: T = useMemo(() => createTranslator(membersMessages, locale), [locale]);
  const { fail, done } = useFailure();
  const [page, setPage] = useState<Page | null>(null);
  const [state, setState] = useState<"loaded" | "refused" | { failed: unknown }>("loaded");
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [revoking, setRevoking] = useState<MemberInvitation | null>(null);
  const day = new Intl.DateTimeFormat(formatTag(locale), { month: "short", day: "numeric", ...(timeZone === undefined ? {} : { timeZone }) });
  const [team, setTeam] = useState<PartnerTeam | null>(null);
  const [editingAccess, setEditingAccess] = useState<PartnerTeamMember | null>(null);
  const [ending, setEnding] = useState(false);
  const loadTeam = () => {
    if (isPartner && partner !== undefined) {
      partner.team().then(setTeam, () => setTeam(null));
    }
  };

  // The team's roles in customers (W52) load with the page, in a partner only.
  useEffect(loadTeam, [partner, isPartner]);

  const reload = () =>
    client.list().then(
      (answer) => {
        setPage(answer);
        setState("loaded");
      },
      (failure: unknown) => setState(failure instanceof ApiError && failure.status === 403 ? "refused" : { failed: failure }),
    );

  // Loads once per client; reload is recreated on every render.
  useEffect(() => {
    void reload();
  }, [client]);

  const act = (work: Promise<unknown>, title: string) => work.then(reload, (failure: unknown) => fail(title, failure, { reasons: { "last-owner": t("lastOwner") } }));

  const mayManage = (role: MemberRole) => page !== null && (page.canManageOwners || role !== "owner");
  const lastSignIn = (member: Member) => {
    if (member.lastSignInAt === null) {
      return t("never");
    }

    return day.format(new Date(member.lastSignInAt));
  };

  const columns: DataGridColumn<Member>[] = [
    { key: "name", header: t("name"), phone: "title", cell: (member) => (member.you ? <b>{t("you", { name: member.name })}</b> : member.name) },
    { key: "email", header: t("email"), cell: (member) => member.email },
    {
      key: "role",
      header: t("role"),
      cell: (member) =>
        member.fromPartner != null ? (
          <span className="members__role">
            {t(roleKey(member.role))} <small className="members__muted">{t("fromPartner", { partner: member.fromPartner })}</small>
          </span>
        ) : member.managedBy != null ? (
          <span className="members__role">
            {t(roleKey(member.role))} <small className="members__muted">{member.managedBy === "" ? t("managedByProduct") : t("managedBy", { system: member.managedBy })}</small>
          </span>
        ) : member.you || !mayManage(member.role) ? (
          <span className="members__role">{t(roleKey(member.role))}</span>
        ) : (
          <RoleChoice t={t} member={member} canManageOwners={page?.canManageOwners ?? false} onChange={(role) => void act(client.changeRole(member.id, role), t("roleNotChanged"))} />
        ),
    },
    ...(team === null
      ? []
      : [
          {
            key: "customers",
            header: t("inCustomers"),
            cell: (member: Member) => {
              const access = team.members.find((each) => each.id === member.id);

              return access === undefined ? null : (
                <button type="button" className={access.mode === "all" ? "partner-team__chip partner-team__chip--all" : "partner-team__chip"} aria-label={t("accessOf", { name: member.name })} onClick={() => setEditingAccess(access)}>
                  {access.mode === "all" ? t("roleInAll", { role: t(roleKey(access.role ?? "viewer")) }) : t("onlyChosen", { count: access.exceptions.filter((exception) => exception.role !== "none").length })}
                </button>
              );
            },
          },
          {
            key: "exceptions",
            header: t("exceptions"),
            cell: (member: Member) => {
              const access = team.members.find((each) => each.id === member.id);
              const shown =
                access === undefined
                  ? []
                  : access.mode === "chosen"
                    ? access.exceptions.filter((exception) => exception.role !== "none").map((exception) => exception.customerName)
                    : access.exceptions.map((exception) => `${exception.customerName}: ${exception.role === "none" ? t("noAccess") : t(roleKey(exception.role))}`);

              return shown.length === 0 ? t("none") : shown.join(", ");
            },
          },
        ]),
    { key: "twoFactor", header: t("twoFactor"), cell: (member) => (member.twoFactor ? t("on") : t("off")) },
    { key: "lastSignIn", header: t("lastSignIn"), cell: lastSignIn },
    {
      key: "remove",
      header: t("remove"),
      align: "end",
      cell: (member) =>
        member.you || member.managedBy != null || member.fromPartner != null || !mayManage(member.role) ? null : (
          <RowTools label={member.name} tools={[{ icon: "user-x", label: t("remove"), name: t("removeOf", { name: member.name }), danger: true, onClick: () => setRemoving(member) }]} />
        ),
    },
  ];

  if (state === "refused") {
    return (
      <main className="members" lang={locale}>
        <PageBar path={[{ place: "administration" }]} title={t("title")} />
        <p role="alert">{t("notAllowed")}</p>
      </main>
    );
  }

  const open = page?.invitations.length ?? 0;
  const count = page === null ? "" : page.members.length === 1 ? t("memberCountOne") : t("memberCount", { count: page.members.length });

  return (
    <main className="members" lang={locale}>
      <PageBar
        path={[{ place: "administration" }]}
        title={t("title")}
        actions={
          <button type="button" className="designer-button designer-button--primary members__invite" data-help="members-invite" onClick={() => setInviting(true)}>
            {t("invite")}
          </button>
        }
      />
      <div className="members__head">
        <div>
          {page !== null && (
            <p className="members__lead" data-help="members-counts">
              {open === 0 ? t("countsNoInvitation", { members: count }) : open === 1 ? t("countsOneInvitation", { members: count }) : t("counts", { members: count, invitations: open })}
            </p>
          )}
        </div>
      </div>
      {page?.partner != null && (
        <div className="partner-end">
          <p>{t("supportedBy", { partner: page.partner.name })}</p>
          {page.partner.canEnd && partner !== undefined && (
            <button type="button" className="designer-button" onClick={() => setEnding(true)}>
              {t("endPartnership")}
            </button>
          )}
        </div>
      )}
      {team !== null && <p className="members__muted">{t("teamLead")}</p>}
      {typeof state === "object" && page === null ? (
        <div className="members__failed">
          <LoadFailed title={t("notLoaded")} caught={state.failed} locale={locale} />
          <button type="button" className="designer-button designer-button--quiet" onClick={() => void reload()}>
            {dataGridTexts(locale === "de" ? "de" : "en").retry}
          </button>
        </div>
      ) : (
        <DataGrid label={t("members")} columns={columns} rows={page?.members ?? null} rowKey={(member) => member.id} empty={null} texts={dataGridTexts(locale === "de" ? "de" : "en")} />
      )}
      <details className="members__roles" data-help="members-roles">
        <summary>{t("rolesExplained")}</summary>
        <dl>
          {roles.map((role) => (
            <div key={role}>
              <dt>{t(roleKey(role))}</dt>
              <dd>{t(hintKey(role))}</dd>
            </div>
          ))}
        </dl>
      </details>
      {page !== null && page.invitations.length > 0 && (
        <Invitations
          t={t}
          invitations={page.invitations}
          emailReady={page.emailReady}
          canManageOwners={page.canManageOwners}
          day={day}
          now={now}
          onCopy={(invitation) => client.link(invitation.id).then(writeClipboard).catch((failure: unknown) => (fail(t("linkNotCopied"), failure), Promise.reject(failure)))}
          onSendAgain={(invitation) => void act(client.sendAgain(invitation.id), t("notSentAgain"))}
          onRevoke={setRevoking}
        />
      )}
      {inviting && page !== null && (
        <InviteDialog
          t={t}
          client={client}
          members={page.members.map((member) => member.email.toLowerCase())}
          canManageOwners={page.canManageOwners}
          writeClipboard={writeClipboard}
          onClose={(invited) => {
            setInviting(false);

            if (invited !== undefined && invited.sent) {
              done(invited.invitations.length === 1 ? t("invitedSentOne") : t("invitedSent", { count: invited.invitations.length }));
            }

            void reload();
          }}
        />
      )}
      {ending && page?.partner != null && partner !== undefined && (
        <ConfirmDialog
          title={t("endTitle", { partner: page.partner.name })}
          text={t("endAsk", { partner: page.partner.name, organisation })}
          confirm={t("endPartnership")}
          cancel={t("cancel")}
          onCancel={() => setEnding(false)}
          onConfirm={() =>
            void partner.endPartnership().then(
              () => {
                setEnding(false);
                onPartnershipEnded?.();
              },
              (failure: unknown) => {
                setEnding(false);
                fail(t("endFailed"), failure);
              },
            )
          }
        />
      )}
      {editingAccess !== null && team !== null && partner !== undefined && (
        <AccessDialog
          t={t}
          member={editingAccess}
          customers={team.customers}
          onCancel={() => setEditingAccess(null)}
          onSave={(access) =>
            partner.changeAccess(editingAccess.id, access).then(() => {
              setEditingAccess(null);
              loadTeam();
            })
          }
        />
      )}
      {revoking !== null && (
        <ConfirmDialog
          title={t("revokeTitle")}
          text={t("revokeAsk", { email: revoking.email })}
          confirm={t("revoke")}
          cancel={t("cancel")}
          onCancel={() => setRevoking(null)}
          onConfirm={() => {
            const invitation = revoking;
            setRevoking(null);
            void act(client.revoke(invitation.id), t("notRevoked"));
          }}
        />
      )}
      {removing !== null && (
        <Dialog title={t("removeTitle")} onClose={() => setRemoving(null)}>
          <p>{t("removeAsk", { name: removing.name, organisation })}</p>
          <div className="designer-row">
            <button type="button" className="designer-button designer-button--quiet" autoFocus onClick={() => setRemoving(null)}>
              {t("cancel")}
            </button>
            <button
              type="button"
              className="designer-button designer-button--primary"
              onClick={() => {
                const member = removing;
                setRemoving(null);
                void act(client.remove(member.id), t("notRemoved"));
              }}
            >
              {t("remove")}
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}

const customerRoles: readonly CustomerRole[] = ["admin", "editor", "analyst", "viewer"];

/**
 * A team member's roles in the partner's customers (W52 section 4): one role in all with exceptions, or only chosen
 * customers. Owners of the partner are admins in customers at most.
 */
function AccessDialog({ t, member, customers, onCancel, onSave }: { t: T; member: PartnerTeamMember; customers: PartnerTeam["customers"]; onCancel: () => void; onSave: (access: PartnerAccess) => Promise<void> }) {
  const id = useId();
  const [mode, setMode] = useState(member.mode);
  const [role, setRole] = useState<CustomerRole>(member.role ?? "editor");
  const [exceptions, setExceptions] = useState<{ customerId: string; role: CustomerRole | "none" }[]>(member.exceptions.map(({ customerId, role: each }) => ({ customerId, role: each })));
  const { fail } = useFailure();
  const [busy, setBusy] = useState(false);
  const unused = customers.filter((customer) => !exceptions.some((exception) => exception.customerId === customer.id));
  const roleOptions = [...customerRoles.map((each) => ({ value: each, label: t(roleKey(each)) })), ...(mode === "all" ? [{ value: "none", label: t("noAccess") }] : [])];
  const nameOf = (customerId: string) => customers.find((customer) => customer.id === customerId)?.name ?? "";

  return (
    <Dialog title={t("accessTitle", { name: member.name })} onClose={onCancel}>
      <form
        className="designer-dialog__form"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          onSave({ mode, role: mode === "all" ? role : null, exceptions: mode === "chosen" ? exceptions.filter((exception) => exception.role !== "none") : exceptions }).catch((failure: unknown) => {
            setBusy(false);
            fail(t("accessNotSaved"), failure);
          });
        }}
      >
        <RadioGroup
          legend={t("accessMode")}
          value={mode}
          onChange={setMode}
          options={[
            { value: "all", label: t("accessAll"), hint: t("accessAllHint") },
            { value: "chosen", label: t("accessChosen"), hint: t("accessChosenHint") },
          ]}
        />
        {mode === "all" && (
          <>
            <span id={`${id}-role`} className="designer-label">
              {t("accessRole")}
            </span>
            <ComboBox labelledBy={`${id}-role`} options={customerRoles.map((each) => ({ value: each, label: t(roleKey(each)) }))} value={role} onChange={(value) => setRole(value as CustomerRole)} texts={{ choose: t("accessRole") }} />
          </>
        )}
        <div className="partner-team__rules">
          {exceptions.map((exception, index) => (
            <div key={exception.customerId} className="partner-team__rule">
              <span>{nameOf(exception.customerId)}</span>
              <span id={`${id}-rule-${index}`} className="members__hidden">
                {t("accessCustomerRole", { customer: nameOf(exception.customerId) })}
              </span>
              <ComboBox
                labelledBy={`${id}-rule-${index}`}
                options={roleOptions}
                value={exception.role}
                onChange={(value) => setExceptions((current) => current.map((each) => (each.customerId === exception.customerId ? { ...each, role: value as CustomerRole | "none" } : each)))}
                texts={{ choose: t("accessCustomerRole", { customer: nameOf(exception.customerId) }) }}
              />
              <RowTools
                label={nameOf(exception.customerId)}
                tools={[{ icon: "trash-2", label: t("removeException", { customer: nameOf(exception.customerId) }), name: t("removeException", { customer: nameOf(exception.customerId) }), onClick: () => setExceptions((current) => current.filter((each) => each.customerId !== exception.customerId)) }]}
              />
            </div>
          ))}
        </div>
        {unused.length > 0 && (
          <div className="partner-team__rule">
            <span id={`${id}-add`} className="designer-label">
              {t("addException")}
            </span>
            <ComboBox
              labelledBy={`${id}-add`}
              options={unused.map((customer) => ({ value: customer.id, label: customer.name }))}
              value={null}
              onChange={(value) => setExceptions((current) => [...current, { customerId: value, role: mode === "all" ? "viewer" : "editor" }])}
              texts={{ choose: t("accessCustomer") }}
            />
          </div>
        )}
        <DialogActions>
          <button type="button" className="designer-button designer-button--quiet" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button type="submit" className="designer-button designer-button--primary" disabled={busy}>
            {t("save")}
          </button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

function RoleChoice({ t, member, canManageOwners, onChange }: { t: T; member: Member; canManageOwners: boolean; onChange: (role: MemberRole) => void }) {
  const id = useId();
  const choices = roles.filter((role) => canManageOwners || role !== "owner");

  return (
    <span className="members__choice" data-help="members-role">
      <span id={id} className="members__hidden">
        {t("roleOf", { name: member.name })}
      </span>
      <ComboBox
        labelledBy={id}
        options={choices.map((role) => ({ value: role, label: t(roleKey(role)) }))}
        value={member.role}
        onChange={(value) => value !== member.role && onChange(value as MemberRole)}
        texts={{ choose: t("role") }}
      />
    </span>
  );
}

function Invitations({
  t,
  invitations,
  emailReady,
  canManageOwners,
  day,
  now,
  onCopy,
  onSendAgain,
  onRevoke,
}: {
  t: T;
  invitations: readonly MemberInvitation[];
  emailReady: boolean;
  canManageOwners: boolean;
  day: Intl.DateTimeFormat;
  now: () => Date;
  onCopy: (invitation: MemberInvitation) => Promise<unknown>;
  onSendAgain: (invitation: MemberInvitation) => void;
  onRevoke: (invitation: MemberInvitation) => void;
}) {
  const headingId = useId();
  const [copied, setCopied] = useState<string | null>(null);
  const line = (invitation: MemberInvitation) => {
    const values = { by: invitation.invitedBy, date: day.format(new Date(invitation.invitedAt)) };
    const days = Math.ceil((new Date(invitation.expiresAt).getTime() - now().getTime()) / 86_400_000);

    return !invitation.open || days <= 0 ? t("expired", values) : days === 1 ? t("invitedLineLast", values) : t("invitedLine", { ...values, days });
  };

  return (
    <section className="members__invitations" aria-labelledby={headingId} data-help="members-invitations">
      <h2 id={headingId}>{t("invitations")}</h2>
      <ul>
        {invitations.map((invitation) => (
          <li key={invitation.id}>
            <span className="members__address">{invitation.email}</span>
            <span>{t(roleKey(invitation.role))}</span>
            <span className="members__muted">{line(invitation)}</span>
            <span className="members__pill">{invitation.sentAt === null ? t("linkOnly") : t("sent")}</span>
            {(canManageOwners || invitation.role !== "owner") && (
              <span className="members__actions">
                <button
                  type="button"
                  className="members__link"
                  aria-label={t("copyLinkFor", { email: invitation.email })}
                  onClick={() => void onCopy(invitation).then(() => setCopied(invitation.id), () => undefined)}
                >
                  {copied === invitation.id ? t("copied") : t("copyLink")}
                </button>
                {emailReady && (
                  <button type="button" className="members__link" aria-label={t("sendAgainFor", { email: invitation.email })} onClick={() => onSendAgain(invitation)}>
                    {t("sendAgain")}
                  </button>
                )}
                <button type="button" className="members__link" aria-label={t("revokeFor", { email: invitation.email })} onClick={() => onRevoke(invitation)}>
                  {t("revoke")}
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Invite members (W18 B), one step: addresses checked as typed, one role, Editor first. */
function InviteDialog({
  t,
  client,
  members,
  canManageOwners,
  writeClipboard,
  onClose,
}: {
  t: T;
  client: MembersClient;
  members: readonly string[];
  canManageOwners: boolean;
  writeClipboard: (text: string) => Promise<void>;
  onClose: (invited?: Invited) => void;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [role, setRole] = useState<MemberRole>("editor");
  const { fail } = useFailure();
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState<Invited | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const lines = [...new Set(text.split(/[\n,;]+/).map((line) => line.trim().toLowerCase()).filter((line) => line !== ""))];
  const already = lines.filter((line) => members.includes(line));
  const invalid = lines.filter((line) => !addressPattern.test(line));
  const fresh = lines.filter((line) => !already.includes(line) && !invalid.includes(line));
  const choices = roles.filter((each) => canManageOwners || each !== "owner");

  useEffect(() => field.current?.focus(), []);

  const check = [
    ...(lines.length === 0 ? [] : [t("checkNew", { count: fresh.length })]),
    ...(already.length === 0 ? [] : [t("checkMembers", { list: already.join(", ") })]),
    ...(invalid.length === 0 ? [] : [t("checkInvalid", { list: invalid.join(", ") })]),
  ].join(" · ");

  return (
    <Dialog title={t("inviteTitle")} onClose={() => onClose(links ?? undefined)}>
      {links === null ? (
        <form
          className="designer-dialog__form"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            client.invite(fresh, role).then(
              (invited) => (invited.sent ? onClose(invited) : setLinks(invited)),
              (failure: unknown) => {
                setBusy(false);
                fail(t("notInvited"), failure, { reasons: { "last-owner": t("lastOwner") } });
              },
            );
          }}
        >
          <label className="designer-label" htmlFor={`${id}-addresses`}>
            {t("addresses")}
          </label>
          <textarea ref={field} id={`${id}-addresses`} className="designer-input members__addresses" rows={5} value={text} onChange={(event) => setText(event.target.value)} />
          {check !== "" && <p className="members__muted">{check}</p>}
          <span id={`${id}-role`} className="designer-label">
            {t("role")}
          </span>
          <div className="members__role-pick">
            <ComboBox labelledBy={`${id}-role`} options={choices.map((each) => ({ value: each, label: t(longKey(each)) }))} value={role} onChange={(value) => setRole(value as MemberRole)} texts={{ choose: t("role") }} />
            <span className="members__muted">{t(hintKey(role))}</span>
          </div>
          <p className="members__muted">{t("inviteValid")}</p>
          <div className="designer-row">
            <button type="button" className="designer-button designer-button--quiet" onClick={() => onClose()}>
              {t("cancel")}
            </button>
            <button type="submit" className="designer-button designer-button--primary" disabled={busy || fresh.length === 0}>
              {t("inviteCount", { count: fresh.length })}
            </button>
          </div>
        </form>
      ) : (
        <>
          <p>{t("emailNotReady")}</p>
          <ul className="members__links">
            {links.invitations.map((invitation) => (
              <li key={invitation.id}>
                <span className="members__address">{invitation.email}</span>
                <button
                  type="button"
                  className="members__link"
                  aria-label={t("copyLinkFor", { email: invitation.email })}
                  onClick={() => void writeClipboard(invitation.link).then(() => setCopied(invitation.id), () => undefined)}
                >
                  {copied === invitation.id ? t("copied") : t("copyLink")}
                </button>
              </li>
            ))}
          </ul>
          <div className="designer-row">
            <button type="button" className="designer-button designer-button--primary" onClick={() => onClose(links)}>
              {t("done")}
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <SharedDialog title={title} onClose={onClose} className="members__dialog">
      {children}
    </SharedDialog>
  );
}

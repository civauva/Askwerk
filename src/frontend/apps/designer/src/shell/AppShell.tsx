// SPDX-License-Identifier: AGPL-3.0-only
import "./shell.css";
import { ApiError, organisationLogoUrl, type AuthClient, type Me } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { ConfirmDialog, Dialog, DialogActions, Menu, MenuItem, MenuSeparator } from "@askwerk/ui";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { browserStorage, type PreferenceStorage } from "../account/AccountApp";
import { roleName } from "../account/ChooseOrganisationPage";
import { accountMessages } from "../account/messages";
import { initialsOf } from "../account/ProfileMenu";
import { Logo } from "../designer/Logo";
import { HelpContext, mergeFacts, type HelpFacts, type HelpSource } from "../help/HelpContext";
import { HelpPanel } from "../help/HelpPanel";
import type { HelpPage } from "../help/pages";
import { shellMessages, type ShellMessageKey } from "./messages";
import { BarLocale, BarNavigate, BarSlot } from "./PageBar";

/** A place in the sidebar (AWK-38, W29). */
export type Place = "surveys" | "templates" | "organisation" | "members" | "contacts" | "connections" | "sign-in" | "look" | "messages" | "domains" | "developers" | "organisations" | "administrators" | "installation" | "backups" | "diagnostics" | "audit" | "installationAudit" | "customers";

/** Where each place lives. */
export const placePaths: Record<Place, string> = {
  surveys: "/",
  templates: "/templates",
  organisation: "/organisation",
  members: "/members",
  contacts: "/contacts",
  connections: "/connections",
  "sign-in": "/sign-in-settings",
  look: "/look",
  messages: "/messages",
  domains: "/domains",
  developers: "/developers",
  organisations: "/installation/organisations",
  administrators: "/installation/administrators",
  installation: "/installation",
  backups: "/installation/backups",
  diagnostics: "/installation/diagnostics",
  audit: "/audit",
  installationAudit: "/installation/audit",
  customers: "/customers",
};

/** The place a path belongs to; API keys belong to Developers & API. */
export function placeOf(address: string): Place | null {
  // The query only picks something on the page ("/look?theme=…", "/api-keys?tab=webhooks").
  const path = address.split("?")[0]!;

  if (path === "/" || path.startsWith("/surveys")) {
    return "surveys";
  }

  if (path === "/api-keys" || path === "/developers/drop-in") {
    return "developers";
  }

  if (path === "/connections/new") {
    return "connections";
  }

  const found = (Object.entries(placePaths) as [Place, string][]).find(([, at]) => at !== "/" && path === at);

  return found?.[0] ?? null;
}

/** Inside a survey the sidebar shows the survey's own places; the survey's screens put them here (AWK-38). */
const ShellSlot = createContext<HTMLElement | null>(null);

/** The element the open survey's places go into, or null outside the shell (the embedded designer, tests). */
export const useShellSlot = () => useContext(ShellSlot);

/** What this browser remembers for the signed-in person (W50, AWK-83), e.g. a folded group or "More settings" open.
    Outside the shell (tests, embedded screens) nothing is remembered. */
export const ShellPreferences = createContext<PreferenceStorage | null>(null);

/** Whether something is open, remembered for this person on this device; `fallback` until they chose. */
export function useRememberedOpen(key: string, fallback: boolean, given?: PreferenceStorage): [boolean, (open: boolean) => void] {
  const context = useContext(ShellPreferences);
  // The shell itself passes its storage; everything inside it reads the context.
  const storage = given ?? context;
  const [open, setOpen] = useState(() => {
    const remembered = storage?.get(key) ?? null;

    return remembered === null ? fallback : remembered === "open";
  });

  return [
    open,
    (next) => {
      setOpen(next);
      storage?.set(key, next ? "open" : "folded");
    },
  ];
}

/** The places in Administration, folded by default (W50). */
const administrationPlaces: ReadonlySet<Place> = new Set<Place>(["organisation", "members", "connections", "sign-in", "domains", "developers", "audit"]);
const installationPlaces: ReadonlySet<Place> = new Set<Place>(["organisations", "administrators", "installation", "backups", "diagnostics", "installationAudit"]);

/** Inside a kit (W32, W49c) the way back leads to Survey kits; the screen says when it shows one. */
const ShellTemplate = createContext<(on: boolean) => void>(() => undefined);

/** Tells the shell the open survey is where a kit is edited, so its back link says "All survey kits". */
export function useShellTemplate(on: boolean) {
  const set = useContext(ShellTemplate);

  useEffect(() => {
    set(on);

    return () => set(false);
  }, [set, on]);
}

type Item = { place: Place; label: ShellMessageKey; icon: ReactNode };

const icon = (paths: ReactNode) => (
  <svg className="shell-icon" viewBox="0 0 24 24" aria-hidden="true">
    {paths}
  </svg>
);

const icons = {
  surveys: icon(<><rect x="4" y="3" width="16" height="18" rx="1" /><path d="M8 8h8M8 12h8M8 16h5" /></>),
  templates: icon(<><rect x="4" y="3" width="12" height="15" rx="1" /><path d="M8 21h12V7" /></>),
  organisation: icon(<path d="M4 21V4h10v17M14 9h6v12M3 21h18M7 8h3M7 12h3M7 16h3" />),
  members: icon(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M21.5 20a6.5 6.5 0 0 0-4.5-6.2" /></>),
  contacts: icon(<><rect x="5" y="3" width="14" height="18" rx="1" /><circle cx="12" cy="10" r="2.6" /><path d="M8 17a4 4 0 0 1 8 0M3 7h2M3 12h2M3 17h2" /></>),
  connections: icon(<><circle cx="6" cy="12" r="3" /><circle cx="18" cy="6" r="3" /><circle cx="18" cy="18" r="3" /><path d="M8.7 10.7l6.6-3.4M8.7 13.3l6.6 3.4" /></>),
  signIn: icon(<><rect x="5" y="11" width="14" height="10" rx="1" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>),
  look: icon(<><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor" /></>),
  messages: icon(<><rect x="3" y="5" width="18" height="14" rx="1" /><path d="M3 6l9 7 9-7" /></>),
  domains: icon(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></>),
  developers: icon(<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" />),
  organisations: icon(<><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /></>),
  administrators: icon(<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z" />),
  installation: icon(<path d="M3 12h4l3-8 4 16 3-8h4" />),
  audit: icon(<path d="M9 4h6v3H9zM7 5.5H5V21h14V5.5h-2M8.5 12l2 2 4-4M8.5 17h7" />),
  backups: icon(<><ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></>),
  diagnostics: icon(<path d="M4 17a8 8 0 1 1 16 0M12 17l4-5" />),
  back: icon(<path d="M15 5l-7 7 7 7" />),
};

export type AppShellProps = {
  client: Pick<AuthClient, "signOut" | "switchOrganisation">;
  locale: Locale;
  me: Me;
  /** The place shown; null for pages outside the places, like Account and security. */
  active: Place | null;
  onNavigate: (path: string) => void;
  onSignedOut: () => void;
  /** After switching organisation; the shell then goes to the new organisation's survey list. */
  onSwitched: () => void;
  onOpenAccount: () => void;
  onLeave?: () => Promise<unknown>;
  /** Inside a survey (W29 drill-in): the way back, and the survey's places come from its screen. */
  survey?: { onBack: () => void; count?: number };
  /** Counts beside places (W35: Contacts 1,284), once known. */
  counts?: Partial<Record<Place, number>>;
  /** What this browser remembers (Administration folded or open); browser storage by default. */
  storage?: PreferenceStorage;
  /** The running version beside the logo (W51, AWK-84): a link to the history, with a dot until its notes were seen. */
  version?: { version: string; development: boolean; isNew: boolean };
  /** The page Help explains (AWK-128, W72) and the open survey, for Go there; without it there is no Help. */
  help?: { page: HelpPage; surveyId: string | null };
  children: ReactNode;
};

/**
 * The app's frame (AWK-38, W29): a sidebar with the organisation, the places and Administration, the person at the
 * foot; inside a survey it steps into the survey. On phones the sidebar is a drawer behind a menu button.
 */
export function AppShell({ client, locale, me, active, onNavigate, onSignedOut, onSwitched, onOpenAccount, onLeave, survey, counts, storage = browserStorage, version, help, children }: AppShellProps) {
  const t = createTranslator(shellMessages, locale);
  const a = createTranslator(accountMessages, locale);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [barSlot, setBarSlot] = useState<HTMLElement | null>(null);
  const [inTemplate, setInTemplate] = useState(false);
  const [drawer, setDrawer] = useState(false);
  // Why leaving was refused (AWK-100): the last owner, the partner's team access, or anything else.
  const [leaving, setLeaving] = useState<"ask" | Refusal | null>(null);
  // Preferences are kept per person on this device, like the list or cards choice of the lists.
  const preferences = useMemo<PreferenceStorage>(() => ({ get: (key) => storage.get(`${key}.${me.id}`), set: (key, value) => storage.set(`${key}.${me.id}`, value) }), [storage, me.id]);
  const adminId = useId();
  // Help (AWK-128, W72): opened and closed with a click or F1, remembered per person; it never opens by itself.
  const helpId = useId();
  const [helpOpen, setHelpOpen] = useRememberedOpen("askwerk.help", false, preferences);
  const [facts, setFacts] = useState<Record<HelpSource, HelpFacts | null>>({ bar: null, page: null });
  const tell = useCallback((source: HelpSource, told: HelpFacts | null) => setFacts((before) => ({ ...before, [source]: told })), []);
  const toggleHelp = useCallback(() => setHelpOpen(!helpOpen), [helpOpen, setHelpOpen]);
  const helpControl = useMemo(() => (help === undefined ? null : { open: helpOpen, toggle: toggleHelp, panelId: helpId, locale, tell }), [help, helpOpen, toggleHelp, helpId, locale, tell]);

  useEffect(() => {
    if (help === undefined) {
      return undefined;
    }

    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "F1" && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        toggleHelp();
      }
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [help, toggleHelp]);
  // Administration folds, and This Askwerk at the sidebar's foot folds with it (W50 follow-up, AWK-83).
  const [adminOpen, toggleAdmin] = useAdministrationOpen(active !== null && (administrationPlaces.has(active) || installationPlaces.has(active)), preferences);
  const current = me.organisations.find((organisation) => organisation.id === me.currentOrganisationId);
  const manager = current?.role === "owner" || current?.role === "admin";
  // A partner's team (W52, AWK-85): the partner and its customers have their own groups in the organisation menu.
  const partner = me.organisations.find((organisation) => organisation.isPartner === true && (organisation.id === current?.id || organisation.id === current?.partnerId)) ?? me.organisations.find((organisation) => organisation.isPartner === true);
  const customers = partner === undefined ? [] : me.organisations.filter((organisation) => organisation.partnerId === partner.id);
  const others = me.organisations.filter((organisation) => organisation !== partner && !customers.includes(organisation));
  const [customerQuery, setCustomerQuery] = useState("");
  const shownCustomers = customers.filter((organisation) => organisation.name.toLocaleLowerCase(locale).includes(customerQuery.trim().toLocaleLowerCase(locale)));
  // All customers lives in the partner: from inside a customer the session switches back first.
  const goInPartner = (path: string) => (partner === undefined || partner.id === me.currentOrganisationId ? go(path) : void client.switchOrganisation(partner.id).then(() => go(path)));
  const switchTo = (organisationId: string) => {
    if (organisationId !== me.currentOrganisationId) {
      // Another organisation always opens on its survey list (W29): switching reloads at the start page.
      void client.switchOrganisation(organisationId).then(onSwitched);
    }
  };
  const go = (path: string) => {
    setDrawer(false);
    onNavigate(path);
  };

  // Ctrl K (⌘K) is search everywhere (ui-design-system.md): inside a survey its editor opens the command palette;
  // outside it goes to the page's search field, e.g. Surveys or Survey kits (AWK-99).
  const outside = survey === undefined;

  useEffect(() => {
    if (!outside) {
      return undefined;
    }

    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "k" || event.defaultPrevented) {
        return;
      }

      const field = document.querySelector<HTMLInputElement>('.shell-main input[type="search"]');

      if (field !== null) {
        event.preventDefault();
        field.focus();
        field.select();
      }
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [outside]);

  const item = ({ place, label, icon: glyph }: Item) => (
    <a
      key={place}
      href={placePaths[place]}
      className="shell-item"
      aria-current={active === place ? "page" : undefined}
      onClick={(event) => {
        event.preventDefault();
        go(placePaths[place]);
      }}
    >
      {glyph}
      <span>{t(label)}</span>
      {counts?.[place] !== undefined && <span className="shell-count">{new Intl.NumberFormat(locale === "de" ? "de-DE" : "en-GB").format(counts[place])}</span>}
    </a>
  );

  // Three groups (W49c, AWK-82): the work, the Library of what surveys are made from, and Administration.
  const work: Item[] = [
    { place: "surveys", label: "surveys", icon: icons.surveys },
    // Contacts can be off (W59); a partner decides for its customers.
    ...(current?.contactsOn === false ? [] : [{ place: "contacts", label: "contacts", icon: icons.contacts } as Item]),
  ];
  const library: Item[] = [
    { place: "templates", label: "templates", icon: icons.templates },
    ...(manager ? [{ place: "look", label: "look", icon: icons.look } as Item, { place: "messages", label: "messages", icon: icons.messages } as Item] : []),
  ];
  const administration: Item[] = [
    ...(manager ? [{ place: "organisation", label: "organisation", icon: icons.organisation } as Item, { place: "members", label: "members", icon: icons.members } as Item] : []),
    ...(manager ? [{ place: "connections", label: "connections", icon: icons.connections } as Item] : []),
    ...(current?.role === "owner" ? [{ place: "sign-in", label: "signIn", icon: icons.signIn } as Item] : []),
    ...(manager ? [{ place: "domains", label: "domains", icon: icons.domains } as Item] : []),
    { place: "developers", label: "developers", icon: icons.developers },
    ...(manager ? [{ place: "audit", label: "auditLog", icon: icons.audit } as Item] : []),
  ];
  // This Askwerk is for installation administrators; it sits at the sidebar's foot when there is room (W50).
  const installation: Item[] =
    me.installationAdmin === true
      ? [
          { place: "organisations", label: "organisations", icon: icons.organisations },
          { place: "administrators", label: "administrators", icon: icons.administrators },
          { place: "installation", label: "installation", icon: icons.installation },
          { place: "backups", label: "backups", icon: icons.backups },
          { place: "diagnostics", label: "diagnostics", icon: icons.diagnostics },
          { place: "installationAudit", label: "auditLog", icon: icons.audit },
        ]
      : [];

  return (
    <ShellPreferences.Provider value={preferences}>
      <HelpContext.Provider value={helpControl}>
      <div className={["shell", drawer && "shell--open", helpControl?.open === true && "shell--help"].filter(Boolean).join(" ")} lang={locale}>
        <section className="shell-top" aria-label="Askwerk">
          <button type="button" className="shell-top__menu" aria-label={t("menu")} aria-expanded={drawer} onClick={() => setDrawer(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
          <span className="shell-logo">
            <Logo />
          </span>
          <span className="shell-top__org">{current?.name}</span>
        </section>
        {drawer && <button type="button" className="shell-scrim" aria-label={t("closeMenu")} onClick={() => setDrawer(false)} />}
        <aside className="shell-side" aria-label={t("navigation")}>
          {/* As tall as the page bar, so their bottom lines meet (W39). */}
          <div className="shell-side__head">
            {/* The logo and the version on one baseline. */}
            <span className="shell-brand">
            <a
              href="/"
              className="shell-logo"
              onClick={(event) => {
                event.preventDefault();
                go("/");
              }}
            >
              <Logo />
            </a>
            {version !== undefined && (
              <a
                href="/whats-new"
                className="shell-version"
                aria-label={version.development ? t("developmentBuild") : version.isNew ? `${t("version", { version: version.version })}, ${t("versionNew")}` : t("version", { version: version.version })}
                title={t("whatsNew")}
                onClick={(event) => {
                  event.preventDefault();
                  setDrawer(false);
                  go("/whats-new");
                }}
              >
                {version.development ? "dev" : `v${version.version}`}
                {version.isNew && <span className="shell-version__dot" aria-hidden="true" />}
              </a>
            )}
            </span>
          </div>
          <Menu
            label={a("organisation")}
            // Opens to the right of the sidebar's left edge: the list is wider than the box (W51 follow-up).
            alignEnd={false}
            className="shell-org-menu"
            trigger={(props) => (
              <button type="button" className="shell-org" aria-label={a("organisationMenu", { name: current?.name ?? "" })} {...props}>
                <OrganisationMark className="shell-org__mark" organisation={current} />
                <span className="shell-org__name">{current?.name}</span>
                <svg className="shell-org__caret" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M7 10l5 5 5-5" />
                </svg>
              </button>
            )}
          >
            {partner !== undefined && [
              // W53 (AWK-86): no "partner" here: your organisation is the home of the team, the library and the overview.
              <div key="partner-head" className="shell-menu__head" role="presentation">
                {t("yourOrganisation")}
              </div>,
              <MenuItem key={partner.id} hint={roleName(a, partner.role)} onSelect={() => switchTo(partner.id)}>
                <MarkedName name={partner.name} note={t("yourOrganisationNote")} />
              </MenuItem>,
              <div key="customers-head" className="shell-menu__head shell-menu__head--row" role="presentation">
                <span>{t("customersCount", { count: customers.length })}</span>
                <MenuItem onSelect={() => goInPartner(placePaths.customers)}>{t("allCustomersLink")}</MenuItem>
              </div>,
              customers.length > 5 && (
                <div key="search" className="shell-menu__search" role="presentation">
                  <input type="search" aria-label={t("searchCustomers")} placeholder={t("searchCustomersPlaceholder")} value={customerQuery} onChange={(event) => setCustomerQuery(event.target.value)} />
                </div>
              ),
              ...shownCustomers.map((organisation) => (
                <MenuItem key={organisation.id} disabled={organisation.status === "suspended"} hint={organisation.id === me.currentOrganisationId ? "✓" : undefined} onSelect={() => switchTo(organisation.id)}>
                  <MarkedName name={organisation.name} />
                </MenuItem>
              )),
              (partner.role === "owner" || partner.role === "admin") && (
                <MenuItem key="new-customer" onSelect={() => goInPartner(`${placePaths.customers}?new`)}>
                  {t("newCustomer")}
                </MenuItem>
              ),
              <MenuSeparator key="customers-separator" />,
            ]}
            {others.length > 0 && (
              <div className="shell-menu__head" role="presentation">
                {t("yourOrganisations")}
              </div>
            )}
            {others.map((organisation) => (
              <MenuItem key={organisation.id} disabled={organisation.status === "suspended"} hint={organisation.id === me.currentOrganisationId ? "✓" : undefined} onSelect={() => switchTo(organisation.id)}>
                <span className="shell-menu__marked">
                  <OrganisationMark className="shell-menu__mark" organisation={organisation} />
                  <span className="shell-menu__org">
                    <span>{organisation.name}</span>
                    <span className="shell-menu__role">{organisation.status === "suspended" ? t("suspended") : roleName(a, organisation.role)}</span>
                  </span>
                </span>
              </MenuItem>
            ))}
            {partner === undefined && current?.partnerName != null && (
              <div className="shell-menu__note" role="presentation">
                {t("supportedBy", { partner: current.partnerName })}
              </div>
            )}
            {manager && <MenuItem onSelect={() => go(placePaths.organisation)}>{t("organisationSettings")}</MenuItem>}
            {me.installationAdmin === true && <MenuItem onSelect={() => go(`${placePaths.organisations}?new`)}>{t("newOrganisation")}</MenuItem>}
            {/* The partner's team access to a customer is the partner's to remove (W52, AWK-100), so it is not left here. */}
            {onLeave !== undefined && current !== undefined && current.source !== "partner" && <MenuItem onSelect={() => setLeaving("ask")}>{a("leave")}</MenuItem>}
          </Menu>
          <nav className="shell-nav" aria-label={t("navigation")} data-help="nav">
            {survey !== undefined ? (
              <>
                <a
                  href={inTemplate ? placePaths.templates : "/"}
                  className="shell-item shell-back"
                  onClick={(event) => {
                    event.preventDefault();
                    setDrawer(false);
                    if (inTemplate) {
                      onNavigate(placePaths.templates);
                    } else {
                      survey.onBack();
                    }
                  }}
                >
                  {icons.back}
                  <span>{t(inTemplate ? "allTemplates" : "allSurveys")}</span>
                </a>
                <div ref={setSlot} className="shell-survey" />
              </>
            ) : (
              <>
                {work.map(item)}
                <h2 className="shell-group">{t("library")}</h2>
                {library.map(item)}
                <AdministrationGroup
                  t={t}
                  id={adminId}
                  items={administration}
                  folded={installation.length}
                  item={item}
                  open={adminOpen}
                  onToggle={toggleAdmin}
                />
                {adminOpen && installation.length > 0 && (
                  <div className="shell-install">
                    <h3 className="shell-group shell-group--sub">{t("thisAskwerk")}</h3>
                    {installation.map(item)}
                  </div>
                )}
              </>
            )}
          </nav>
          <Menu
            label={a("account")}
            alignEnd={false}
            className="shell-me-menu"
            trigger={(props) => (
              <button type="button" className="shell-me" aria-label={a("accountMenu", { name: me.name })} {...props}>
                <span className="shell-me__avatar" aria-hidden="true">
                  {initialsOf(me.name)}
                </span>
                <span className="shell-me__who">
                  <b>{me.name}</b>
                  <span>{me.email}</span>
                </span>
              </button>
            )}
          >
            <MenuItem onSelect={() => (setDrawer(false), onOpenAccount())}>{a("accountAndSecurity")}</MenuItem>
            <MenuItem onSelect={() => void client.signOut().then(onSignedOut)}>{a("signOut")}</MenuItem>
          </Menu>
        </aside>
        <div className="shell-main">
          <header ref={setBarSlot} className="shell-bar" />
          <BarNavigate.Provider value={go}>
            <BarLocale.Provider value={locale}>
            <BarSlot.Provider value={barSlot}>
              <ShellTemplate.Provider value={setInTemplate}>
                <ShellSlot.Provider value={survey !== undefined ? slot : null}>{children}</ShellSlot.Provider>
              </ShellTemplate.Provider>
            </BarSlot.Provider>
            </BarLocale.Provider>
          </BarNavigate.Provider>
        </div>
        {help !== undefined && helpOpen && (
          <HelpPanel
            id={helpId}
            locale={locale}
            page={help.page}
            facts={mergeFacts(facts.bar, facts.page)}
            organisation={current?.name ?? ""}
            surveyId={help.surveyId}
            onNavigate={go}
            onClose={() => {
              setHelpOpen(false);
              // Back to the button that opened it.
              document.querySelector<HTMLButtonElement>(`[aria-controls="${CSS.escape(helpId)}"]`)?.focus();
            }}
          />
        )}
        {leaving === "ask" && onLeave !== undefined && (
          <ConfirmDialog
            title={a("leaveTitle")}
            text={a("leaveAsk", { organisation: current?.name ?? "" })}
            confirm={a("leaveButton")}
            cancel={a("leaveCancel")}
            onCancel={() => setLeaving(null)}
            onConfirm={() => void onLeave().then(() => setLeaving(null), (error: unknown) => setLeaving(refusal(error)))}
          />
        )}
        {leaving !== null && leaving !== "ask" && (
          <Dialog title={a("leaveTitle")} onClose={() => setLeaving(null)}>
            <p role="alert">{leaving === "last-owner" ? a("leaveRefused") : leaving === "from-partner" ? a("leaveFromPartner", { partner: current?.partnerName ?? "" }) : leaving === "managed-externally" ? a("leaveManaged") : a("leaveFailed")}</p>
            <DialogActions>
              <button type="button" className="auth__button" autoFocus onClick={() => setLeaving(null)}>
                {a("leaveCancel")}
              </button>
            </DialogActions>
          </Dialog>
        )}
      </div>
      </HelpContext.Provider>
    </ShellPreferences.Provider>
  );
}

type Refusal = "last-owner" | "from-partner" | "managed-externally" | "failed";

/** Why the server refused leaving, from its problem code. */
function refusal(error: unknown): Refusal {
  const code = error instanceof ApiError ? (error.problem as { code?: string } | undefined)?.code : undefined;

  return code === "last-owner" || code === "from-partner" || code === "managed-externally" ? code : "failed";
}

/** An organisation in the menu with its initials as a small mark (W52). */
/** An organisation's small mark (AWK-102): its logo when it has one, else its initials. */
function OrganisationMark({ className, organisation }: { className: string; organisation: { id: string; name: string; logo?: string | null } | undefined }) {
  return (
    <span className={organisation?.logo != null ? `${className} ${className}--logo` : className} aria-hidden="true">
      {organisation?.logo != null ? <img src={organisationLogoUrl(organisation.id, organisation.logo)} alt="" /> : initialsOf(organisation?.name ?? "?")}
    </span>
  );
}

function MarkedName({ name, note }: { name: string; note?: string }) {
  return (
    <span className="shell-menu__marked">
      <span className="shell-menu__mark" aria-hidden="true">
        {initialsOf(name)}
      </span>
      {note === undefined ? (
        name
      ) : (
        <span className="shell-menu__named">
          <span>{name}</span>
          <span className="shell-menu__note-line">{note}</span>
        </span>
      )}
    </span>
  );
}

/**
 * Whether Administration is open (W50, AWK-83): folded for people who never opened it and remembered per person on this
 * device; open while one of its places (or one of This Askwerk) is open, also when opened by search or address.
 */
function useAdministrationOpen(activeInside: boolean, storage: PreferenceStorage): [boolean, () => void] {
  const [remembered, remember] = useRememberedOpen("askwerk.sidebar.administration", false, storage);
  // Folding it while one of its places is open folds it for now, too.
  const [foldedNow, setFoldedNow] = useState(false);
  const open = remembered || (activeInside && !foldedNow);

  return [open, () => (remember(!open), setFoldedNow(open))];
}

/**
 * Administration's heading and places (W50, AWK-83). Folded, it counts its places and This Askwerk's, which fold with it
 * at the sidebar's foot.
 */
function AdministrationGroup({
  t,
  id,
  items,
  folded,
  item,
  open,
  onToggle,
}: {
  t: (key: ShellMessageKey) => string;
  id: string;
  items: Item[];
  /** This Askwerk's places, counted while folded. */
  folded: number;
  item: (each: Item) => ReactNode;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <h2 className="shell-group shell-group--fold">
        <button type="button" className="shell-fold" aria-expanded={open} aria-controls={id} onClick={onToggle}>
          <span className="shell-fold__marker" aria-hidden="true" />
          <span>{t("administration")}</span>
          {!open && (
            <>
              {" "}
              <span className="shell-fold__count">{items.length + folded}</span>
            </>
          )}
        </button>
      </h2>
      <div id={id} className="shell-fold__places" hidden={!open}>
        {open && items.map(item)}
      </div>
    </>
  );
}

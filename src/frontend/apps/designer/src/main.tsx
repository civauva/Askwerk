// SPDX-License-Identifier: AGPL-3.0-only
import "@askwerk/ui/tokens.css";
// Every look font, for the gallery and the Theme settings (AWK-143); the browser fetches only faces in use.
import "@askwerk/ui/theme-fonts.css";
import "./styles.css";
import { createApiKeysClient, createAuditClient, createAuthClient, createBackupsClient, createDiagnosticsClient, createInstallationAuditClient, createRestoreClient, createBridgesClient, createConnectionsClient, createContactsClient, type CreatedCustomer, createDevelopersClient, createDomainsClient, createFileDeliveriesClient, createInstallationClient, createMembersClient, createMessagesClient, createOAuthClientsClient, createOrganisationClient, createParticipantsClient, createPartnerClient, createReleasesClient, createResultsClient, createSignInSettingsClient, createSurveysClient, createThemesClient, createWebhooksClient, type SurveysClient } from "@askwerk/app-client";
import { pickLocale } from "@askwerk/schema";
import { beaconTransport, createTelemetry, installGlobalErrorHandlers, observeWebVitals } from "@askwerk/telemetry";
import { StrictMode, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { AccountApp, type HomeProps } from "./account/AccountApp";
import { AdministratorsPage, InstallationPage, OrganisationPage, OrganisationsPage } from "./admin/AdminPages";
import { AuditLogPage } from "./admin/AuditLogPage";
import { BackupsPage } from "./admin/BackupsPage";
import { DiagnosticsPage } from "./admin/DiagnosticsPage";
import { TemplatesPage } from "./admin/TemplatesPage";
import { FailureProvider } from "./shell/failure";
import { AppShell, placeOf } from "./shell/AppShell";
import { NotFoundPage, SurveyGate } from "./shell/NotFound";
import { helpPageOf } from "./help/pages";
import { designerApi } from "./designer/api";
import { Designer } from "./designer/Designer";
import { canEditSurveys } from "./account/roles";
import { ApiKeysPage } from "./apiKeys/ApiKeysPage";
import { DevelopersPage } from "./developers/DevelopersPage";
import { DropInPage } from "./developers/DropInPage";
import { DomainsPage } from "./domains/DomainsPage";
import { readHostLook, copyText } from "@askwerk/ui";
import { EmbeddedApp } from "./embed/EmbeddedApp";
import { LookPage } from "./look/LookPage";
import { MembersPage } from "./members/MembersPage";
import { ConnectPage } from "./connections/ConnectPage";
import { ConnectionsPage } from "./connections/ConnectionsPage";
import { ContactsOff, ContactsPage } from "./contacts/ContactsPage";
import { PlayOpens } from "./designer/Preview";
import { PlayPage } from "./workspace/PlayPage";
import { newId } from "./designer/ids";
import { SignInPage } from "./members/SignInPage";
import { MessagesPage } from "./messages/MessagesPage";
import { CustomersPage, offeredKits } from "./partners/CustomersPage";
import { ResultsPage } from "./results/ResultsPage";
import { UpdateOffer } from "./releases/UpdateOffer";
import { useReleases, type ReleasesState } from "./releases/useReleases";
import { WhatsNewDialog } from "./releases/WhatsNewDialog";
import { WhatsNewPage } from "./releases/WhatsNewPage";
import { SurveyListPage } from "./surveys/SurveyListPage";
import { ParticipantsPage, SharePage, SurveySettingsPage, type SurveyTab } from "./workspace";

const telemetry = createTelemetry({ service: "designer", transport: beaconTransport(), route: () => location.pathname });
installGlobalErrorHandlers(window, telemetry);
observeWebVitals(PerformanceObserver, telemetry);

const auth = createAuthClient({ telemetry });
const surveys = createSurveysClient({ telemetry });
const themes = createThemesClient({ telemetry });
const designer = designerApi(surveys, themes);
const messages = createMessagesClient({ telemetry });
const results = createResultsClient({ telemetry });
const domains = createDomainsClient({ telemetry });
const participants = createParticipantsClient({ telemetry });
const contacts = createContactsClient({ telemetry });
const connections = createConnectionsClient({ telemetry });
const fileDeliveries = createFileDeliveriesClient({ telemetry });
const bridges = createBridgesClient({ telemetry });
const apiKeys = createApiKeysClient({ telemetry });
const developers = createDevelopersClient({ telemetry });
const organisation = createOrganisationClient({ telemetry });
const installation = createInstallationClient({ telemetry });
const backups = createBackupsClient({ telemetry });
const diagnostics = createDiagnosticsClient({ telemetry });
const audit = createAuditClient({ telemetry });
const installationAudit = createInstallationAuditClient({ telemetry });
// Share → Embed → "Only on these sites" (AWK-13).
const embedSitesOf = (surveyId: string) => ({ load: () => domains.surveyEmbedding(surveyId), save: (origins: readonly string[]) => domains.setSurveyEmbedding(surveyId, origins) });
const members = createMembersClient({ telemetry });
const signInSettings = createSignInSettingsClient({ telemetry });
const webhooks = createWebhooksClient({ telemetry });
const oauthClients = createOAuthClientsClient({ telemetry });
// A partner and its customers (W52, AWK-85).
const partners = createPartnerClient({ telemetry });
// Versions and release notes (W51, AWK-84).
const releases = createReleasesClient({ telemetry });
// The invitation as people get it, drawn by the server (AWK-7).
const previewInvitation = (surveyId: string, language: string) => messages.preview("invitation", { surveyId, language }).then(({ subject, text }) => ({ subject, text }));
const previewEmail = (surveyId: string, language: string) => messages.preview("invitation", { surveyId, language }).then(({ html }) => html);

/** Saves a file the browser made, e.g. a QR code, as a download. */
function saveFile(name: string, file: Blob) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Where the survey list was (?page=2&sort=title), so going back from a survey returns there (W13 A). */
let listQuery = "";
// The person's demo switch (W48, AWK-78) once changed here, so coming back to the list keeps it without a reload.
let demosShown: boolean | undefined;
// A customer just made (W52): the page says so after the organisation menu was read again.
let createdCustomer: { name: string; answer: CreatedCustomer } | null = null;
// The organisation this page load has already landed in (W53, AWK-86): signing in and switching load the page anew.
let landedIn: string | null = null;

/** The addresses that open the survey list; any other unknown one says "Page not found". */
const listPaths = new Set(["/", "/index.html", "/customers", "/reset-password"]);

/** Signed in: every page inside the app's sidebar (AWK-38, W29); a survey's screens step into it. */
function Home(props: HomeProps) {
  const { me, locale, client: authClient, path, onNavigate, onSignedOut, onSwitched, onOpenAccount } = props;
  // The Contacts count in the sidebar (W35), once the Contacts page has read it.
  const [contactsCount, setContactsCount] = useState<number | null>(null);
  // The running version under the person, What's new once per version, the history (W51, AWK-84).
  const versions = useReleases(releases, locale, me.seenVersion ?? null);
  // An organisation with customers opens on All customers right after signing in or switching to it (W53, AWK-86);
  // its own surveys stay one click away.
  useEffect(() => {
    const current = me.organisations.find((organisation) => organisation.id === me.currentOrganisationId);

    if (current === undefined || landedIn === current.id) {
      return;
    }

    landedIn = current.id;

    if (path === "/" && current.isPartner === true) {
      onNavigate("/customers");
    }
  }, [me, path, onNavigate]);
  const shell = (page: ReactNode, survey?: { onBack: () => void }) => (
    <FailureProvider locale={locale}>
    <PlayOpens.Provider value={me.playOpens === "panel" ? "panel" : "tab"}>
    <AppShell
      client={authClient}
      locale={locale}
      me={me}
      active={placeOf(path)}
      onNavigate={onNavigate}
      onSignedOut={onSignedOut}
      onSwitched={onSwitched}
      onOpenAccount={onOpenAccount}
      onLeave={() => members.remove(me.id).then(onSwitched)}
      {...(survey !== undefined && { survey })}
      {...(contactsCount === null ? {} : { counts: { contacts: contactsCount } })}
      {...(versions.line !== null && { version: versions.line })}
      help={{ page: helpPageOf(path), surveyId: /^\/surveys\/([^/?]+)/.exec(path)?.[1] === undefined ? null : decodeURIComponent(/^\/surveys\/([^/?]+)/.exec(path)![1]!) }}
    >
      {page}
    </AppShell>
    </PlayOpens.Provider>
    </FailureProvider>
  );

  return (
    <>
      <Pages {...props} shell={shell} onContactsCount={setContactsCount} versions={versions} />
      <UpdateOffer read={releases.runningVersion} locale={locale} />
      {versions.whatsNew !== null && path !== "/whats-new" && (
        <WhatsNewDialog
          {...versions.whatsNew}
          locale={locale}
          onClose={versions.markSeen}
          onSeeAll={() => {
            versions.markSeen();
            onNavigate("/whats-new");
          }}
        />
      )}
    </>
  );
}

function Pages({ me, locale, path, onNavigate, onSwitched, onMeChanged = onSwitched, shell, onContactsCount, client: authClient, versions }: HomeProps & { shell: (page: ReactNode, survey?: { onBack: () => void }) => ReactNode; onContactsCount: (count: number) => void; versions: ReleasesState }) {
  // "?publish" opens Questions with the publish checks, from Settings → Status (W57); a reload opens Questions only.
  // Contacts can be off (W59); a partner decides for its customers.
  const contactsOn = me.organisations.find((organisation) => organisation.id === me.currentOrganisationId)?.contactsOn !== false;
  // "?person=…" opens one person: their response in Results, their panel in Participants (AWK-136, W75).
  const [, surveyId, view, publish] = /^\/surveys\/([^/?]+)(?:\/(look|share|results|participants|survey-settings|play))?(\?publish|\?person=[^/]*)?$/.exec(path) ?? [];

  if (surveyId !== undefined) {
    const id = decodeURIComponent(surveyId);

    // A survey the server does not know says so (AWK-99).
    return (
      <SurveyGate key={id} surveys={surveys} surveyId={id} notFound={shell(<NotFoundPage locale={locale} kind="survey" onBack={() => onNavigate("/")} />)}>
        {surveyScreen(id)}
      </SurveyGate>
    );
  }

  function surveyScreen(id: string) {
    const canEdit = canEditSurveys(me);
    const at = (other: string) => `/surveys/${encodeURIComponent(other)}`;
    // One bar and one row of tabs on every screen of a survey (AWK-29, W17, W23); Questions and Look live in the editor.
    const onTab = (tab: SurveyTab) => onNavigate(tab === "build" ? at(id) : tab === "settings" ? `${at(id)}/look` : `${at(id)}/${tab}`);
    const navigation = { surveys, surveyId: id, locale, canEdit, onTab, onBack: () => onNavigate(`/${listQuery}`), onOpenSurvey: (other: string) => onNavigate(at(other)), onTemplates: () => onNavigate("/templates"), onPublish: () => onNavigate(`${at(id)}?publish`) };
    const inSurvey = (page: ReactNode) => shell(page, { onBack: navigation.onBack });
    const preview = (language: string) => previewInvitation(id, language);
    const address = new URLSearchParams(location.search);
    const onePerson = address.get("person") ?? undefined;
    const response = address.get("response") ?? undefined;
    const answers = {
      loadResponse: (responseId: string) => results.response(id, responseId),
      onSeeAnswers: (participantId: string, responseId: string) => onNavigate(`${at(id)}/results?person=${encodeURIComponent(participantId)}&response=${encodeURIComponent(responseId)}`),
    };

    // Play in a tab of its own: the preview filling the window, without the app around it.
    if (view === "play") {
      return <PlayPage key={id} surveys={surveys} surveyId={id} locale={locale} />;
    }

    // Analysts and viewers read a survey's Results and Participants; only editors get the editor and Share (AWK-27, W17).
    if (view === "participants") {
      return inSurvey(<ParticipantsPage key={id} {...navigation} participants={participants} {...(contactsOn ? { contacts } : {})} preview={preview} initialPerson={onePerson} {...answers} />);
    }

    if (view === "survey-settings") {
      return inSurvey(<SurveySettingsPage key={id} {...navigation} />);
    }

    if (view === "share" && canEdit) {
      return inSurvey(<SharePage key={id} {...navigation} participants={participants} preview={preview} saveFile={saveFile} embedSites={embedSitesOf} />);
    }

    return inSurvey(
      (view === undefined || view === "look") && canEdit ? (
        <Designer key={id} api={designer} surveyId={id} initialLocale={locale} newId={() => newId()} onBack={navigation.onBack} onTab={onTab} onOpenSurvey={navigation.onOpenSurvey} onTemplates={navigation.onTemplates} participants={participants} previewInvitation={previewInvitation} previewEmail={previewEmail} initialLook={view === "look"} initialPublish={view === undefined && publish !== undefined} />
      ) : (
        <ResultsPage
          key={id}
          client={results}
          {...navigation}
          personFields={surveys.personFields}
          surveyLink={`${location.origin}/s/${encodeURIComponent(id)}`}
          person={onePerson === undefined ? undefined : { participantId: onePerson, responseId: response }}
          onOpenPerson={(participantId) => onNavigate(`${at(id)}/participants?person=${encodeURIComponent(participantId)}`)}
          onPerson={(chosen) => chosen === null && history.replaceState(null, "", `${at(id)}/results`)}
        />
      ),
    );
  }


  if (path === "/whats-new") {
    return shell(<WhatsNewPage releases={versions.releases} locale={locale} onOpened={versions.markSeen} />);
  }

  if (path === "/templates") {
    return shell(
      <TemplatesPage
        client={surveys}
        locale={locale}
        canEdit={canEditSurveys(me)}
        userId={me.id}
        organisation={me.organisations.find((organisation) => organisation.id === me.currentOrganisationId)?.name ?? ""}
        onOpen={(id) => onNavigate(`/surveys/${encodeURIComponent(id)}`)}
      />,
    );
  }

  const current = me.organisations.find((organisation) => organisation.id === me.currentOrganisationId);

  if ((path === "/customers" || path === "/customers?new") && current?.isPartner === true) {
    const justCreated = createdCustomer;
    createdCustomer = null;

    return shell(
      <CustomersPage
        client={partners}
        locale={locale}
        partner={current.name}
        startNew={path.endsWith("?new")}
        justCreated={justCreated}
        onOpen={(customerId) => void authClient.switchOrganisation(customerId).then(onSwitched)}
        onCreated={(answer, name) => {
          createdCustomer = { name, answer };
          // The organisation menu reads the new customer.
          onNavigate("/customers");
        }}
        library={() =>
          Promise.all([surveys.listTemplates(), themes.list()]).then(([kits, all]) => {
            const own = all.filter((theme) => theme.from == null);

            return { kits: offeredKits(kits), themes: own.length, defaultTheme: own.find((theme) => theme.isDefault)?.name ?? null };
          })
        }
      />,
    );
  }

  if (path === "/organisation") {
    return shell(<OrganisationPage client={organisation} members={members} locale={locale} onDeleted={onSwitched} onContactsChanged={onMeChanged} onRenamed={onMeChanged} />);
  }

  if (path.startsWith("/installation/organisations")) {
    return shell(<OrganisationsPage client={installation} locale={locale} startNew={path.endsWith("?new")} />);
  }

  if (path === "/installation/administrators") {
    return shell(<AdministratorsPage client={installation} locale={locale} />);
  }

  if (path === "/installation/audit") {
    return shell(<AuditLogPage client={installationAudit} locale={locale} scope="installation" onNavigate={onNavigate} />);
  }

  if (path === "/audit") {
    return shell(<AuditLogPage client={audit} locale={locale} scope="organisation" onNavigate={onNavigate} />);
  }

  if (path === "/installation/diagnostics") {
    return shell(<DiagnosticsPage client={diagnostics} locale={locale} />);
  }

  if (path === "/installation/backups") {
    return shell(<BackupsPage client={backups} locale={locale} />);
  }

  if (path === "/installation") {
    return shell(<InstallationPage client={installation} locale={locale} />);
  }

  if (path === "/developers/drop-in") {
    return shell(<DropInPage domains={domains} locale={locale} onNavigate={onNavigate} writeClipboard={copyText} />);
  }

  if (path === "/developers" || path.startsWith("/developers?")) {
    const role = me.organisations.find((organisation) => organisation.id === me.currentOrganisationId)?.role;

    return (
      shell(
        <DevelopersPage client={developers} locale={locale} canManageKeys={role === "owner" || role === "admin"} onOpenApiKeys={() => onNavigate("/api-keys")} onOpenDropIn={() => onNavigate("/developers/drop-in")} initialGuide={new URLSearchParams(location.search).get("guide")} />
      )
    );
  }

  if (path === "/messages") {
    return (
      shell(
        <MessagesWithSurveys surveys={surveys} locale={locale} />
      )
    );
  }

  if (path === "/domains") {
    return (
      shell(
        <DomainsPage client={domains} locale={locale} />
      )
    );
  }

  if (path === "/contacts" && !contactsOn) {
    return shell(<ContactsOff locale={locale} partner={me.organisations.find((organisation) => organisation.id === me.currentOrganisationId)?.partnerName ?? null} />);
  }

  if (path === "/contacts") {
    return shell(<ContactsPage client={contacts} participants={participants} surveys={surveys} locale={locale} canEdit={canEditSurveys(me)} canErase={["owner", "admin"].includes(me.organisations.find((organisation) => organisation.id === me.currentOrganisationId)?.role ?? "")} onCount={onContactsCount} saveFile={saveFile} />);
  }

  if (path === "/connections") {
    return shell(
      <ConnectionsPage
        client={connections}
        fileDeliveries={fileDeliveries}
        participants={participants}
        bridges={bridges}
        surveys={surveys}
        initialTab={(["files", "bridges"] as const).find((tab) => tab === new URLSearchParams(location.search).get("tab")) ?? "systems"}
        locale={locale}
        onNavigate={onNavigate}
        writeClipboard={copyText}
      />,
    );
  }

  if (path === "/connections/new") {
    return shell(<ConnectPage client={connections} surveys={surveys} locale={locale} onNavigate={onNavigate} writeClipboard={copyText} />);
  }

  if (path === "/members") {
    return (
      shell(
        <MembersPage
          client={members}
          locale={locale}
          organisation={current?.name ?? ""}
          partner={partners}
          isPartner={current?.isPartner === true && (current.role === "owner" || current.role === "admin")}
          onPartnershipEnded={onSwitched}
        />
      )
    );
  }

  if (path === "/sign-in-settings") {
    return (
      shell(
        <SignInPage client={signInSettings} locale={locale} />
      )
    );
  }

  if (path === "/api-keys" || path.startsWith("/api-keys?")) {
    return (
      shell(
        <ApiKeysPage client={apiKeys} webhooks={webhooks} oauthClients={oauthClients} locale={locale} makeConnection={(kind, id) => connections.adopt(kind, id).then(() => onNavigate("/connections"))}
          initialTab={new URLSearchParams(location.search).get("tab")}
          onTab={(tab) => history.replaceState(null, "", tab === "keys" ? "/api-keys" : `/api-keys?tab=${tab}`)}
        />
      )
    );
  }

  // "/look?theme=…" opens on that theme (W49c).
  if (path === "/look" || path.startsWith("/look?")) {
    return (
      shell(
        <LookPage client={themes} locale={locale} initialThemeId={new URLSearchParams(location.search).get("theme")} />
      )
    );
  }

  // Any other address has no page (AWK-99): it says so instead of landing on Surveys.
  if (!listPaths.has(path.split("?")[0]!)) {
    return shell(<NotFoundPage locale={locale} onBack={() => onNavigate("/")} />);
  }

  return shell(
      <SurveyListPage
        client={surveys}
        me={me}
        locale={locale}
        onOpen={(id) => onNavigate(`/surveys/${encodeURIComponent(id)}${canEditSurveys(me) ? "" : "/results"}`)}
        onOpenResults={(id) => onNavigate(`/surveys/${encodeURIComponent(id)}/results`)}
        address={location.search}
        showDemos={demosShown ?? me.showDemos !== false}
        saveDemos={(show) => {
          demosShown = show;

          return authClient.saveDemos(show);
        }}
        onAddress={(query) => {
          listQuery = query;
          history.replaceState(null, "", `/${query}`);
        }}
      />,
  );
}

/** The Messages page with the organisation's surveys for its preview (published first, as respondents get them). */
function MessagesWithSurveys({ surveys: client, locale }: { surveys: SurveysClient; locale: HomeProps["locale"] }) {
  const [list, setList] = useState<{ id: string; title: string }[] | null>(null);

  useEffect(() => {
    client.list({}).then(
      (answer) => setList([...answer.items].sort((a, b) => Number(b.status === "published") - Number(a.status === "published")).map(({ id, title }) => ({ id, title }))),
      () => setList([]),
    );
  }, [client]);

  return list === null ? null : <MessagesPage client={messages} surveys={list} locale={locale} />;
}

const root = createRoot(document.getElementById("root")!);

if (import.meta.env.DEV && location.pathname === "/dev/controls") {
  const { ControlsPreview } = await import("./dev/ControlsPreview");
  root.render(
    <StrictMode>
      <ControlsPreview />
    </StrictMode>,
  );
} else if (import.meta.env.DEV && location.pathname === "/dev/designer") {
  const { DesignerPreview } = await import("./dev/DesignerPreview");
  root.render(
    <StrictMode>
      <DesignerPreview />
    </StrictMode>,
  );
} else if (/^\/embed\/(designer|results|list|result|person)$/.test(location.pathname)) {
  // The designer, Results, the survey list or one key result inside a host product (AWK-13, W37): the token is used
  // once, so it leaves the address at once; the host's look comes in the #look=… part.
  const query = new URLSearchParams(location.search);
  const look = readHostLook(location.hash);
  const view = location.pathname.slice("/embed/".length) as "designer" | "results" | "list" | "result" | "person";
  const token = query.get("token") ?? "";
  query.delete("token");
  history.replaceState(null, "", `${location.pathname}${query.size > 0 ? `?${query.toString()}` : ""}`);
  root.render(
    <StrictMode>
      <EmbeddedApp
        token={token}
        view={view}
        question={query.get("question")}
        look={look}
        lang={query.get("lang")}
        telemetry={telemetry}
        post={(event) => window.parent.postMessage(event, "*")}
        saveFile={saveFile}
      />
    </StrictMode>,
  );
} else {
  root.render(
    <StrictMode>
      <AccountApp
        client={auth}
        initialLocale={pickLocale(navigator.languages)}
        location={{ pathname: location.pathname, search: location.search }}
        navigate={(path) => history.replaceState(null, "", path)}
        home={Home}
        members={members}
        restore={createRestoreClient({ telemetry })}
        baseAddress={location.origin}
        timeZone={Intl.DateTimeFormat().resolvedOptions().timeZone}
      />
    </StrictMode>,
  );
}

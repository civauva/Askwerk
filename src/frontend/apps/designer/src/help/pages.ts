// SPDX-License-Identifier: AGPL-3.0-only
// The pages Help knows (AWK-128, W72): one help entry each, in docs/user/help/<page>.md and <page>.de.md.

export const helpPages = [
  "page",
  "surveys",
  "survey.questions",
  "survey.look",
  "survey.share",
  "survey.participants",
  "survey.results",
  "survey.settings",
  "templates",
  "contacts",
  "themes",
  "messages",
  "organisation",
  "members",
  "connections",
  "connections.new",
  "sign-in",
  "domains",
  "developers",
  "developers.drop-in",
  "api-keys",
  "audit",
  "customers",
  "whats-new",
  "installation.organisations",
  "installation.administrators",
  "installation",
  "installation.backups",
  "installation.diagnostics",
  "installation.audit",
] as const;

export type HelpPage = (typeof helpPages)[number];

/** The addresses of the pages outside a survey; the query only picks something on the page. */
const addresses: Record<string, HelpPage> = {
  "/": "surveys",
  "/index.html": "surveys",
  "/customers": "customers",
  "/templates": "templates",
  "/contacts": "contacts",
  "/look": "themes",
  "/messages": "messages",
  "/organisation": "organisation",
  "/members": "members",
  "/connections": "connections",
  "/connections/new": "connections.new",
  "/sign-in-settings": "sign-in",
  "/domains": "domains",
  "/developers": "developers",
  "/developers/drop-in": "developers.drop-in",
  "/api-keys": "api-keys",
  "/audit": "audit",
  "/whats-new": "whats-new",
  "/installation/organisations": "installation.organisations",
  "/installation/administrators": "installation.administrators",
  "/installation": "installation",
  "/installation/backups": "installation.backups",
  "/installation/diagnostics": "installation.diagnostics",
  "/installation/audit": "installation.audit",
};

const surveyTabs: Record<string, HelpPage> = {
  "": "survey.questions",
  look: "survey.look",
  share: "survey.share",
  participants: "survey.participants",
  results: "survey.results",
  "survey-settings": "survey.settings",
};

/** The help page of an address; "page" (help in general) for one Help has no entry for. */
export function helpPageOf(address: string): HelpPage {
  const path = address.split(/[?#]/)[0]!;
  const survey = /^\/surveys\/[^/]+(?:\/([a-z-]+))?$/.exec(path);

  if (survey !== null) {
    return surveyTabs[survey[1] ?? ""] ?? "page";
  }

  return addresses[path.startsWith("/installation/organisations") ? "/installation/organisations" : path] ?? "page";
}

/** Where Go there leads: a page outside a survey by its address, a survey's screen inside the survey that is open. */
export function addressOf(page: HelpPage, surveyId: string | null): string | null {
  if (page.startsWith("survey.")) {
    if (surveyId === null) {
      return "/";
    }

    const tab = Object.entries(surveyTabs).find(([, each]) => each === page)?.[0] ?? "";

    return `/surveys/${encodeURIComponent(surveyId)}${tab === "" ? "" : `/${tab}`}`;
  }

  return Object.entries(addresses).find(([, each]) => each === page)?.[0] ?? null;
}

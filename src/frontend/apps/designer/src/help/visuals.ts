// SPDX-License-Identifier: AGPL-3.0-only
// The pictures of Help (AWK-128, W72g): each page's own sidebar icon, an icon for each task and each guide article.
// Only drawings from shell/icons; the words stay in docs/user.
import type { IconName } from "../shell/icons";
import type { HelpPage } from "./pages";

const pages: Record<HelpPage, IconName> = {
  page: "help",
  surveys: "surveys",
  "survey.questions": "surveys",
  "survey.look": "look",
  "survey.share": "send",
  "survey.participants": "members",
  "survey.results": "chart",
  "survey.settings": "gear",
  templates: "templates",
  contacts: "contacts",
  themes: "look",
  messages: "messages",
  organisation: "organisation",
  members: "members",
  connections: "connections",
  "connections.new": "connections",
  "sign-in": "signIn",
  domains: "domains",
  developers: "developers",
  "developers.drop-in": "developers",
  "api-keys": "key",
  audit: "audit",
  customers: "organisations",
  "whats-new": "spark",
  "installation.organisations": "organisations",
  "installation.administrators": "administrators",
  installation: "installation",
  "installation.backups": "backups",
  "installation.diagnostics": "diagnostics",
  "installation.audit": "audit",
};

/** The page's own icon, as in the sidebar. */
export function pageIcon(page: HelpPage): IconName {
  return pages[page];
}

/** What a control does, read from its name: the first rule whose words it has. */
const tasks: [RegExp, IconName][] = [
  [/^(more-settings|.*logic|.*condition)/, "branch"],
  [/(^|-)(add|new|create|invite)(-|$)|organisations-new/, "plus"],
  [/settings|defaults|options|more$|roles?$|permissions/, "sliders"],
  [/language|translat/, "globe"],
  [/preview|try|first-call/, "play"],
  [/publish|send|share-(link|ways)|reminders/, "send"],
  [/search|find/, "search"],
  [/filter|chips|states/, "filter"],
  [/export|download|pdf/, "download"],
  [/import|upload|logo/, "upload"],
  [/key|password|handover|oidc|ldap|provisioning|accounts/, "key"],
  [/delete|erase/, "trash"],
  [/copy|code/, "copy"],
  [/email|message/, "messages"],
  [/embed|domain|address|base-url|records|primary/, "domains"],
  [/qr|link/, "link"],
  [/connect|answers-to|steps|goals/, "connections"],
  [/look|theme|style|gallery/, "look"],
  [/results|funnel|cards|total|counts/, "chart"],
  [/backups|save/, "backups"],
  [/audit|verify|check/, "audit"],
  [/status|state|work|hour|refresh/, "diagnostics"],
  [/schedule|closing-date|time-zone/, "clock"],
  [/members|people|participants|contact|administrators|customer|ownership|transfer/, "members"],
  [/name|title|editor|text|question-settings|placeholders/, "pencil"],
  [/release|version/, "spark"],
  [/list|outline|view|nav|tabs|parts|canvas|row|tiles|lead|docs|guides|components|kinds/, "list"],
];

export function taskIcon(target: string): IconName {
  return tasks.find(([words]) => words.test(target))?.[1] ?? "target";
}

const articles: Record<string, IconName> = {
  "api-keys": "key",
  "audit-log": "audit",
  backups: "backups",
  connections: "connections",
  contacts: "contacts",
  customers: "organisations",
  developers: "developers",
  diagnostics: "diagnostics",
  domains: "domains",
  import: "upload",
  installation: "installation",
  kits: "templates",
  looks: "look",
  members: "members",
  messages: "messages",
  organisation: "organisation",
  participants: "members",
  privacy: "administrators",
  results: "chart",
  sharing: "send",
  "sign-in": "signIn",
  "survey-settings": "gear",
  surveys: "surveys",
  theme: "look",
  versions: "spark",
};

/** The icon of a guide article, from a section's id ("participants.de.md#send-reminders"). */
export function articleIcon(id: string): IconName {
  return articles[id.split("#")[0]!.replace(/(\.de)?\.md$/, "")] ?? "book";
}

/**
 * A section's closing line after its numbered steps is what is good to know (W72g B): it is drawn as a tip. The body
 * without that line, and the line; null when the section does not end that way.
 */
export function splitTip(body: string): { body: string; tip: string | null } {
  const blocks = body.replace(/\r\n/g, "\n").trim().split(/\n\s*\n/);
  const last = blocks.at(-1) ?? "";
  const before = blocks.at(-2) ?? "";

  if (blocks.length < 2 || !/^\s*\d+\. /.test(before) || /^(\s*([-*]|\d+\.) |#|\||!\[|```|<!--)/.test(last)) {
    return { body, tip: null };
  }

  return { body: blocks.slice(0, -1).join("\n\n"), tip: last.replace(/\s*\n\s*/g, " ") };
}

/** The first picture of a section (W72g B: the spot), lifted out of its text: ![alt](images/x.png). */
export function splitPicture(body: string): { body: string; picture: { alt: string; file: string } | null } {
  const found = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/m.exec(body);

  if (found === null) {
    return { body, picture: null };
  }

  return { body: body.replace(found[0], "").replace(/\n{3,}/g, "\n\n"), picture: { alt: found[1]!, file: found[2]! } };
}

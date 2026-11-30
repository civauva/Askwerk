// SPDX-License-Identifier: AGPL-3.0-only
import type { Catalogs } from "@askwerk/schema";

const en = {
  ready: "Askwerk {version} is ready.",
  readyText: "Load it now; your work is saved. Or carry on and it loads the next time you open Askwerk.",
  load: "Load {version}",
  later: "Later",
  whatsNew: "What's new",
  whatsNewKicker: "What's new · Version {version} · {date}",
  earlierOne: "and 1 earlier version",
  earlierMany: "and {count} earlier versions",
  seeAll: "See all versions",
  gotIt: "Got it",
  enlarge: "Enlarge screenshot: {name}",
  screenshotOf: "{number} / {count}",
  previous: "Previous screenshot",
  next: "Next screenshot",
  close: "Close",
  lead: "Every version of this Askwerk, newest first. You run version {version}.",
  leadDevelopment: "Every version of this Askwerk, newest first. You run a development build.",
  versions: "Versions",
  yourVersion: "your version",
  fixed: "Fixed:",
  fixesOne: "· 1 fix",
  fixesMany: "· {count} fixes",
  empty: "No release notes yet. They appear here with the next version.",
} as const;

export type ReleasesMessageKey = keyof typeof en;

export const releasesMessages: Catalogs<ReleasesMessageKey> = {
  en,
  de: {
    ready: "Askwerk {version} ist bereit.",
    readyText: "Jetzt laden; Ihre Arbeit ist gespeichert. Oder weiterarbeiten, dann lädt es beim nächsten Öffnen von Askwerk.",
    load: "{version} laden",
    later: "Später",
    whatsNew: "Neuigkeiten",
    whatsNewKicker: "Neuigkeiten · Version {version} · {date}",
    earlierOne: "und 1 frühere Version",
    earlierMany: "und {count} frühere Versionen",
    seeAll: "Alle Versionen",
    gotIt: "Verstanden",
    enlarge: "Bildschirmfoto vergrößern: {name}",
    screenshotOf: "{number} / {count}",
    previous: "Vorheriges Bildschirmfoto",
    next: "Nächstes Bildschirmfoto",
    close: "Schließen",
    lead: "Jede Version dieses Askwerk, die neueste zuerst. Sie nutzen Version {version}.",
    leadDevelopment: "Jede Version dieses Askwerk, die neueste zuerst. Sie nutzen eine Entwicklungsversion.",
    versions: "Versionen",
    yourVersion: "Ihre Version",
    fixed: "Behoben:",
    fixesOne: "· 1 Korrektur",
    fixesMany: "· {count} Korrekturen",
    empty: "Noch keine Versionshinweise. Sie erscheinen hier mit der nächsten Version.",
  },
};

// SPDX-License-Identifier: AGPL-3.0-only
import type { Catalogs } from "@askwerk/schema";

/** Contacts (W35): what failed, as the title of its toast (W71, AWK-129). The page's other texts are in peopleMessages. */
const en = {
  groupNotMade: "The group was not made",
  groupNotDeleted: "The group was not deleted",
  notRemoved: "The contacts were not removed",
  notGrouped: "The contacts were not added to the group",
  notExported: "The contacts were not exported",
  notSaved: "The contact was not saved",
  notInvited: "The contacts were not invited",
} as const;

export type ContactsMessageKey = keyof typeof en;

export const contactsMessages: Catalogs<ContactsMessageKey> = {
  en,
  de: {
    groupNotMade: "Die Gruppe wurde nicht angelegt",
    groupNotDeleted: "Die Gruppe wurde nicht gelöscht",
    notRemoved: "Die Kontakte wurden nicht entfernt",
    notGrouped: "Die Kontakte wurden nicht zur Gruppe hinzugefügt",
    notExported: "Die Kontakte wurden nicht exportiert",
    notSaved: "Der Kontakt wurde nicht gespeichert",
    notInvited: "Die Kontakte wurden nicht eingeladen",
  },
};

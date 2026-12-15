// SPDX-License-Identifier: AGPL-3.0-only
import type { Catalogs } from "@askwerk/schema";

/** Erase a person (W65, AWK-113). */
const en = {
  open: "Erase a person…",
  title: "Erase a person's data",
  lead: "When someone asks to be forgotten: their email address, or the ID your other system knows them by.",
  who: "Email or External ID",
  found: "What Askwerk holds about them",
  contact: "contact",
  oneResponse: "1 response",
  manyResponses: "{count} responses",
  oneFile: "1 file",
  manyFiles: "{count} files",
  invitationsOne: "Invitation to 1 survey",
  invitations: "Invitations to {count} surveys",
  nothing: "Nothing found for this email or ID.",
  removePerson: "Also remove them from Contacts and from the people of every survey",
  note: "Anonymous responses cannot be found and stay. Backups made before today still hold the data until they are replaced. The audit log records only how much was erased.",
  eraseOne: "Erase 1 response",
  eraseMany: "Erase {count} responses",
  eraseOneAndContact: "Erase 1 response and the contact",
  eraseManyAndContact: "Erase {count} responses and the contact",
  eraseContact: "Remove the contact",
  erasedOne: "Erased. 1 response is gone.",
  erased: "Erased. {count} responses are gone.",
  notLookedUp: "Nothing was looked up",
  notErased: "The data was not erased",
  cancel: "Cancel",
} as const;

export type EraseMessageKey = keyof typeof en;

export const eraseMessages: Catalogs<EraseMessageKey> = {
  en,
  de: {
    open: "Person löschen…",
    title: "Daten einer Person löschen",
    lead: "Wenn jemand vergessen werden möchte: die E-Mail-Adresse oder die ID, unter der Ihr anderes System die Person kennt.",
    who: "E-Mail oder externe ID",
    found: "Was Askwerk über die Person speichert",
    contact: "Kontakt",
    oneResponse: "1 Antwort",
    manyResponses: "{count} Antworten",
    oneFile: "1 Datei",
    manyFiles: "{count} Dateien",
    invitationsOne: "Einladung zu 1 Umfrage",
    invitations: "Einladungen zu {count} Umfragen",
    nothing: "Zu dieser E-Mail oder ID wurde nichts gefunden.",
    removePerson: "Auch aus den Kontakten und aus den Personen jeder Umfrage entfernen",
    note: "Anonyme Antworten lassen sich nicht finden und bleiben. Sicherungen von vor heute enthalten die Daten, bis sie ersetzt werden. Das Protokoll hält nur fest, wie viel gelöscht wurde.",
    eraseOne: "1 Antwort löschen",
    eraseMany: "{count} Antworten löschen",
    eraseOneAndContact: "1 Antwort und den Kontakt löschen",
    eraseManyAndContact: "{count} Antworten und den Kontakt löschen",
    eraseContact: "Kontakt entfernen",
    erasedOne: "Gelöscht. 1 Antwort ist entfernt.",
    erased: "Gelöscht. {count} Antworten sind entfernt.",
    notLookedUp: "Es wurde nichts nachgeschlagen",
    notErased: "Die Daten wurden nicht gelöscht",
    cancel: "Abbrechen",
  },
};

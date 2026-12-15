// SPDX-License-Identifier: AGPL-3.0-only
import { createRequest, type AppClientOptions } from "./client";
import type { components } from "./schema";

type Schemas = components["schemas"];

export type OrganisationDetails = Schemas["OrganisationDetails"];
export type InstallationInfo = Schemas["InstallationResponse"];
export type InstallationOrganisation = Omit<Schemas["InstallationOrganisation"], "status"> & { status: "active" | "suspended" | "deleted" };
export type RemovalCounts = Schemas["RemovalCounts"];
export type InstallationChange = Schemas["ChangeInstallationRequest"];
export type InstallationEmail = Schemas["InstallationEmailRequest"];
export type InstallationOrganisations = Omit<Schemas["InstallationOrganisationList"], "items"> & { items: InstallationOrganisation[] };
export type CreatedOrganisation = Schemas["CreatedOrganisationResponse"];
export type InstallationAdministrator = Schemas["InstallationAdministrator"];
/** What a retention period deletes tonight (W65, AWK-113). */
export type RetentionPreview = Schemas["RetentionPreview"];
/** The periods responses may be kept for, in months (W65); null keeps them. */
export const keepResponsesChoices = [6, 12, 24, 36] as const;

/** Administration → Organisation (AWK-38): the organisation chosen in the session. */
export interface OrganisationClient {
  get(): Promise<OrganisationDetails>;
  /** 400 at the field: name-required, slug-invalid, slug-taken. */
  change(name: string, slug: string): Promise<void>;
  transfer(userId: string): Promise<void>;
  remove(): Promise<void>;
  /** Contacts on or off (W59); 409 set-by-partner for a customer of a partner. */
  setContacts(on: boolean): Promise<void>;
  /** Uploads an image and makes it the organisation's logo (AWK-102); 400 at file: file-too-large, file-type-not-allowed. */
  uploadLogo(file: File): Promise<void>;
  /** Removes the organisation's logo (AWK-102). */
  removeLogo(): Promise<void>;
  /** What keeping responses for these months deletes tonight (W65, AWK-113); owners. */
  previewRetention(keepMonths: number | null): Promise<RetentionPreview>;
  /** How long responses are kept: 6, 12, 24 or 36 months, or null for as long as the survey exists (W65); owners. */
  setRetention(keepMonths: number | null): Promise<void>;
}

/** Where an organisation's logo is (AWK-102), for its members; the logo's id makes a new logo a new address. */
export function organisationLogoUrl(organisationId: string, logo: string): string {
  return `/api/app/organisation/logos/${encodeURIComponent(organisationId)}?v=${encodeURIComponent(logo)}`;
}

/** Administration → This Askwerk (AWK-38): installation administrators only, 403 for everyone else. */
export interface InstallationClient {
  info(): Promise<InstallationInfo>;
  organisations(): Promise<InstallationOrganisations>;
  createOrganisation(name: string, slug: string, ownerEmail: string): Promise<CreatedOrganisation>;
  suspend(organisationId: string): Promise<void>;
  resume(organisationId: string): Promise<void>;
  deleteOrganisation(organisationId: string): Promise<void>;
  /** Opens a deleted organisation again while its data is there (AWK-39). */
  restore(organisationId: string): Promise<void>;
  /** What removing a deleted organisation's data takes away (AWK-39). */
  removal(organisationId: string): Promise<RemovalCounts>;
  /** Removes a deleted organisation's data now; its short name confirms it (AWK-39). */
  removeData(organisationId: string, slug: string): Promise<void>;
  /** Saves the installation's name, defaults and email (AWK-39). */
  change(settings: InstallationChange): Promise<void>;
  /** Sends a test email to the signed-in administrator; resolves to the address (AWK-39). */
  testEmail(email: InstallationEmail): Promise<string>;
  administrators(): Promise<InstallationAdministrator[]>;
  /** 404 user-not-found. */
  addAdministrator(email: string): Promise<void>;
  /** 409 last-admin. */
  removeAdministrator(userId: string): Promise<void>;
  /** Makes an organisation a partner, or not (W52); 400 customer-cannot-be-partner, 409 has-customers. */
  markPartner(organisationId: string, isPartner: boolean): Promise<void>;
  /** Chooses the partner that supports an organisation, or none (W52); 400 partner-invalid. */
  supportedBy(organisationId: string, partnerId: string | null): Promise<void>;
}

export function createOrganisationClient(options: AppClientOptions): OrganisationClient {
  const request = createRequest(options);

  return {
    get: () => request<OrganisationDetails>("GET", "/api/app/organisation"),
    change: (name, slug) => request("PUT", "/api/app/organisation", { name, slug }),
    transfer: (userId) => request("POST", "/api/app/organisation/transfer", { userId }),
    remove: () => request("DELETE", "/api/app/organisation"),
    setContacts: (on) => request("PUT", "/api/app/organisation/contacts", { on }),
    uploadLogo: async (file) => {
      const form = new FormData();
      form.append("file", file);
      form.append("kind", "image");
      const stored = await request<{ id: string }>("POST", "/api/app/assets", form);
      await request("PUT", "/api/app/organisation/logo", { assetId: stored.id });
    },
    removeLogo: () => request("DELETE", "/api/app/organisation/logo"),
    previewRetention: (keepMonths) => request<RetentionPreview>("POST", "/api/app/organisation/privacy/preview", { keepMonths }),
    setRetention: (keepMonths) => request("PUT", "/api/app/organisation/privacy", { keepMonths }),
  };
}

export function createInstallationClient(options: AppClientOptions): InstallationClient {
  const request = createRequest(options);
  const at = (id: string) => `/api/app/installation/organisations/${encodeURIComponent(id)}`;

  return {
    info: () => request<InstallationInfo>("GET", "/api/app/installation"),
    organisations: () => request<InstallationOrganisations>("GET", "/api/app/installation/organisations"),
    createOrganisation: (name, slug, ownerEmail) => request<CreatedOrganisation>("POST", "/api/app/installation/organisations", { name, slug, ownerEmail }),
    suspend: (id) => request("POST", `${at(id)}/suspend`),
    resume: (id) => request("POST", `${at(id)}/resume`),
    deleteOrganisation: (id) => request("DELETE", at(id)),
    restore: (id) => request("POST", `${at(id)}/restore`),
    removal: (id) => request<RemovalCounts>("GET", `${at(id)}/removal`),
    removeData: (id, slug) => request("POST", `${at(id)}/remove`, { slug }),
    change: (settings) => request("PUT", "/api/app/installation", settings),
    testEmail: (email) => request<{ to: string }>("POST", "/api/app/installation/test-email", email).then((answer) => answer.to),
    administrators: () => request<{ items: InstallationAdministrator[] }>("GET", "/api/app/installation/administrators").then((answer) => answer.items),
    addAdministrator: (email) => request("POST", "/api/app/installation/administrators", { email }),
    removeAdministrator: (userId) => request("DELETE", `/api/app/installation/administrators/${encodeURIComponent(userId)}`),
    markPartner: (id, isPartner) => request("PUT", `${at(id)}/partner`, { isPartner }),
    supportedBy: (id, partnerId) => request("PUT", `${at(id)}/supported-by`, { partnerId }),
  };
}

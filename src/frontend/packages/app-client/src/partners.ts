// SPDX-License-Identifier: AGPL-3.0-only
import { createRequest, type AppClientOptions } from "./client";
import type { components } from "./schema";

type Schemas = components["schemas"];

/** All customers of a partner (W52, AWK-85): the tiles and one row of counts per customer. */
export type CustomersOverview = Schemas["CustomersOverview"];
export type CustomerRow = Schemas["CustomerRow"];
export type CreatedCustomer = Schemas["CreatedCustomerResponse"];
export type PartnerCustomer = Schemas["PartnerCustomer"];

/** A role the partner's team may have in a customer: at most admin; none for no access. */
export type CustomerRole = "admin" | "editor" | "analyst" | "viewer";

/** A team member's access to the customers: a role in all (with exceptions), or only chosen ones. */
export interface PartnerAccess {
  readonly mode: "all" | "chosen";
  /** The role in all customers; null for chosen. */
  readonly role: CustomerRole | null;
  readonly exceptions: readonly { readonly customerId: string; readonly role: CustomerRole | "none" }[];
}

export interface PartnerTeamMember extends PartnerAccess {
  readonly id: string;
  readonly name: string;
  /** Their role in the partner. */
  readonly roleHere: string;
  readonly exceptions: readonly { readonly customerId: string; readonly customerName: string; readonly role: CustomerRole | "none" }[];
}

export interface PartnerTeam {
  readonly members: PartnerTeamMember[];
  readonly customers: PartnerCustomer[];
}

/** A new customer in one step (W52 section 3). */
export interface NewCustomer {
  readonly name: string;
  readonly slug: string;
  readonly kits: boolean;
  readonly themes: boolean;
  readonly messages: boolean;
  readonly inviteEmail?: string | null;
  readonly inviteRole?: string;
}

/**
 * A partner and its customers (W52, AWK-85). Partner calls answer 403 outside a partner (overview: any of its team; the
 * rest: owners and admins). endPartnership is the customer's owner's: 404 when the organisation has no partner.
 */
export interface PartnerClient {
  customers(): Promise<CustomersOverview>;
  /** 400 at the field: name-required, slug-invalid, slug-taken, email-invalid, role-invalid. */
  createCustomer(customer: NewCustomer): Promise<CreatedCustomer>;
  /** The partner ends the partnership with one customer. */
  endCustomer(customerId: string): Promise<void>;
  team(): Promise<PartnerTeam>;
  changeAccess(userId: string, access: PartnerAccess): Promise<void>;
  /** The customer's owner ends the partnership. */
  endPartnership(): Promise<void>;
}

export function createPartnerClient(options: AppClientOptions): PartnerClient {
  const request = createRequest(options);

  return {
    customers: () => request<CustomersOverview>("GET", "/api/app/partner/customers"),
    createCustomer: (customer) => request<CreatedCustomer>("POST", "/api/app/partner/customers", customer),
    endCustomer: (customerId) => request("DELETE", `/api/app/partner/customers/${encodeURIComponent(customerId)}`),
    team: () => request<PartnerTeam>("GET", "/api/app/partner/team"),
    changeAccess: (userId, access) => request("PUT", `/api/app/partner/team/${encodeURIComponent(userId)}`, access),
    endPartnership: () => request("DELETE", "/api/app/partnership"),
  };
}

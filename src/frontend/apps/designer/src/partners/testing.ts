// SPDX-License-Identifier: AGPL-3.0-only
import type { CreatedCustomer, CustomersOverview, NewCustomer, PartnerAccess, PartnerClient, PartnerTeam } from "@askwerk/app-client";

/** Northwind Partners GmbH's customers, as the overview shows them (W52 mockup). */
export const overview: CustomersOverview = {
  totals: { customers: 2, surveysOpen: 6, responsesThisMonth: 1001, closeThisWeek: 1 },
  customers: [
    { id: "c1", name: "Acme Insurance", slug: "acme", surveysOpen: 4, responsesThisMonth: 612, nextClosing: "2026-11-18T12:00:00Z", people: 3, lastActivity: "2026-11-15T09:40:00Z" },
    { id: "c2", name: "Berger Gastro", slug: "berger", surveysOpen: 2, responsesThisMonth: 389, nextClosing: "2026-11-30T12:00:00Z", people: 0, lastActivity: "2026-11-14T15:00:00Z" },
  ],
  canCreate: true,
};

export const team: PartnerTeam = {
  members: [
    { id: "u1", name: "Anna Berger", roleHere: "owner", mode: "all", role: "admin", exceptions: [] },
    { id: "u2", name: "Paul Wagner", roleHere: "admin", mode: "all", role: "editor", exceptions: [{ customerId: "c2", customerName: "Berger Gastro", role: "viewer" }] },
    { id: "u3", name: "Lena Gruber", roleHere: "editor", mode: "chosen", role: null, exceptions: [{ customerId: "c1", customerName: "Acme Insurance", role: "editor" }] },
  ],
  customers: [
    { id: "c1", name: "Acme Insurance", slug: "acme" },
    { id: "c2", name: "Berger Gastro", slug: "berger" },
  ],
};

/** An in-memory partner client that records its calls. */
export class FakePartnerClient implements PartnerClient {
  readonly calls: unknown[][] = [];
  overviewAnswer: CustomersOverview = overview;
  teamAnswer: PartnerTeam = team;
  createAnswer: Promise<CreatedCustomer> | null = null;

  customers = () => this.record("customers", Promise.resolve(this.overviewAnswer));
  createCustomer = (customer: NewCustomer) => this.record("createCustomer", this.createAnswer ?? Promise.resolve({ id: "c9", partnerName: "Northwind Partners GmbH", invitationLink: null, invitationSent: false }), customer);
  endCustomer = (customerId: string) => this.record("endCustomer", Promise.resolve(), customerId);
  team = () => this.record("team", Promise.resolve(this.teamAnswer));
  changeAccess = (userId: string, access: PartnerAccess) => this.record("changeAccess", Promise.resolve(), userId, access);
  endPartnership = () => this.record("endPartnership", Promise.resolve());

  private record<T>(name: string, answer: Promise<T>, ...args: unknown[]): Promise<T> {
    this.calls.push([name, ...args]);

    return answer;
  }
}

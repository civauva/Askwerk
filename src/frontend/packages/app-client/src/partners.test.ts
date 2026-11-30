// SPDX-License-Identifier: AGPL-3.0-only
import type { Telemetry } from "@askwerk/telemetry";
import { describe, expect, it } from "vitest";
import { createInstallationClient } from "./organisation";
import { createPartnerClient } from "./partners";
import { createThemesClient } from "./themes";
import { createSurveysClient } from "./surveys";

const telemetry: Telemetry = { metric: () => undefined, error: () => undefined, warn: () => undefined, flush: () => undefined };

function fakeFetch(answers: Response[]) {
  const requests: Request[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Request(new URL(String(input), "http://askwerk.test"), init));
    return answers.shift()!;
  };

  return { requests, fetch };
}

const calls = (requests: Request[]) => requests.map((request) => `${request.method} ${new URL(request.url).pathname}`);

describe("createPartnerClient (W52, AWK-85)", () => {
  it("reads the overview, creates a customer, ends a partnership and sets the team's roles", async () => {
    const { requests, fetch } = fakeFetch([
      Response.json({ totals: { customers: 1, surveysOpen: 4, responsesThisMonth: 612, closeThisWeek: 1 }, customers: [], canCreate: true }),
      Response.json({ id: "c1", partnerName: "Northwind Partners GmbH", invitationLink: "https://surveys.acme.at/join/abc", invitationSent: false }, { status: 201 }),
      new Response(null, { status: 204 }),
      Response.json({ members: [], customers: [] }),
      new Response(null, { status: 204 }),
      new Response(null, { status: 204 }),
    ]);
    const client = createPartnerClient({ fetch, telemetry });

    const overview = await client.customers();
    const created = await client.createCustomer({ name: "Hotel Alpenblick", slug: "alpenblick", kits: true, themes: true, messages: false, inviteEmail: "m.huber@alpenblick.at", inviteRole: "editor" });
    await client.endCustomer("c1");
    await client.team();
    await client.changeAccess("u1", { mode: "all", role: "editor", exceptions: [{ customerId: "c2", role: "viewer" }] });
    await client.endPartnership();

    expect(overview.totals.responsesThisMonth).toBe(612);
    expect(created.invitationLink).toBe("https://surveys.acme.at/join/abc");
    expect(calls(requests)).toEqual([
      "GET /api/app/partner/customers",
      "POST /api/app/partner/customers",
      "DELETE /api/app/partner/customers/c1",
      "GET /api/app/partner/team",
      "PUT /api/app/partner/team/u1",
      "DELETE /api/app/partnership",
    ]);
    expect(await requests[4]?.json()).toEqual({ mode: "all", role: "editor", exceptions: [{ customerId: "c2", role: "viewer" }] });
  });

  it("marks a partner and chooses who supports an organisation on This Askwerk", async () => {
    const { requests, fetch } = fakeFetch([new Response(null, { status: 204 }), new Response(null, { status: 204 })]);
    const client = createInstallationClient({ fetch, telemetry });

    await client.markPartner("o1", true);
    await client.supportedBy("o2", null);

    expect(calls(requests)).toEqual(["PUT /api/app/installation/organisations/o1/partner", "PUT /api/app/installation/organisations/o2/supported-by"]);
    expect([await requests[0]?.json(), await requests[1]?.json()]).toEqual([{ isPartner: true }, { partnerId: null }]);
  });

  it("offers a theme and a kit, and copies a partner's theme", async () => {
    const { requests, fetch } = fakeFetch([new Response(null, { status: 204 }), Response.json({ id: "t9" }, { status: 201 }), new Response(null, { status: 204 })]);
    const themes = createThemesClient({ fetch, telemetry });
    const surveys = createSurveysClient({ fetch, telemetry });

    await themes.offer("t1", true);
    const copy = await themes.copy("t1");
    await surveys.offerTemplate("k1", false);

    expect(copy).toBe("t9");
    expect(calls(requests)).toEqual(["POST /api/app/themes/t1/offer", "POST /api/app/themes/t1/copy", "POST /api/app/templates/k1/offer"]);
    expect(await requests[2]?.json()).toEqual({ offered: false });
  });
});

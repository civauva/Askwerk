// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomersPage, offeredKits, suggestSlug } from "./CustomersPage";
import { FakePartnerClient } from "./testing";

afterEach(cleanup);

const now = () => new Date("2026-11-15T12:00:00Z");

function shown(client = new FakePartnerClient(), extra: Partial<Parameters<typeof CustomersPage>[0]> = {}) {
  const onOpen = vi.fn();
  const onCreated = vi.fn();
  const view = render(<CustomersPage client={client} locale="en" partner="Northwind Partners GmbH" onOpen={onOpen} onCreated={onCreated} now={now} library={() => Promise.resolve({ kits: 6, themes: 3, defaultTheme: "Panorama" })} {...extra} />);

  return { client, onOpen, onCreated, ...view };
}

describe("CustomersPage: All customers (W52, AWK-85)", () => {
  it("shows the lead, four tiles and a row of counts per customer, closing soon as a chip", async () => {
    const { container } = shown();

    expect(await screen.findByText("Acme Insurance")).toBeTruthy();
    expect(screen.getByText("The organisations Northwind Partners GmbH supports.")).toBeTruthy();
    expect([...container.querySelectorAll(".customers__tiles > div")].map((tile) => tile.textContent)).toEqual(["2customers", "6surveys open", "1,001responses this month", "1close this week"]);
    expect(screen.getByText("Wed 18 Nov").className).toBe("customers__chip");
    expect(screen.getByText("30 Nov").className).not.toBe("customers__chip");
    expect(screen.getByText(/^today /)).toBeTruthy();
    expect(screen.getByText("yesterday")).toBeTruthy();
    expect(screen.getByText("A row opens that customer. Only counts are shown here; answers stay inside each customer's organisation.")).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it("opens a customer from its row", async () => {
    const { onOpen } = shown();

    fireEvent.click(await screen.findByText("Berger Gastro"));

    expect(onOpen).toHaveBeenCalledWith("c2");
  });

  it("creates a customer with the library and an invitation, then says it is ready", async () => {
    const { client, onCreated } = shown();
    fireEvent.click(await screen.findByRole("button", { name: "+ New customer" }));
    const dialog = within(screen.getByRole("dialog", { name: "New customer" }));

    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Hotel Alpenblick" } });
    // Filled in while typing (AWK-100), not only a grey placeholder.
    expect((dialog.getByLabelText("Short name") as HTMLInputElement).value).toBe("hotel-alpenblick");
    expect(await dialog.findByText("6 kits offered")).toBeTruthy();
    expect(await dialog.findByText("3 themes, Panorama as default")).toBeTruthy();
    fireEvent.click(dialog.getByRole("checkbox", { name: /Our message texts/ }));
    fireEvent.change(dialog.getByLabelText("Email of the person to invite"), { target: { value: "m.huber@alpenblick.at" } });
    fireEvent.click(dialog.getByRole("button", { name: "Create customer" }));

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(client.calls).toContainEqual(["createCustomer", { name: "Hotel Alpenblick", slug: "hotel-alpenblick", kits: true, themes: true, messages: true, inviteEmail: "m.huber@alpenblick.at", inviteRole: "editor" }]);
    expect(screen.getByRole("status").textContent).toBe("Hotel Alpenblick is ready. Your team has access; it is in the organisation menu.");
  });

  it("opens New customer when asked while the page is already open, as from the organisation menu (W53)", async () => {
    const { rerender, onOpen, onCreated } = shown();
    await screen.findByText("Acme Insurance");
    expect(screen.queryByRole("dialog", { name: "New customer" })).toBeNull();

    rerender(<CustomersPage client={new FakePartnerClient()} locale="en" partner="Northwind Partners GmbH" onOpen={onOpen} onCreated={onCreated} now={now} startNew />);

    expect(await screen.findByRole("dialog", { name: "New customer" })).toBeTruthy();
  });

  it("says when the short name is taken", async () => {
    const client = new FakePartnerClient();
    client.createAnswer = Promise.reject(new ApiError(400, undefined, "bad", { errors: { slug: ["slug-taken"] } }));
    shown(client, { startNew: true });
    const dialog = within(screen.getByRole("dialog", { name: "New customer" }));

    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Acme" } });
    fireEvent.click(dialog.getByRole("button", { name: "Create customer" }));

    expect(await dialog.findByText("This short name is taken.")).toBeTruthy();
  });

  it("shows no New customer to the team's editors and analysts", async () => {
    const client = new FakePartnerClient();
    client.overviewAnswer = { ...client.overviewAnswer, canCreate: false };
    shown(client);

    await screen.findByText("Acme Insurance");

    expect(screen.queryByRole("button", { name: "+ New customer" })).toBeNull();
  });

  it("speaks German", async () => {
    render(<CustomersPage client={new FakePartnerClient()} locale="de" partner="Northwind Partners GmbH" onOpen={vi.fn()} now={now} />);

    expect(await screen.findByText("Die Organisationen, die Northwind Partners GmbH betreut.")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Ihre Leute" })).toBeTruthy();
  });

  it("keeps a short name changed by hand while the name changes", async () => {
    shown(undefined, { startNew: true });
    const dialog = within(screen.getByRole("dialog", { name: "New customer" }));

    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Hotel" } });
    fireEvent.change(dialog.getByLabelText("Short name"), { target: { value: "alpen" } });
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Hotel Alpenblick" } });

    expect((dialog.getByLabelText("Short name") as HTMLInputElement).value).toBe("alpen");
  });

  it("counts only the kits offered to customers (AWK-100)", () => {
    expect(offeredKits([{ scope: "organisation", offered: true }, { scope: "organisation", offered: false }, { scope: "organisation" }, { scope: "askwerk", offered: null }])).toBe(1);
  });

  it("suggests a short name like the server does", () => {
    expect([suggestSlug("Bäckerei Müller & Söhne"), suggestSlug("  City Library Linz ")]).toEqual(["baeckerei-mueller-soehne", "city-library-linz"]);
  });
});

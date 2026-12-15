// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type Me } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createPortal } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { anna, FakeAuthClient } from "../account/testing";
import { AppShell, placeOf, useShellSlot, useShellTemplate, type Place } from "./AppShell";

afterEach(cleanup);

const hr = { id: "0199e000-0000-7000-8000-00000000000b", name: "Acme HR Services", slug: "acme-hr", role: "admin", status: "active" };
const lab = { id: "0199e000-0000-7000-8000-00000000000c", name: "Test lab", slug: "test", role: "editor", status: "suspended" };

/** What a browser remembers, kept in memory for a test. */
class MemoryStorage {
  readonly values = new Map<string, string>();
  get = (key: string) => this.values.get(key) ?? null;
  set = (key: string, value: string) => void this.values.set(key, value);
}

function shown({ me = anna, active = "surveys" as Place | null, survey, storage = new MemoryStorage() }: { me?: Me; active?: Place | null; survey?: { onBack: () => void }; storage?: MemoryStorage } = {}, child = <main>Page</main>) {
  const client = new FakeAuthClient();
  const handlers = { onNavigate: vi.fn(), onSignedOut: vi.fn(), onSwitched: vi.fn(), onOpenAccount: vi.fn() };
  const view = render(
    <AppShell client={client} locale="en" me={me} active={active} storage={storage} {...handlers} {...(survey !== undefined && { survey })}>
      {child}
    </AppShell>,
  );
  const side = within(screen.getByRole("complementary", { name: "Navigation" }));

  return { client, side, ...handlers, ...view };
}

describe("AppShell: the sidebar (AWK-38, W29)", () => {
  it("shows the places, the Library and Administration for an owner, marks the current place and goes to another (W49c)", async () => {
    const { side, onNavigate, container } = shown();
    fireEvent.click(side.getByRole("button", { name: /^Administration/ }));

    expect(side.getByRole("link", { name: "Surveys" }).getAttribute("aria-current")).toBe("page");
    expect(side.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "askwerk",
      "Surveys",
      "Contacts",
      "Survey kits",
      "Themes",
      "Messages",
      "Organisation",
      "Members",
      "Connections",
      "Sign-in",
      "Domains",
      "Developers & API",
      "Audit log",
    ]);
    expect(side.getAllByRole("heading").map((heading) => heading.textContent)).toEqual(["Library", "Administration"]);
    expect(side.getByRole("link", { name: "Themes" }).getAttribute("href")).toBe("/look");
    expect(side.queryByText("This Askwerk")).toBeNull();
    fireEvent.click(side.getByRole("link", { name: "Members" }));
    expect(onNavigate).toHaveBeenCalledWith("/members");
    await expectNoAxeViolations(container);
  });

  it("shows a count beside a place once it is known (W35: Contacts 1,284)", () => {
    render(
      <AppShell client={new FakeAuthClient()} locale="en" me={anna} active="contacts" onNavigate={vi.fn()} onSignedOut={vi.fn()} onSwitched={vi.fn()} onOpenAccount={vi.fn()} counts={{ contacts: 1284 }}>
        <main>Page</main>
      </AppShell>,
    );

    expect(within(screen.getByRole("complementary", { name: "Navigation" })).getByRole("link", { name: /^Contacts/ }).textContent).toBe("Contacts1,284");
  });

  it("shows an editor only Survey kits in the Library and Developers & API in Administration, and installation administrators This Askwerk", () => {
    const { side } = shown({ me: { ...anna, organisations: [{ ...anna.organisations[0]!, role: "editor" }] } });
    fireEvent.click(side.getByRole("button", { name: /^Administration/ }));

    expect(side.queryByRole("link", { name: "Members" })).toBeNull();
    expect(side.queryByRole("link", { name: "Themes" })).toBeNull();
    expect(side.getByRole("link", { name: "Survey kits" })).toBeTruthy();
    expect(side.getByRole("link", { name: "Developers & API" })).toBeTruthy();
    cleanup();

    const admin = shown({ me: { ...anna, installationAdmin: true } }).side;
    fireEvent.click(admin.getByRole("button", { name: /^Administration/ }));
    expect(admin.getByText("This Askwerk")).toBeTruthy();
    expect(admin.getByRole("link", { name: "Organisations" }).getAttribute("href")).toBe("/installation/organisations");
    expect(admin.getByRole("link", { name: "Administrators" })).toBeTruthy();
    expect(admin.getByRole("link", { name: "Installation" })).toBeTruthy();
  });

  it("shows each organisation's logo instead of its initials, in the box and in the menu (AWK-102)", () => {
    const { side } = shown({ me: { ...anna, organisations: [{ ...anna.organisations[0]!, logo: "a1" }, hr] } });
    const box = side.getByRole("button", { name: "Organisation: Acme GmbH" });

    expect(box.querySelector("img")?.getAttribute("src")).toBe(`/api/app/organisation/logos/${anna.organisations[0]!.id}?v=a1`);
    fireEvent.click(box);
    const item = screen.getByRole("menuitem", { name: /Acme HR Services/ });
    expect(item.querySelector("img")).toBeNull();
    expect(item.textContent).toContain("AH");
  });

  it("switches organisation from the box, lands on its survey list, and cannot pick a suspended one", async () => {
    const { side, client, onSwitched } = shown({ me: { ...anna, installationAdmin: true, organisations: [...anna.organisations, hr, lab] } });

    fireEvent.click(side.getByRole("button", { name: "Organisation: Acme GmbH" }));
    const menu = within(screen.getByRole("menu"));
    expect(menu.getByRole("menuitem", { name: /Test lab/ }).hasAttribute("disabled")).toBe(true);
    expect(menu.getByRole("menuitem", { name: "New organisation" })).toBeTruthy();
    fireEvent.click(menu.getByRole("menuitem", { name: /Acme HR Services/ }));

    await waitFor(() => expect(onSwitched).toHaveBeenCalled());
    expect(client.calls).toContainEqual(["switchOrganisation", hr.id]);
  });

  it("steps into a survey: All surveys goes back, and the survey's screen fills the sidebar", () => {
    const onBack = vi.fn();

    function SurveyScreen() {
      const slot = useShellSlot();
      return slot === null ? null : createPortal(<nav aria-label="Survey">Questions</nav>, slot);
    }

    const { side } = shown({ survey: { onBack } }, <SurveyScreen />);

    expect(side.queryByRole("link", { name: "Members" })).toBeNull();
    expect(side.getByRole("navigation", { name: "Survey" })).toBeTruthy();
    fireEvent.click(side.getByRole("link", { name: "All surveys" }));
    expect(onBack).toHaveBeenCalled();
  });

  it("inside a kit, the way back says All survey kits and leads to Survey kits (W32, W49c)", () => {
    const onBack = vi.fn();

    function TemplateScreen() {
      useShellTemplate(true);
      return null;
    }

    const { side, onNavigate } = shown({ survey: { onBack } }, <TemplateScreen />);

    fireEvent.click(side.getByRole("link", { name: "All survey kits" }));
    expect(onNavigate).toHaveBeenCalledWith("/templates");
    expect(onBack).not.toHaveBeenCalled();
  });

  it("finds the place of a path", () => {
    expect([placeOf("/"), placeOf("/surveys/s1/results"), placeOf("/api-keys"), placeOf("/installation"), placeOf("/account")]).toEqual(["surveys", "surveys", "developers", "installation", null]);
  });
});

describe("AppShell: one view for everyone, Administration folds, This Askwerk at the bottom (W50, AWK-83)", () => {
  it("has no Simple or Advanced in the person's menu", () => {
    const { side } = shown();

    fireEvent.click(side.getByRole("button", { name: /^Account: / }));

    expect(screen.queryByRole("menuitemradio")).toBeNull();
    expect(within(screen.getByRole("menu")).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Account and security", "Sign out"]);
  });

  it("folds Administration for someone who never opened it, with the count of its places, and keeps the daily places open", () => {
    const { side } = shown();

    const administration = side.getByRole("button", { name: "Administration 7" });

    expect(administration.getAttribute("aria-expanded")).toBe("false");
    expect(side.queryByRole("link", { name: "Members" })).toBeNull();
    expect(side.getByRole("link", { name: "Contacts" })).toBeTruthy();
    expect(side.getByRole("link", { name: "Messages" })).toBeTruthy();
    expect(side.queryByRole("button", { name: /more places/ })).toBeNull();
  });

  it("opens Administration on a click and remembers it for this person on this device", () => {
    const storage = new MemoryStorage();
    const { side } = shown({ storage });

    fireEvent.click(side.getByRole("button", { name: /^Administration/ }));

    expect(side.getByRole("button", { name: "Administration" }).getAttribute("aria-expanded")).toBe("true");
    expect(side.getByRole("link", { name: "Members" })).toBeTruthy();
    cleanup();
    expect(shown({ storage }).side.getByRole("button", { name: "Administration" }).getAttribute("aria-expanded")).toBe("true");
    cleanup();
    expect(shown({ storage, me: { ...anna, id: "someone-else" } }).side.getByRole("button", { name: /^Administration/ }).getAttribute("aria-expanded")).toBe("false");
  });

  it("shows Administration open while a place inside it is open, as by search or address", () => {
    const { side } = shown({ active: "members" });

    expect(side.getByRole("button", { name: "Administration" }).getAttribute("aria-expanded")).toBe("true");
    expect(side.getByRole("link", { name: "Members" }).getAttribute("aria-current")).toBe("page");
  });

  it("folds This Askwerk with Administration: hidden and counted while folded, at the foot while open (W50 follow-up)", () => {
    const { side } = shown({ me: { ...anna, installationAdmin: true } });

    expect(side.getByRole("button", { name: "Administration 13" }).getAttribute("aria-expanded")).toBe("false");
    expect(side.queryByRole("heading", { name: "This Askwerk" })).toBeNull();
    expect(side.queryByRole("link", { name: "Organisations" })).toBeNull();

    fireEvent.click(side.getByRole("button", { name: /^Administration/ }));

    expect(side.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "askwerk", "Surveys", "Contacts", "Survey kits", "Themes", "Messages",
      "Organisation", "Members", "Connections", "Sign-in", "Domains", "Developers & API", "Audit log",
      "Organisations", "Administrators", "Installation", "Backups", "Diagnostics", "Audit log",
    ]);
    expect(side.getByRole("heading", { name: "This Askwerk" }).closest(".shell-install")).toBeTruthy();
    cleanup();
    expect(shown().side.queryByRole("heading", { name: "This Askwerk" })).toBeNull();
  });

  it("shows Administration open, with This Askwerk, while a place of This Askwerk is open", () => {
    const { side } = shown({ me: { ...anna, installationAdmin: true }, active: "installation" });

    expect(side.getByRole("button", { name: "Administration" }).getAttribute("aria-expanded")).toBe("true");
    expect(side.getByRole("link", { name: "Installation" }).getAttribute("aria-current")).toBe("page");
  });
});

describe("AppShell: the organisation menu", () => {
  it("opens from the box's left edge, so the list never runs off the window", () => {
    const { side } = shown();

    fireEvent.click(side.getByRole("button", { name: /^Organisation: / }));

    expect(screen.getByRole("menu").classList.contains("aw-menu--start")).toBe(true);
  });
});

describe("AppShell: the version beside the logo (W51, AWK-84)", () => {
  function withVersion(version: { version: string; development: boolean; isNew: boolean }, locale: "en" | "de" = "en") {
    const onNavigate = vi.fn();
    const view = render(
      <AppShell client={new FakeAuthClient()} locale={locale} me={anna} active="surveys" onNavigate={onNavigate} onSignedOut={vi.fn()} onSwitched={vi.fn()} onOpenAccount={vi.fn()} storage={new MemoryStorage()} version={version}>
        <main>Page</main>
      </AppShell>,
    );

    return { side: within(screen.getByRole("complementary", { name: "Navigation" })), onNavigate, ...view };
  }

  it("shows the running version as a link to the history, with new until the person has seen what's new", async () => {
    const { side, onNavigate, container } = withVersion({ version: "1.5.0", development: false, isNew: true });

    const link = side.getByRole("link", { name: "Version 1.5.0, new" });
    fireEvent.click(link);

    expect(link.getAttribute("href")).toBe("/whats-new");
    expect(link.closest(".shell-side__head")).toBeTruthy();
    expect(link.textContent).toBe("v1.5.0");
    expect(link.querySelector(".shell-version__dot")).toBeTruthy();
    expect(onNavigate).toHaveBeenCalledWith("/whats-new");
    await expectNoAxeViolations(container);
  });

  it("shows no new once the person has seen this version", () => {
    const { side } = withVersion({ version: "1.5.0", development: false, isNew: false });

    expect(side.getByRole("link", { name: "Version 1.5.0" }).querySelector(".shell-version__dot")).toBeNull();
  });

  it("says Development build for a development build, in German too", () => {
    const { side } = withVersion({ version: "0.0.0-dev", development: true, isNew: false });

    const development = side.getByRole("link", { name: "Development build" });
    expect([development.getAttribute("href"), development.textContent]).toEqual(["/whats-new", "dev"]);
    cleanup();
    expect(withVersion({ version: "0.0.0-dev", development: true, isNew: false }, "de").side.getByRole("link", { name: "Entwicklungsversion" })).toBeTruthy();
    cleanup();
    expect(withVersion({ version: "1.5.0", development: false, isNew: true }, "de").side.getByRole("link", { name: "Version 1.5.0, neu" })).toBeTruthy();
  });
});

const partner = { id: "0199e000-0000-7000-8000-0000000000d1", name: "Northwind Partners GmbH", slug: "northwind", role: "owner", status: "active", isPartner: true, source: "own" };
const customer = (n: number, name: string) => ({ id: `0199e000-0000-7000-8000-0000000000c${n}`, name, slug: name.toLowerCase().replace(/ /g, "-"), role: "admin", status: "active", partnerId: partner.id, partnerName: partner.name, source: "partner" });
const acmeInsurance = customer(1, "Acme Insurance");
const bergerGastro = customer(2, "Berger Gastro");

describe("AppShell: a partner and its customers (W52, AWK-85; W53, AWK-86)", () => {
  it("shows the team its organisation, then its customers with All customers in their heading, New customer and the settings", async () => {
    const { side, client, onNavigate, onSwitched } = shown({ me: { ...anna, organisations: [partner, acmeInsurance, bergerGastro], currentOrganisationId: partner.id } });

    fireEvent.click(side.getByRole("button", { name: "Organisation: Northwind Partners GmbH" }));
    const menu = within(screen.getByRole("menu"));

    expect(menu.getAllByRole("presentation").map((head) => head.textContent)).toEqual(["Your organisation", "Customers · 2All customers ›"]);
    expect(menu.queryByText("Partner")).toBeNull();
    expect(menu.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "NPNorthwind Partners GmbHTeam, library and all customersOwner",
      "All customers ›",
      "AIAcme Insurance",
      "BGBerger Gastro",
      "+ New customer",
      "Organisation settings",
    ]);
    expect(menu.queryByRole("searchbox")).toBeNull();
    fireEvent.click(menu.getByRole("menuitem", { name: /All customers/ }));
    expect(onNavigate).toHaveBeenCalledWith("/customers");
    fireEvent.click(side.getByRole("button", { name: "Organisation: Northwind Partners GmbH" }));
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "+ New customer" }));
    expect(onNavigate).toHaveBeenCalledWith("/customers?new");
    fireEvent.click(side.getByRole("button", { name: "Organisation: Northwind Partners GmbH" }));
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /Berger Gastro/ }));
    await waitFor(() => expect(onSwitched).toHaveBeenCalled());
    expect(client.calls).toContainEqual(["switchOrganisation", bergerGastro.id]);
  });

  it("offers no Leave for the team's access to a customer, and says why leaving was refused (AWK-100)", async () => {
    const onLeave = vi.fn(() => Promise.reject(new ApiError(409, undefined, "conflict", { code: "last-owner" })));
    const leaving = (me: Me) =>
      render(
        <AppShell client={new FakeAuthClient()} locale="en" me={me} active="surveys" storage={new MemoryStorage()} onNavigate={vi.fn()} onSignedOut={vi.fn()} onSwitched={vi.fn()} onOpenAccount={vi.fn()} onLeave={onLeave}>
          <main>Page</main>
        </AppShell>,
      );
    leaving({ ...anna, organisations: [partner, acmeInsurance], currentOrganisationId: acmeInsurance.id });
    fireEvent.click(screen.getByRole("button", { name: "Organisation: Acme Insurance" }));
    expect(within(screen.getByRole("menu")).queryByRole("menuitem", { name: "Leave organisation…" })).toBeNull();
    cleanup();

    leaving({ ...anna, organisations: [partner, acmeInsurance], currentOrganisationId: partner.id });
    fireEvent.click(screen.getByRole("button", { name: "Organisation: Northwind Partners GmbH" }));
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Leave organisation…" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Leave organisation" })).getByRole("button", { name: "Leave" }));

    expect((await screen.findByRole("alert")).textContent).toBe("You cannot leave: an organisation always needs an owner. Make someone else owner first.");
  });

  it("searches the customers once there are more than five, and keeps the partner group inside a customer", () => {
    const many = ["Acme Insurance", "Berger Gastro", "City Library Linz", "Hotel Alpenblick", "Nordmark Bank", "Zeller Bau"].map((name, index) => customer(index + 1, name));
    const { side } = shown({ me: { ...anna, organisations: [partner, ...many], currentOrganisationId: many[0]!.id } });

    fireEvent.click(side.getByRole("button", { name: "Organisation: Acme Insurance" }));
    const menu = within(screen.getByRole("menu"));
    fireEvent.change(menu.getByRole("searchbox", { name: "Search customers" }), { target: { value: "bank" } });

    expect(menu.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["NPNorthwind Partners GmbHTeam, library and all customersOwner", "All customers ›", "NBNordmark Bank", "+ New customer", "Organisation settings"]);
    expect(menu.getByText("Your organisation")).toBeTruthy();
  });

  it("shows a customer's own people their organisations and, quietly, who supports them", () => {
    const own = { ...acmeInsurance, role: "editor", source: "own" };
    const { side } = shown({ me: { ...anna, organisations: [own], currentOrganisationId: own.id } });

    fireEvent.click(side.getByRole("button", { name: "Organisation: Acme Insurance" }));
    const menu = within(screen.getByRole("menu"));

    expect(menu.getByText("Your organisations")).toBeTruthy();
    expect(menu.getByText("Supported by Northwind Partners GmbH")).toBeTruthy();
    expect(menu.queryByText("All customers")).toBeNull();
  });

  it("puts All customers among the places of a partner (W52)", () => {
    expect(placeOf("/customers")).toBe("customers");
    expect(placeOf("/customers?new")).toBe("customers");
  });
});

describe("AppShell: Ctrl K outside a survey (AWK-99)", () => {
  it("goes to the page's search field", () => {
    shown(
      {},
      <main>
        <input type="search" aria-label="Search surveys" defaultValue="pulse" />
      </main>,
    );

    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });

    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Search surveys" }));
  });

  it("leaves Ctrl K to the survey's own editor inside a survey", () => {
    shown(
      { survey: { onBack: vi.fn() } },
      <main>
        <input type="search" aria-label="Search" />
      </main>,
    );

    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });

    expect(document.activeElement).not.toBe(screen.getByRole("searchbox", { name: "Search" }));
  });

  it("knows a place by its address without the query", () => {
    expect([placeOf("/look?theme=t1"), placeOf("/api-keys?tab=webhooks"), placeOf("/?page=2")]).toEqual(["look", "developers", "surveys"]);
  });
});

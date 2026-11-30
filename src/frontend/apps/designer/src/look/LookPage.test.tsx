// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError } from "@askwerk/app-client";
import { themePresets } from "@askwerk/schema";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LookPage } from "./LookPage";
import { acmeEvent, acmeStandard, FakeThemesClient } from "./testing";

afterEach(cleanup);

async function shown(client = new FakeThemesClient(), locale: "de" | "en" = "en") {
  const view = render(<LookPage client={client} locale={locale} saveDelayMs={0} />);
  await screen.findByRole("heading", { level: 1 });
  await act(async () => {});

  return { client, ...view };
}

const list = () => within(screen.getByRole("navigation", { name: "Themes" }));
const editor = () => within(screen.getByRole("region", { name: "Theme" }));

describe("Library → Themes (AWK-17, W10 A, W32): stupid simple", () => {
  it("starts an organisation without themes from a preset, which becomes the default", async () => {
    const { client } = await shown(new FakeThemesClient([]));

    expect(screen.getByText("No theme yet. Your surveys use Werkstatt.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start from Klar" }));

    await waitFor(() => expect(client.calls).toContainEqual(["create", "Klar", themePresets[1]!.tokens]));
    // The list appears once the new theme is stored; wait for it before looking inside.
    await screen.findByRole("navigation", { name: "Themes" });
    expect(await list().findByRole("button", { name: "Klar Default" })).toBeTruthy();
    expect((editor().getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Klar");
  });

  it("lists the themes with the default first and opens the first", async () => {
    await shown();

    expect(list().getAllByRole("button").map((button) => button.textContent)).toEqual(["Acme Standard Default", "Acme Event", "New theme"]);
    expect(list().getByRole("button", { name: "Acme Standard Default" }).getAttribute("aria-current")).toBe("true");
    expect((editor().getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Acme Standard");
  });

  it("shows only name, logo and accent colour, and the rest under More", async () => {
    await shown();

    expect(editor().getByRole("textbox", { name: "Name" })).toBeTruthy();
    expect(editor().getByRole("button", { name: "Upload logo…" })).toBeTruthy();
    expect(editor().getByLabelText("Accent colour")).toBeTruthy();
    expect(editor().queryByRole("group", { name: "Corners" })).toBeNull();
    fireEvent.click(editor().getByRole("button", { name: "More" }));
    expect(editor().getByRole("group", { name: "Corners" })).toBeTruthy();
    expect(editor().getByRole("group", { name: "Layout" })).toBeTruthy();
  });

  it("saves changes by itself, and picks readable button text for a new accent colour", async () => {
    const { client } = await shown();

    fireEvent.change(editor().getByRole("textbox", { name: "Name" }), { target: { value: "Acme 2026" } });
    fireEvent.change(editor().getByRole("textbox", { name: "Accent colour (hex)" }), { target: { value: "#0b6e4f" } });

    await waitFor(() => expect(client.lastUpdate("t1")?.name).toBe("Acme 2026"));
    await waitFor(() => expect(client.lastUpdate("t1")?.tokens.colours).toMatchObject({ accent: "#0b6e4f", onAccent: "#ffffff" }));
    fireEvent.change(editor().getByRole("textbox", { name: "Accent colour (hex)" }), { target: { value: "#c77800" } });
    await waitFor(() => expect(client.lastUpdate("t1")?.tokens.colours).toMatchObject({ accent: "#c77800", onAccent: "#1a1917" }));
    expect(editor().getByText("Saved")).toBeTruthy();
  });

  it("says in plain words which colours are too weak, and does not save until they are fixed", async () => {
    const { client } = await shown();
    fireEvent.click(editor().getByRole("button", { name: "More" }));
    const before = client.calls.filter(([name]) => name === "update").length;

    fireEvent.change(editor().getByRole("textbox", { name: "Text (hex)" }), { target: { value: "#9a948c" } });

    const alert = await editor().findByRole("alert");
    expect(alert.textContent).toContain("Text on cards: 3 : 1, needs at least 4.5 : 1.");
    expect(alert.textContent).toContain("Not saved until this is fixed.");
    expect(client.calls.filter(([name]) => name === "update").length).toBe(before);
    fireEvent.change(editor().getByRole("textbox", { name: "Text (hex)" }), { target: { value: "#1a1917" } });
    await waitFor(() => expect(editor().queryByRole("alert")).toBeNull());
  });

  it("uploads a logo and shows it in the preview", async () => {
    const { client } = await shown();

    fireEvent.change(editor().getByLabelText("Logo file"), { target: { files: [new File([new Uint8Array([137, 80])], "logo.png", { type: "image/png" })] } });

    await waitFor(() => expect(client.calls).toContainEqual(["upload", "logo.png", "image"]));
    await waitFor(() => expect(client.lastUpdate("t1")?.tokens.logo?.asset).toBeDefined());
    const preview = within(screen.getByRole("region", { name: "Preview" }));
    expect(preview.getByRole("img", { name: "Logo" }).getAttribute("src")).toMatch(/^\/api\/app\/assets\/a\d+$/);
  });

  it("shows an uploaded font in the preview, and refuses a file that isn't a font (AWK-100)", async () => {
    const { client } = await shown();
    fireEvent.click(editor().getByRole("button", { name: "More" }));
    const font = (name: string) => ({ target: { files: [new File([new Uint8Array([119, 79, 70, 50])], name, { type: "" })] } });

    fireEvent.change(editor().getByLabelText("Font file"), font("notes.txt"));
    expect((await editor().findByRole("alert")).textContent).toBe("The file was not stored: this is not a WOFF2, WOFF, TTF or OTF font.");

    client.uploadRefusal = new ApiError(400, undefined, "POST /api/app/assets failed with 400.", { errors: { file: ["file-type-not-allowed"] } });
    fireEvent.change(editor().getByLabelText("Font file"), font("fake.woff2"));
    expect((await editor().findByRole("alert")).textContent).toBe("The file was not stored: this is not a WOFF2, WOFF, TTF or OTF font.");

    client.uploadRefusal = null;
    fireEvent.change(editor().getByLabelText("Font file"), font("Brand Ü.woff2"));
    await waitFor(() => expect(client.lastUpdate("t1")?.tokens.fonts.heading.family).toBe("Brand Ü"));
    const preview = screen.getByRole("region", { name: "Preview" });
    expect(preview.querySelector("style")?.textContent).toMatch(/^@font-face \{ font-family: "Brand Ü"; src: url\("\/api\/app\/assets\/a\d+"\); font-display: swap; \}$/);
  });

  it("opens the field of a part clicked in the preview, under More when it lives there (W44 A, AWK-69)", async () => {
    await shown();
    const preview = screen.getByRole("region", { name: "Preview" });
    const card = preview.querySelector<HTMLElement>("[data-pick='surface']")!;

    expect(card.getAttribute("data-pick-label")).toBe("Cards · click to edit");
    expect(editor().queryByRole("group", { name: "Colours" })).toBeNull();
    fireEvent.click(card);

    expect(editor().getByRole("button", { name: "Less" }).getAttribute("aria-expanded")).toBe("true");
    await waitFor(() => expect(document.querySelector("[data-field='surface']")?.classList.contains("look-picked")).toBe(true));
    fireEvent.click(preview.querySelector<HTMLElement>("[data-pick='logo']")!);
    await waitFor(() => expect(document.querySelector("[data-field='logo']")?.classList.contains("look-picked")).toBe(true));
  });

  it("changes a detail under More, and the preview follows", async () => {
    const { client } = await shown();
    fireEvent.click(editor().getByRole("button", { name: "More" }));

    fireEvent.click(within(editor().getByRole("group", { name: "Corners" })).getByRole("radio", { name: "Rounded" }));

    await waitFor(() => expect(client.lastUpdate("t1")?.tokens.corners).toBe("rounded"));
    expect(screen.getByRole("region", { name: "Preview" }).querySelector(".look-preview")?.getAttribute("data-corners")).toBe("rounded");
  });

  it("offers the same six text sizes as a survey's Look (W48, AWK-79)", async () => {
    const { client } = await shown();
    fireEvent.click(editor().getByRole("button", { name: "More" }));

    fireEvent.click(within(editor().getByRole("group", { name: "Text size" })).getByRole("button"));
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Extra small", "Small", "Medium", "Large", "Extra large", "Largest"]);
    fireEvent.click(screen.getByRole("option", { name: "Extra small" }));

    await waitFor(() => expect(client.lastUpdate("t1")?.tokens.scale).toBe("xs"));
    expect(screen.getByRole("region", { name: "Preview" }).querySelector(".look-preview")?.getAttribute("data-scale")).toBe("xs");
  });

  it("makes another theme the default, and deletes one after asking", async () => {
    const { client } = await shown();

    fireEvent.click(list().getByRole("button", { name: "Acme Event" }));
    fireEvent.click(editor().getByRole("button", { name: "Make default" }));
    await waitFor(() => expect(client.calls).toContainEqual(["makeDefault", "t2"]));
    expect(await list().findByRole("button", { name: "Acme Event Default" })).toBeTruthy();
    fireEvent.click(list().getByRole("button", { name: "Acme Standard" }));
    fireEvent.click(editor().getByRole("button", { name: "Delete" }));
    expect(editor().getByText("Delete Acme Standard? Surveys and kits that use it get the default theme.")).toBeTruthy();
    fireEvent.click(editor().getByRole("button", { name: "Delete theme" }));

    await waitFor(() => expect(client.calls).toContainEqual(["remove", "t1"]));
    expect(list().queryByRole("button", { name: "Acme Standard" })).toBeNull();
  });

  it("gives up the default, or deletes it after asking; the focus goes back to the list (AWK-99)", async () => {
    const { client } = await shown();

    expect(editor().getByText("Surveys without their own theme use this one.")).toBeTruthy();
    fireEvent.click(editor().getByRole("button", { name: "No default" }));
    await waitFor(() => expect(client.calls).toContainEqual(["removeDefault", "t1"]));
    expect(await list().findByRole("button", { name: "Acme Standard" })).toBeTruthy();
    expect(editor().getByRole("button", { name: "Make default" })).toBeTruthy();

    fireEvent.click(editor().getByRole("button", { name: "Make default" }));
    await waitFor(() => expect(client.calls).toContainEqual(["makeDefault", "t1"]));
    fireEvent.click(editor().getByRole("button", { name: "Delete" }));
    fireEvent.click(editor().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(editor().getByRole("button", { name: "Delete" })));

    fireEvent.click(editor().getByRole("button", { name: "Delete" }));
    expect(editor().getByText("Delete Acme Standard? Surveys and kits that use it get Askwerk's theme until you make another the default.")).toBeTruthy();
    fireEvent.click(editor().getByRole("button", { name: "Delete theme" }));

    await waitFor(() => expect(client.calls).toContainEqual(["remove", "t1"]));
    await waitFor(() => expect(document.activeElement).toBe(list().getByRole("button", { name: "Acme Event" })));
  });

  it("gives the focus back to New theme after Cancel (AWK-99)", async () => {
    await shown();

    fireEvent.click(list().getByRole("button", { name: "New theme" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(document.activeElement).toBe(list().getByRole("button", { name: "New theme" })));
  });

  it("adds a new theme from a preset", async () => {
    const { client } = await shown();

    fireEvent.click(list().getByRole("button", { name: "New theme" }));
    fireEvent.click(screen.getByRole("button", { name: "Start from Warm" }));

    await waitFor(() => expect(client.calls).toContainEqual(["create", "Warm", themePresets[2]!.tokens]));
    // The list reloads after the create; give it time when the machine is busy (it flaked under the full run).
    expect(await list().findByRole("button", { name: "Warm" }, { timeout: 5000 })).toBeTruthy();
  });

  it("numbers a second theme from the same preset", async () => {
    const { client } = await shown(new FakeThemesClient([{ id: "t1", name: "Warm", isDefault: true, tokens: themePresets[2]!.tokens }]));

    fireEvent.click(list().getByRole("button", { name: "New theme" }));
    fireEvent.click(screen.getByRole("button", { name: "Start from Warm" }));

    await waitFor(() => expect(client.calls).toContainEqual(["create", "Warm 2", themePresets[2]!.tokens]));
  });

  it("shows the preview on a stage like a survey's Look: Phone, Tablet, Desktop, zoom and Ctrl + scroll (W32)", async () => {
    await shown();
    const preview = within(screen.getByRole("region", { name: "Preview" }));
    const page = () => screen.getByRole("region", { name: "Preview" }).querySelector(".look-preview")!.parentElement!;

    expect(preview.getByRole("button", { name: "Desktop" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(preview.getByRole("button", { name: "Phone" }));
    expect(page().style.width).toBe("390px");
    fireEvent.click(preview.getByRole("button", { name: "Zoom in" }));
    expect(preview.getByText("125 %")).toBeTruthy();
    const wheel = new WheelEvent("wheel", { deltaY: 100, ctrlKey: true, cancelable: true, bubbles: true });
    preview.getByRole("region", { name: "Zoom" }).dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    expect(await preview.findByText("114 %")).toBeTruthy();
    fireEvent.click(preview.getByRole("button", { name: "Fit" }));
    expect(preview.getByText("100 %")).toBeTruthy();
  });

  it("says beside each theme how many kits and surveys use it, and opens on the theme asked for (W49c)", async () => {
    const client = new FakeThemesClient([
      { ...acmeStandard, usedBy: { kits: 2, surveys: 9 } },
      { ...acmeEvent, usedBy: { kits: 1, surveys: 1 } },
    ]);
    render(<LookPage client={client} locale="en" saveDelayMs={0} initialThemeId={acmeEvent.id} />);
    await screen.findByRole("heading", { level: 1 });
    await act(async () => {});

    expect(screen.getByText("How your surveys look. A change reaches every survey and kit that uses the theme.")).toBeTruthy();
    expect(list().getByText("Used by: 2 kits · 9 surveys")).toBeTruthy();
    expect(list().getByText("Used by: 1 kit · 1 survey")).toBeTruthy();
    expect(list().getByRole("button", { name: /^Acme Event/ }).getAttribute("aria-current")).toBe("true");
    expect((editor().getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Acme Event");
  });

  it("speaks German", async () => {
    await shown(new FakeThemesClient(), "de");

    expect(screen.getByRole("heading", { level: 1, name: "Themes" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mehr" })).toBeTruthy();
  });

  it("has no accessibility violations, also with More open", async () => {
    const { container } = await shown();
    fireEvent.click(editor().getByRole("button", { name: "More" }));

    await expectNoAxeViolations(container);
  });
});

describe("Library → Themes of a partner and of a customer (W52, AWK-85)", () => {
  it("shows a partner's theme read-only with its name, and makes a copy", async () => {
    const panorama = { ...acmeEvent, id: "p1", name: "Panorama", isDefault: false, from: "Northwind Partners" };
    const { client, container } = await shown(new FakeThemesClient([acmeStandard, panorama]));

    expect(list().getByText("Northwind Partners")).toBeTruthy();
    fireEvent.click(list().getByRole("button", { name: /Panorama/ }));
    expect(editor().getByText(/Northwind Partners offers this theme/)).toBeTruthy();
    expect(editor().queryByRole("textbox", { name: "Name" })).toBeNull();
    await expectNoAxeViolations(container);
    fireEvent.click(editor().getByRole("button", { name: "Make a copy" }));

    await waitFor(() => expect(client.calls).toContainEqual(["copy", "p1"]));
    await waitFor(() => expect((screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Panorama"));
  });

  it("offers a partner's own theme to its customers", async () => {
    const { client } = await shown(new FakeThemesClient([{ ...acmeStandard, offered: false }]));

    fireEvent.click(editor().getByRole("switch", { name: "Offer to customers" }));

    await waitFor(() => expect(client.calls).toContainEqual(["offer", "t1", true]));
    await waitFor(() => expect(editor().getByRole("switch", { name: "Offer to customers" }).getAttribute("aria-checked")).toBe("true"));
  });

  it("shows no offer switch outside a partner", async () => {
    await shown();

    expect(editor().queryByRole("switch", { name: "Offer to customers" })).toBeNull();
  });
});

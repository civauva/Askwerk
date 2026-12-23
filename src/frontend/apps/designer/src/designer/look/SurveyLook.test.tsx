// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Designer } from "../Designer";
import { FailureProvider } from "../../shell/failure";
import { FakeDesignerApi, sequentialIds } from "../testing";
import { changesBetween, darkColoursFor, setAt, withAccent, withBackground } from "./lookEditing";
import { accentSwatches } from "./SurveyLook";
import { checkTheme, themePresets } from "@askwerk/schema";

afterEach(() => {
  cleanup();
  localStorage.removeItem("askwerk.recentLooks");
});

const tabs = () => within(screen.getByRole("navigation", { name: "Survey" }));
const areas = () => within(screen.getByRole("complementary", { name: "Theme settings" }));
const gallery = () => within(screen.getByRole("dialog", { name: "Choose from gallery" }));
const saved = { timeout: 3000 };

async function openLook(api = new FakeDesignerApi()) {
  const view = render(
    <FailureProvider locale="en">
      <Designer api={api} surveyId="s1" initialLocale="en" newId={sequentialIds()} autosaveDelayMs={0} previewEmail={() => Promise.resolve("<p>Hello</p>")} />
    </FailureProvider>,
  );
  await screen.findByRole("navigation", { name: "Outline" });
  fireEvent.click(tabs().getByRole("link", { name: "Theme" }));
  await screen.findByRole("complementary", { name: "Theme settings" });
  await act(async () => {});

  return { api, ...view };
}

/** Picks a look by its name: found by search, used at once, then the gallery closed with its ✕ (AWK-144). */
async function pick(name: string) {
  fireEvent.click(areas().getByRole("button", { name: "Choose from gallery" }));
  fireEvent.change(gallery().getByRole("searchbox", { name: "Find a theme: name, colour or mood" }), { target: { value: name } });
  fireEvent.click(gallery().getByRole("button", { name: `Use the theme ${name}` }));
  fireEvent.click(gallery().getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Choose from gallery" })).toBeNull());
}

/** Picks an option of a choice shown as a menu (W46 B2): open it by its label, then click the option. */
function choose(label: string, option: string) {
  fireEvent.click(areas().getByRole("button", { name: new RegExp(`^${label}( |$)`) }));
  fireEvent.click(screen.getByRole("option", { name: option }));
}

/** Opens a tab of the settings, then a folded area and one of its parts. */
function open(tab: "Parts" | "Pages", area: string, part?: string) {
  fireEvent.click(areas().getByRole("tab", { name: tab }));
  fireEvent.click(areas().getByRole("button", { name: new RegExp(`^${area}`) }));

  if (part !== undefined) {
    fireEvent.click(areas().getByRole("button", { name: new RegExp(`^${part}`) }));
  }
}

describe("Create → Look: the editor first, the gallery on demand (W26, W33)", () => {
  it("opens on the editor with the survey's look beside the Preview, Style first", async () => {
    const { container } = await openLook();

    expect(areas().getByRole("tab", { name: "Style" }).getAttribute("aria-selected")).toBe("true");
    expect(areas().getByRole("button", { name: "Condensed" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(screen.getByRole("complementary", { name: "Preview" })).getByTitle("Survey preview")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("shows the gallery in seven groups, filters by what looks are, and finds by name, group or colour (AWK-144)", { timeout: 40_000 }, async () => {
    const { container } = await openLook();

    fireEvent.click(areas().getByRole("button", { name: "Choose from gallery" }));

    const groups = ["Clear & calm", "Bold & graphic", "Editorial & crafted", "Playful", "With photos", "Dark & premium", "Special formats"];
    for (const group of groups) {
      expect(gallery().getByRole("region", { name: group })).toBeTruthy();
    }
    // A long group shows four and opens in full.
    const calm = within(gallery().getByRole("region", { name: "Clear & calm" }));
    expect(calm.getAllByRole("button", { name: /^Use the theme / })).toHaveLength(4);
    fireEvent.click(calm.getByRole("button", { name: "All 8 →" }));
    expect(within(gallery().getByRole("region", { name: "Clear & calm" })).getAllByRole("button", { name: /^Use the theme / })).toHaveLength(8);
    expect(gallery().queryByRole("region", { name: "Playful" })).toBeNull();
    fireEvent.click(gallery().getByRole("button", { name: "‹ Gallery" }));
    expect(gallery().getAllByText("Which branch?").length).toBeGreaterThan(0);
    // Every look under All themes, each once.
    fireEvent.click(within(gallery().getByRole("navigation", { name: "Gallery groups" })).getByRole("button", { name: /^All themes/ }));
    expect(gallery().getAllByRole("button", { name: /^Use the theme / })).toHaveLength(41);
    // The new looks carry a ribbon (AWK-143), and their names say so.
    expect(gallery().getAllByText("New", { selector: ".sl-card__ribbon" })).toHaveLength(20);
    expect(gallery().getByRole("button", { name: "Use the theme Poster · New" })).toBeTruthy();
    // Filters come from the looks themselves.
    fireEvent.click(gallery().getByRole("button", { name: /print well/ }));
    expect(gallery().getAllByRole("button", { name: /^Use the theme / }).map((card) => card.getAttribute("aria-label"))).toEqual(["Use the theme Papier", "Use the theme Editorial · New"]);
    fireEvent.click(gallery().getByRole("button", { name: /print well/ }));
    fireEvent.click(gallery().getByRole("button", { name: /are dark/ }));
    expect(gallery().getAllByRole("button", { name: /^Use the theme / }).map((card) => card.getAttribute("aria-label"))).toEqual(expect.arrayContaining(["Use the theme Kontrast", "Use the theme Candlelight"]));
    fireEvent.click(gallery().getByRole("button", { name: /are dark/ }));
    // Search by a group's name in German, by colour, or nothing found.
    const search = gallery().getByRole("searchbox", { name: "Find a theme: name, colour or mood" });
    fireEvent.change(search, { target: { value: "verspielt" } });
    expect(gallery().getAllByRole("button", { name: /^Use the theme / }).map((card) => card.getAttribute("aria-label"))).toEqual(["Use the theme Konfetti", "Use the theme Pastell", "Use the theme Playful · New", "Use the theme Aurora · New"]);
    fireEvent.change(search, { target: { value: "grün" } });
    expect(gallery().getAllByRole("button", { name: /^Use the theme / }).map((card) => card.getAttribute("aria-label"))).toContain("Use the theme Wald");
    fireEvent.change(search, { target: { value: "zebra" } });
    expect(gallery().getByText(/No theme matches/)).toBeTruthy();
    fireEvent.click(gallery().getByRole("button", { name: "Clear filters" }));
    expect(gallery().getByRole("region", { name: "Clear & calm" })).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it("keeps the gallery open after a pick, with Undo, and remembers the pick for this survey (AWK-144)", async () => {
    localStorage.removeItem("askwerk.recentLooks");
    const { api } = await openLook();

    fireEvent.click(areas().getByRole("button", { name: "Choose from gallery" }));
    fireEvent.click(gallery().getByRole("button", { name: "Use the theme Konfetti" }));
    await waitFor(() => expect(api.lookCalls.at(-1)?.lookBase).toBe("preset:konfetti"), saved);
    expect(gallery().getByRole("status").textContent).toContain("Konfetti is in use.");
    // The row of suggestions stays as it was while the gallery is open, so nothing moves under the mouse.
    expect(gallery().queryByRole("region", { name: "For this survey" })).toBeNull();
    fireEvent.click(gallery().getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(api.lookCalls.at(-1)?.lookBase).not.toBe("preset:konfetti"), saved);
    expect(gallery().queryByRole("status")).toBeNull();
    // Opened again, the gallery suggests the look picked last.
    fireEvent.click(gallery().getByRole("button", { name: "Close" }));
    fireEvent.click(areas().getByRole("button", { name: "Choose from gallery" }));
    expect(within(gallery().getByRole("region", { name: "For this survey" })).getByRole("button", { name: "Use the theme Konfetti" })).toBeTruthy();
  });

  it("shows a look larger when the mouse rests on its card, not on focus (AWK-144)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await openLook();
      fireEvent.click(areas().getByRole("button", { name: "Choose from gallery" }));
      const card = gallery().getByRole("button", { name: "Use the theme Pastell" });
      fireEvent.pointerEnter(card, { pointerType: "mouse" });
      await act(async () => {
        vi.advanceTimersByTime(500);
      });
      expect(screen.getByRole("img", { name: "Preview of Pastell" })).toBeTruthy();
      fireEvent.pointerLeave(card);
      expect(screen.queryByRole("img", { name: "Preview of Pastell" })).toBeNull();
      fireEvent.pointerEnter(card, { pointerType: "touch" });
      await act(async () => {
        vi.advanceTimersByTime(500);
      });
      expect(screen.queryByRole("img", { name: "Preview of Pastell" })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses a look as the survey's own and shows it in the one Preview, docked beside the settings", async () => {
    const { api } = await openLook();

    await pick("Konfetti");

    await waitFor(() => expect(api.lookCalls.at(-1)?.lookBase).toBe("preset:konfetti"), saved);
    expect(api.lookCalls.at(-1)?.tokens.decoration?.pattern).toBe("confetti");
    const preview = within(screen.getByRole("complementary", { name: "Preview" }));
    expect((preview.getByTitle("Survey preview") as HTMLIFrameElement).getAttribute("src")).toBe("/s/s1?preview");
    expect(preview.queryByRole("button", { name: "Close preview" })).toBeNull();
    fireEvent.click(areas().getByRole("button", { name: "Choose from gallery" }));
    expect(within(gallery().getByRole("region", { name: "Playful" })).getByRole("button", { name: "Use the theme Konfetti" }).getAttribute("aria-current")).toBe("true");
  });

  it("takes one of the organisation's looks instead, which drops the survey's own", async () => {
    const { api } = await openLook();

    fireEvent.click(areas().getByRole("button", { name: "Choose from gallery" }));
    fireEvent.click(gallery().getByRole("button", { name: /^Our organisation's themes|^In use:/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Acme Event" }));

    await waitFor(() => expect(api.themeCalls).toEqual(["t2"]));
  });
});

describe("Create → Look: make it yours (W26 B)", () => {
  it("offers the look fonts under Type, each shown in its own face (AWK-143)", async () => {
    const { api } = await openLook();

    open("Parts", "Type");
    fireEvent.click(areas().getByRole("button", { name: /^Headings( |$)/ }));
    const anton = screen.getByRole("option", { name: "Anton" });
    expect(anton.style.fontFamily).toContain("Anton");
    expect(screen.getAllByRole("option")).toHaveLength(15);
    fireEvent.click(anton);

    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.fonts.heading.family).toBe("Anton"), saved);
  });

  it("changes any part in its folded area, counts the changes, and goes back to the look's choices", async () => {
    const { api, container } = await openLook();
    await pick("Konfetti");

    open("Parts", "Components", "Choices");
    fireEvent.click(areas().getByRole("group", { name: "Columns" }).querySelector("button:nth-child(3)")!);

    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.components?.choices?.columns).toBe("auto"), saved);
    expect(areas().getByText("changed 1 thing · for this survey")).toBeTruthy();
    await expectNoAxeViolations(container);
    fireEvent.click(areas().getByRole("button", { name: "Back to Konfetti's choices" }));
    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.components?.choices?.columns).toBe("two"), saved);
  });

  it("switches to dark mode with dark colours that pass the checks", async () => {
    const { api } = await openLook();
    await pick("Werkstatt");

    open("Parts", "Colours");
    choose("Mode", "Dark");

    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.mode).toBe("dark"), saved);
    expect(checkTheme(api.lookCalls.at(-1)!.tokens)).toEqual([]);
  });

  it("does not save a look that is hard to read, and says why", async () => {
    const { api } = await openLook();
    await pick("Klar");
    await waitFor(() => expect(api.lookCalls).toHaveLength(1), saved);

    open("Parts", "Colours");
    fireEvent.change(areas().getByRole("textbox", { name: "Text" }), { target: { value: "#ffffff" } });

    expect(await screen.findByText(/^! Hard to read: Text on Cards \(1 : 1\)\.$/)).toBeTruthy();
    expect(screen.getByText("Not saved: fix the checks first.")).toBeTruthy();
    expect(api.lookCalls).toHaveLength(1);
    // The survey's bar does not say "saved" while the theme is not.
    expect(screen.getByText("Draft · theme not saved")).toBeTruthy();
    expect(screen.queryByText("Draft · saved")).toBeNull();
  });

  it("sets the welcome style and the motion as compact choices under Pages (W55, W56)", async () => {
    const { api, container } = await openLook();

    open("Pages", "Pages");
    choose("Welcome style", "Ticket");
    fireEvent.click(areas().getByRole("button", { name: "Calm" }));

    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.pages?.welcome?.style).toBe("ticket"), saved);
    expect(api.lookCalls.at(-1)?.tokens.motion).toBe("calm");
    await expectNoAxeViolations(container);
  });

  it("holds the photo settings and the chat under Pages (AWK-143)", async () => {
    const { api, container } = await openLook();

    open("Pages", "Photo");
    choose("Motion", "Drift");
    fireEvent.click(within(areas().getByRole("group", { name: "Effect" })).getByRole("button", { name: "Duotone" }));
    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.photo).toMatchObject({ motion: "drift", effect: "duotone" }), saved);

    open("Pages", "Pages");
    choose("Chat", "Questions as messages");
    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.pages?.questions?.flow).toBe("conversation"), saved);
    await expectNoAxeViolations(container);
  });

  it("changes single motion effects from the preset, shows Custom, and goes back to the preset (W58)", async () => {
    const { api, container } = await openLook();

    open("Pages", "Pages");
    fireEvent.click(areas().getByRole("button", { name: "Calm" }));
    fireEvent.click(areas().getByRole("button", { name: "Adjust effects" }));
    fireEvent.click(areas().getByRole("switch", { name: "Questions rise in" }));
    fireEvent.click(within(areas().getByRole("group", { name: "Speed" })).getByRole("button", { name: "Brisk" }));

    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.motionEffects).toEqual({ rise: true, speed: "brisk" }), saved);
    expect(api.lookCalls.at(-1)?.tokens.motion).toBe("calm");
    expect(within(areas().getByRole("group", { name: "Motion" })).getByRole("button", { name: "Custom" }).getAttribute("aria-pressed")).toBe("true");
    await expectNoAxeViolations(container);

    fireEvent.click(areas().getByRole("button", { name: "Back to Calm" }));
    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.motionEffects).toBeUndefined(), saved);
    expect(within(areas().getByRole("group", { name: "Motion" })).queryByRole("button", { name: "Custom" })).toBeNull();
  });

  it("plays one effect in the preview beside Look (W58)", async () => {
    await openLook();

    open("Pages", "Pages");
    fireEvent.click(areas().getByRole("button", { name: "Adjust effects" }));
    fireEvent.click(areas().getByRole("button", { name: "Play Thank-you burst" }));

    await waitFor(() => expect(document.querySelector("iframe[src*='play=burst']")).not.toBeNull());
  });

  it("puts the fundraising looks in their groups, with their welcome styles (W55, AWK-144)", async () => {
    await openLook();

    fireEvent.click(areas().getByRole("button", { name: "Choose from gallery" }));
    const names = (group: string) => within(gallery().getByRole("region", { name: group })).getAllByRole("button", { name: /^Use the theme / }).map((card) => card.getAttribute("aria-label"));

    expect(names("With photos")).toEqual(["Use the theme Atelier", "Use the theme Panorama", "Use the theme Hope", "Use the theme Landscape · New"]);
    expect(names("Dark & premium")).toContain("Use the theme Candlelight");
    expect(names("Bold & graphic")).toContain("Use the theme Finish line");
  });

  it("keeps the survey's layout and header picture in the draft", async () => {
    const { api } = await openLook();
    await pick("Atelier");

    open("Pages", "Pages");
    choose("Questions", "One at a time");
    await waitFor(() => expect(api.saved.at(-1)?.layout).toBe("one-at-a-time"));
    open("Pages", "Logo, header & background");
    fireEvent.change(areas().getByLabelText("Header picture file"), { target: { files: [new File([new Uint8Array([137, 80])], "shop.png", { type: "image/png" })] } });

    await waitFor(() => expect(api.saved.at(-1)?.headerImage?.asset).toBe("a1"));
  });

  it("says why a logo or header picture was not used, offers no SVG, and shows a new header in the preview at once (AWK-100)", async () => {
    const api = new FakeDesignerApi();
    await openLook(api);
    open("Pages", "Logo, header & background");
    const frame = document.querySelector("iframe")!;
    const posted = vi.spyOn(frame.contentWindow!, "postMessage");

    expect(areas().getByLabelText("Logo file").getAttribute("accept")).toBe("image/png,image/jpeg,image/webp");
    fireEvent.change(areas().getByLabelText("Logo file"), { target: { files: [new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" })] } });
    expect((await areas().findByRole("alert")).textContent).toBe("Not used: please choose a JPG, PNG or WebP picture.");

    api.uploadRefusal = new ApiError(400, undefined, "POST /api/app/assets failed with 400.", { errors: { file: ["file-too-large"] } });
    fireEvent.change(areas().getByLabelText("Header picture file"), { target: { files: [new File([new Uint8Array([137, 80])], "huge.png", { type: "image/png" })] } });
    await waitFor(() => expect(areas().getAllByRole("alert").map((alert) => alert.textContent)).toContain("Not used: the picture is larger than 5 MB."));

    api.uploadRefusal = null;
    fireEvent.change(areas().getByLabelText("Header picture file"), { target: { files: [new File([new Uint8Array([137, 80])], "shop.png", { type: "image/png" })] } });
    await waitFor(() => expect(posted).toHaveBeenCalledWith(expect.objectContaining({ type: "askwerk:look", headerImage: { asset: "a1" } }), window.location.origin));
  });

  it("saves the look for the organisation, or says who may", async () => {
    const api = new FakeDesignerApi();
    await openLook(api);
    await pick("Sonne");

    fireEvent.click(areas().getByRole("button", { name: "More actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Save as our organisation's theme" }));
    fireEvent.change(within(screen.getByRole("dialog")).getByRole("textbox", { name: "Name" }), { target: { value: "Acme Summer" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save" }));
    expect((await screen.findByText("Saved as Acme Summer for the whole organisation.")).closest('[role="status"]')).toBeTruthy();

    api.saveThemeOutcome = new ApiError(403, "4bf92f3577b34da6a3ce929d0e0e4736", "role-not-allowed", { code: "role-not-allowed" });
    fireEvent.click(areas().getByRole("button", { name: "More actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Save as our organisation's theme" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save" }));
    const toast = await screen.findByRole("alert");
    expect(toast.textContent).toContain("The theme was not saved for the organisation");
    expect(toast.textContent).toContain("Only owners and admins save themes for the organisation.");
    expect(toast.textContent).toContain("4BF92F35");
    expect(api.savedThemes).toEqual(["Acme Summer"]);
  });

  it("says why a change of the theme was not saved, with the reference (W71)", async () => {
    const api = new FakeDesignerApi();
    api.setLook = () => Promise.reject(new ApiError(409, "0af7651916cd43dd8448eb211c80319c", "msg", { code: "archived" }));
    await openLook(api);
    await pick("Klar");

    const toast = await screen.findByRole("alert", {}, saved);
    expect(toast.textContent).toContain("The theme was not saved");
    expect(toast.textContent).toContain("The survey is archived and can only be read. Restore it first.");
    expect(toast.textContent).toContain("0AF76519");
    expect(screen.getByText("Not saved. Try again.")).toBeTruthy();
  });

  it("shows the invitation email and the PDF in the same Preview", async () => {
    await openLook();
    await pick("Papier");
    const preview = within(screen.getByRole("complementary", { name: "Preview" }));

    fireEvent.click(preview.getByRole("button", { name: "PDF" }));
    expect((preview.getByTitle("Survey as PDF") as HTMLIFrameElement).getAttribute("src")).toBe("/api/app/surveys/s1/pdf?language=en");
    fireEvent.click(preview.getByRole("button", { name: "Email" }));
    await waitFor(() => expect((preview.getByTitle("Invitation email") as HTMLIFrameElement).getAttribute("srcdoc")).toBe("<p>Hello</p>"));
  });
});

describe("Create → Look: Style as tiles, the Preview on its stage (W32, W33)", () => {
  it("shows Style as in the mockup: accent colour, three faces, shape, background, density and readability last", async () => {
    const { container } = await openLook();

    expect([...container.querySelectorAll(".sl-tab .sl-lbl")].map((label) => label.textContent)).toEqual(["Accent colour", "Type", "Shape", "Background", "Density"]);
    expect(areas().getByRole("group", { name: "Density" })).toBeTruthy();
    expect(container.querySelector(".sl-tab")!.lastElementChild!.previousElementSibling!.className).toBe("sl-readable");
    expect(within(areas().getByRole("group", { name: "Type" })).getAllByRole("button").map((tile) => tile.textContent)).toEqual(["AaSans", "AaCondensed", "AaSerif"]);
    expect(within(areas().getByRole("group", { name: "Background" })).getAllByRole("button").map((tile) => tile.textContent)).toEqual(["Colour", "Pattern", "Picture"]);
    expect(areas().getByText(/^Readable everywhere · text \d+\.\d : 1 · buttons \d+\.\d : 1$/)).toBeTruthy();
    expect(areas().getByText("for this survey")).toBeTruthy();
    expect(areas().queryByText("All colours")).toBeNull();
    expect(areas().queryByRole("button", { name: /^Mode( |$)/ })).toBeNull();
  });

  it("changes accent, type and background from the Style tab, a picture uploaded on the spot", async () => {
    const { api } = await openLook();

    fireEvent.click(areas().getByRole("button", { name: "#1f5f8b" }));
    fireEvent.click(areas().getByRole("button", { name: "Serif" }));
    fireEvent.click(areas().getByRole("button", { name: "Pattern" }));
    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.decoration?.pattern).toBe("confetti"), saved);
    fireEvent.change(areas().getByLabelText("Background picture file"), { target: { files: [new File([new Uint8Array([137, 80])], "hall.png", { type: "image/png" })] } });

    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.background?.image?.asset).toBe("a1"), saved);
    expect(api.lookCalls.at(-1)?.tokens.decoration).toBeUndefined();
    expect(api.lookCalls.at(-1)?.tokens.colours.accent).toBe("#1f5f8b");
    expect(api.lookCalls.at(-1)?.tokens.fonts.heading.family).toBe("IBM Plex Serif");
    expect(areas().getByRole("button", { name: "Picture" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("chooses the background picture in its panel: Askwerk's, or your own within the rules, calmed under the text (W46 B)", async () => {
    const { api } = await openLook();

    fireEvent.click(areas().getByRole("button", { name: "Picture" }));
    const panel = within(areas().getByRole("region", { name: "Picture" }));
    expect(panel.getByText("JPG, PNG or WebP · up to 5 MB · landscape, 2000 × 1300 px or more")).toBeTruthy();
    fireEvent.click(panel.getByRole("button", { name: "Mountains" }));
    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.decoration?.pattern).toBe("mountains"), saved);

    fireEvent.change(areas().getByLabelText("Background picture file"), { target: { files: [new File([new Uint8Array([1])], "notes.gif", { type: "image/gif" })] } });
    expect((await panel.findByRole("alert")).textContent).toBe("Not used: please choose a JPG, PNG or WebP picture.");
    // A 4000 × 200 strip is used, with a hint that it may look cut off (AWK-100).
    vi.stubGlobal("createImageBitmap", () => Promise.resolve({ width: 4000, height: 200, close: () => {} }));
    fireEvent.change(areas().getByLabelText("Background picture file"), { target: { files: [new File([new Uint8Array([137, 80])], "hall.png", { type: "image/png" })] } });
    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.background?.image?.asset).toBe("a1"), saved);
    expect(await panel.findByText("Used, but it may look cut off or blurred: a landscape picture of 2000 × 1300 px or more fits best.")).toBeTruthy();
    vi.unstubAllGlobals();
    // The picture in use is listed as the chosen one, not among Askwerk's.
    expect(panel.getByRole("button", { name: "Chosen picture" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.change(panel.getByRole("slider", { name: /Calm under the text/ }), { target: { value: "60" } });
    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.background?.overlayOpacity).toBe(0.6), saved);
    fireEvent.click(panel.getByRole("button", { name: "Done" }));
    expect(areas().queryByRole("region", { name: "Picture" })).toBeNull();
  });

  it("changes the colour of a plain background, and Colour or Pattern closes the picture panel", async () => {
    const { api } = await openLook();

    fireEvent.click(areas().getByRole("button", { name: "Picture" }));
    expect(areas().getByRole("region", { name: "Picture" })).toBeTruthy();
    fireEvent.click(areas().getByRole("button", { name: "Pattern" }));
    expect(areas().queryByRole("region", { name: "Picture" })).toBeNull();

    fireEvent.click(areas().getByRole("button", { name: "Picture" }));
    fireEvent.click(areas().getByRole("button", { name: "Colour" }));
    expect(areas().queryByRole("region", { name: "Picture" })).toBeNull();
    fireEvent.change(areas().getByRole("textbox", { name: "Background" }), { target: { value: "#fdf6e3" } });

    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.colours.background).toBe("#fdf6e3"), saved);
    expect(api.lookCalls.at(-1)?.tokens.decoration).toBeUndefined();
  });

  it("closes the gallery with its ✕ without changing the look", async () => {
    const { api } = await openLook();
    const before = api.lookCalls.length;

    fireEvent.click(areas().getByRole("button", { name: "Choose from gallery" }));
    fireEvent.click(gallery().getByRole("button", { name: "Close" }));

    expect(screen.queryByRole("dialog", { name: "Choose from gallery" })).toBeNull();
    expect(api.lookCalls.length).toBe(before);
  });

  it("offers Askwerk's photos by topic; choosing one copies it into the organisation's files (AWK-74)", async () => {
    const { api } = await openLook();

    fireEvent.click(areas().getByRole("button", { name: /^Picture$/ }));
    const animals = within(await within(areas().getByRole("region", { name: "Picture" })).findByRole("group", { name: "Animals" }));
    fireEvent.click(animals.getByRole("button", { name: "Pug Dog" }));

    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.background?.image?.asset).toBe("p1"), saved);
    expect(api.usedPictures).toEqual(["animals-pug"]);
    expect(within(areas().getByRole("region", { name: "Picture" })).getByRole("group", { name: "Holidays" })).toBeTruthy();
  });

  it("opens the picture panel at once when the page behind the survey is clicked in the preview (AWK-74)", async () => {
    await openLook();
    const frame = within(screen.getByRole("complementary", { name: "Preview" })).getByTitle("Survey preview") as HTMLIFrameElement;
    const from = (data: object) => window.dispatchEvent(new MessageEvent("message", { data, origin: window.location.origin, source: frame.contentWindow }));
    fireEvent.click(areas().getByRole("button", { name: /^Picture$/ }));
    const animals = within(await within(areas().getByRole("region", { name: "Picture" })).findByRole("group", { name: "Animals" }));
    fireEvent.click(animals.getByRole("button", { name: "Pug Dog" }));
    await waitFor(() => expect(areas().getByRole("button", { name: /^Picture$/ }).getAttribute("aria-pressed")).toBe("true"));
    fireEvent.click(within(areas().getByRole("region", { name: "Picture" })).getByRole("button", { name: "Done" }));
    fireEvent.click(areas().getByRole("tab", { name: "Parts" }));

    await act(async () => from({ type: "askwerk:pick", area: "background" }));

    await waitFor(() => expect(areas().getByRole("tab", { name: "Style" }).getAttribute("aria-selected")).toBe("true"));
    expect(areas().getByRole("region", { name: "Picture" })).toBeTruthy();
  });

  it("offers six text sizes, extra small to largest (W48, AWK-79)", async () => {
    const { api } = await openLook();
    open("Parts", "Type");

    fireEvent.click(areas().getByRole("button", { name: /^Text size( |$)/ }));
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Extra small", "Small", "Medium", "Large", "Extra large", "Largest"]);
    fireEvent.click(screen.getByRole("option", { name: "Largest" }));

    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.scale).toBe("xxl"), saved);
  });

  it("zooms the page out and back, also with Ctrl + scroll, and shows a tablet width", async () => {
    await openLook();
    const preview = within(screen.getByRole("complementary", { name: "Preview" }));
    const page = () => (preview.getByTitle("Survey preview") as HTMLIFrameElement).parentElement!;

    fireEvent.click(preview.getByRole("button", { name: "Zoom out" }));
    expect(preview.getByText("90 %")).toBeTruthy();
    expect(page().style.transform).toBe("scale(0.9)");
    fireEvent.click(preview.getByRole("button", { name: "Fit" }));
    expect(page().style.transform).toBe("");
    const wheel = new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, cancelable: true, bubbles: true });
    preview.getByRole("region", { name: "Zoom" }).dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    expect(await preview.findByText("110 %")).toBeTruthy();
    fireEvent.click(preview.getByRole("button", { name: "Tablet" }));
    expect(page().style.width).toBe("768px");
    expect(preview.getByRole("button", { name: "Tablet" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("says in the stage bar where the survey is, and jumps to the welcome and thank-you pages", async () => {
    await openLook();
    const preview = within(screen.getByRole("complementary", { name: "Preview" }));
    const frame = preview.getByTitle("Survey preview") as HTMLIFrameElement;
    const sent: unknown[] = [];
    frame.contentWindow!.addEventListener("message", (event) => sent.push(event.data));

    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: { type: "askwerk:preview-page", at: 2, pages: 4 }, origin: window.location.origin, source: frame.contentWindow }));
    });
    expect(preview.getByText(/^Page 2 of 4 ·/)).toBeTruthy();
    fireEvent.click(preview.getByRole("button", { name: "Thank you" }));
    fireEvent.click(preview.getByRole("button", { name: "Welcome" }));

    await waitFor(() => expect(sent).toContainEqual({ type: "askwerk:goto", target: "end" }));
    expect(sent).toContainEqual({ type: "askwerk:goto", target: "welcome" });
    expect(preview.getByRole("button", { name: "Open in new tab" })).toBeTruthy();
  });
});

describe("Create → Look: click a part of the preview to edit it (W44 A, AWK-69)", () => {
  it("turns the preview into a map of its parts and opens the settings of the part clicked there", async () => {
    await openLook();
    const preview = within(screen.getByRole("complementary", { name: "Preview" }));
    const frame = preview.getByTitle("Survey preview") as HTMLIFrameElement;
    const sent: unknown[] = [];
    frame.contentWindow!.addEventListener("message", (event) => sent.push(event.data));
    const from = (data: object) => window.dispatchEvent(new MessageEvent("message", { data, origin: window.location.origin, source: frame.contentWindow }));

    await act(async () => from({ type: "askwerk:preview-ready" }));
    // The preview's frame loads first; under a full parallel run that can take more than the default second.
    await waitFor(() => expect(sent.some((message) => (message as { type?: string }).type === "askwerk:pick-mode")).toBe(true), { timeout: 3000 });
    const mode = sent.find((message) => (message as { type?: string }).type === "askwerk:pick-mode") as { labels: Record<string, string> };
    expect(mode.labels["components/choices"]).toBe("Choices · click to edit");

    await act(async () => from({ type: "askwerk:pick", area: "components", part: "choices" }));
    await waitFor(() => expect(areas().getByRole("tab", { name: "Parts" }).getAttribute("aria-selected")).toBe("true"));
    expect(areas().getByRole("button", { name: /^Choices/ }).getAttribute("aria-expanded")).toBe("true");

    await act(async () => from({ type: "askwerk:pick", area: "header" }));
    await waitFor(() => expect(areas().getByRole("tab", { name: "Pages" }).getAttribute("aria-selected")).toBe("true"));

    // Try (W46 A): the preview is the survey; Edit picks again.
    fireEvent.click(preview.getByRole("button", { name: "Try" }));
    await waitFor(() => expect(sent).toContainEqual({ type: "askwerk:pick-mode", off: true }));
    expect(preview.getByRole("button", { name: "Try" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(preview.getByRole("button", { name: "Edit" }));
    await waitFor(() => expect(sent.filter((message) => (message as { type?: string; labels?: unknown }).type === "askwerk:pick-mode" && (message as { labels?: unknown }).labels !== undefined).length).toBeGreaterThan(1));

    // Only the preview beside the settings may pick.
    await act(async () => window.dispatchEvent(new MessageEvent("message", { data: { type: "askwerk:pick", area: "components", part: "buttons" }, origin: "https://elsewhere.example", source: frame.contentWindow })));
    expect(areas().getByRole("tab", { name: "Pages" }).getAttribute("aria-selected")).toBe("true");
  });
});

describe("lookEditing", () => {
  it("sets and removes a setting by its path, and counts what differs", () => {
    const werkstatt = themePresets[0]!.tokens;
    const changed = setAt(werkstatt, ["components", "choices", "columns"], "two");

    expect(changed.components?.choices?.columns).toBe("two");
    expect(changesBetween(werkstatt, changed)).toBe(1);
    expect(setAt(changed, ["components", "choices", "columns"], undefined).components).toBeUndefined();
  });

  it("makes dark colours that pass the checks for every look", () => {
    for (const preset of themePresets) {
      expect(checkTheme({ ...preset.tokens, mode: "dark", darkColours: darkColoursFor(preset.tokens.colours) })).toEqual([]);
    }
  });
});

describe("Create → Theme for everyone (W50, AWK-83)", () => {
  it("always shows all four tabs, with no way to another view, and the preview picks parts in Edit", async () => {
    render(<Designer api={new FakeDesignerApi()} surveyId="s1" initialLocale="en" newId={sequentialIds()} autosaveDelayMs={0} previewEmail={() => Promise.resolve("<p>Hello</p>")} />);
    await screen.findByRole("navigation", { name: "Outline" });
    fireEvent.click(tabs().getByRole("link", { name: "Theme" }));
    await screen.findByRole("complementary", { name: "Theme settings" });

    expect(areas().getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Style", "Parts", "Pages", "Email & PDF"]);
    expect(areas().queryByRole("button", { name: "Switch to Advanced" })).toBeNull();
    const frame = within(screen.getByRole("complementary", { name: "Preview" })).getByTitle("Survey preview") as HTMLIFrameElement;
    const sent: unknown[] = [];
    frame.contentWindow!.addEventListener("message", (event) => sent.push(event.data));
    await act(async () => window.dispatchEvent(new MessageEvent("message", { data: { type: "askwerk:preview-ready" }, origin: window.location.origin, source: frame.contentWindow })));
    await waitFor(() => expect(sent.some((message) => (message as { type?: string }).type === "askwerk:pick-mode")).toBe(true));
  });
});

describe("Create → Theme of a survey kit (W49c, AWK-82): the kit picks a theme", () => {
  it("shows a menu of the organisation's themes instead of the look editor, and the kit's surveys that follow it", async () => {
    const api = new FakeDesignerApi();
    api.storedLook = { ...api.storedLook, themeId: "t2", kit: { id: "k1", name: "Employee pulse", surveysMade: 4 } };

    const { container } = await openLook(api);

    expect(areas().getByText("Survey kits")).toBeTruthy();
    expect(areas().getByText("Employee pulse")).toBeTruthy();
    expect(areas().getByRole("button", { name: "Theme Acme Event" })).toBeTruthy();
    expect(areas().getByText(/Surveys made from this kit use this theme and follow its changes\./).textContent).toBe("Surveys made from this kit use this theme and follow its changes. 4 surveys use it now.");
    expect(areas().getByRole("link", { name: "Edit Acme Event in Themes" }).getAttribute("href")).toBe("/look?theme=t2");
    expect(areas().queryByRole("tab", { name: "Style" })).toBeNull();
    expect(areas().queryByRole("button", { name: "Choose from gallery" })).toBeNull();
    expect(within(screen.getByRole("complementary", { name: "Preview" })).getByTitle("Survey preview")).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it("uses the theme chosen in the menu for the kit", async () => {
    const api = new FakeDesignerApi();
    api.storedLook = { ...api.storedLook, themeId: "t2", kit: { id: "k1", name: "Employee pulse", surveysMade: 1 } };
    await openLook(api);

    fireEvent.click(areas().getByRole("button", { name: /^Theme / }));
    fireEvent.click(screen.getByRole("option", { name: "Acme Standard" }));

    await waitFor(() => expect(api.themeCalls).toEqual(["t1"]));
    expect(await areas().findByRole("link", { name: "Edit Acme Standard in Themes" })).toBeTruthy();
    expect(areas().getByText(/Surveys made from this kit/).textContent).toContain("changes. 1 survey uses it now.");
  });
});

describe("Create → Theme of a survey made from a kit (W49c, AWK-82)", () => {
  function fromKit() {
    const api = new FakeDesignerApi();
    api.storedLook = { ...api.storedLook, themeId: "t2", madeFromKit: { id: "k1", name: "Employee pulse" } };

    return api;
  }

  it("says the survey follows the kit's theme, and how to give it its own", async () => {
    const { container } = await openLook(fromKit());

    expect(areas().getByText("Acme Event", { selector: "b" })).toBeTruthy();
    expect(areas().getByRole("link", { name: "Employee pulse" }).getAttribute("href")).toBe("/templates");
    expect(areas().getByText(/follows changes to Acme Event/)).toBeTruthy();
    expect(areas().getByText("Changes to Acme Event in Themes reach this survey. To change only this survey, give it its own theme.")).toBeTruthy();
    expect(areas().queryByRole("tab", { name: "Style" })).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("makes the theme this survey's own look, then shows the editor", async () => {
    const api = fromKit();
    await openLook(api);

    fireEvent.click(areas().getByRole("button", { name: "Make it this survey's own" }));

    await waitFor(() => expect(api.lookCalls.at(-1)?.lookBase).toBe("theme:t2"));
    expect(await areas().findByRole("tab", { name: "Style" })).toBeTruthy();
  });

  it("opens the gallery to choose another theme", async () => {
    await openLook(fromKit());

    fireEvent.click(areas().getByRole("button", { name: "Choose another theme" }));

    expect(screen.getByRole("dialog", { name: "Choose from gallery" })).toBeTruthy();
  });
});

describe("Create → Look: Style edits the colours the survey shows (AWK-99)", () => {
  it("changes a dark look's dark accent and background, with readable text on the accent, and saves", async () => {
    const { api } = await openLook();
    await pick("Nacht");
    await waitFor(() => expect(api.lookCalls).toHaveLength(1), saved);
    const nacht = themePresets.find((preset) => preset.id === "nacht")!.tokens;

    expect((areas().getByRole("textbox", { name: "Background" }) as HTMLInputElement).value).toBe(nacht.darkColours!.background);
    const swatches = within(areas().getByRole("group", { name: "Accent colour" })).getAllByRole("button");
    expect(swatches[0]!.getAttribute("aria-label")).toBe(nacht.darkColours!.accent);
    fireEvent.click(swatches[2]!);

    await waitFor(() => expect(api.lookCalls).toHaveLength(2), saved);
    const sent = api.lookCalls.at(-1)!.tokens;
    expect(sent.darkColours!.accent).toBe(swatches[2]!.getAttribute("aria-label"));
    expect(sent.colours).toEqual(nacht.colours);
    expect(checkTheme(sent).filter((issue) => issue.severity === "error")).toEqual([]);

    fireEvent.change(areas().getByRole("textbox", { name: "Background" }), { target: { value: "#000000" } });
    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.darkColours?.background).toBe("#000000"), saved);
    expect(api.lookCalls.at(-1)!.tokens.colours.background).toBe(nacht.colours.background);
  });

  it("sets readable text on the accent, and for a look that follows the device both the light and the dark accent", () => {
    const werkstatt = themePresets[0]!.tokens;
    const light = withAccent(werkstatt, "#f5d90a");

    expect(light.colours).toMatchObject({ accent: "#f5d90a", onAccent: "#000000" });
    expect(withAccent(werkstatt, "#1f5f8b").colours.onAccent).toBe("#ffffff");

    const auto = withAccent({ ...werkstatt, mode: "auto", darkColours: darkColoursFor(werkstatt.colours) }, "#1f5f8b");
    expect(auto.colours.accent).toBe("#1f5f8b");
    expect(auto.darkColours!.accent).not.toBe("#1f5f8b");
    expect(checkTheme(auto).filter((issue) => issue.severity === "error")).toEqual([]);

    const background = withBackground({ ...werkstatt, mode: "auto", darkColours: darkColoursFor(werkstatt.colours) }, "#fdf6e3");
    expect(background.colours.background).toBe("#fdf6e3");
    expect(background.darkColours!.background).not.toBe("#fdf6e3");
  });

  it("keeps the look's own accent first and the swatches in their order after another is picked", () => {
    const werkstatt = themePresets[0]!.tokens;
    const before = accentSwatches(werkstatt, "#d2440f");
    const after = accentSwatches(withAccent(werkstatt, before[2]!), "#d2440f");

    expect(before[0]).toBe("#d2440f");
    expect(after).toEqual(before);
    // A colour set under Parts shows second, so it can be seen chosen.
    expect(accentSwatches(withAccent(werkstatt, "#123456"), "#d2440f").slice(0, 2)).toEqual(["#d2440f", "#123456"]);
  });

  it("chooses which pattern under Style, and keeps the background colour", async () => {
    const { api } = await openLook();

    fireEvent.click(areas().getByRole("button", { name: "Pattern" }));
    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.decoration?.pattern).toBe("confetti"), saved);
    fireEvent.click(areas().getByRole("button", { name: /^Pattern Confetti/ }));
    fireEvent.click(screen.getByRole("option", { name: "Dots" }));

    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.decoration?.pattern).toBe("dots"), saved);
    expect(areas().getByRole("textbox", { name: "Background" })).toBeTruthy();
  });
});

describe("Create → Look: back to where the look started (AWK-99)", () => {
  it("records what the survey followed, and goes back to it after a reload", async () => {
    const api = new FakeDesignerApi();
    const standard = themePresets.find((preset) => preset.id === "klar")!.tokens;
    api.themes = [{ id: "t1", name: "Acme Standard", isDefault: true, tokens: standard }];
    api.storedLook = { tokens: standard, own: false, lookBase: null, themeId: null };
    const { unmount } = await openLook(api);

    expect(areas().getByText("Acme Standard")).toBeTruthy();
    fireEvent.click(areas().getByRole("button", { name: "Pill" }));
    await waitFor(() => expect(api.lookCalls.at(-1)?.lookBase).toBe("theme:t1"), saved);
    unmount();

    await openLook(api);
    expect(areas().getByText("changed 1 thing · for this survey")).toBeTruthy();
    fireEvent.click(areas().getByRole("button", { name: "More actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Back to Acme Standard's choices" }));

    await waitFor(() => expect(api.lookCalls.at(-1)?.tokens.corners).toBe(standard.corners), saved);
    await waitFor(() => expect(document.activeElement).toBe(areas().getByRole("button", { name: "More actions" })));
  });

  it("offers no way back for an own look that did not record where it started", async () => {
    const api = new FakeDesignerApi();
    api.storedLook = { tokens: themePresets[0]!.tokens, own: true, lookBase: null, themeId: null };
    await openLook(api);

    fireEvent.click(areas().getByRole("button", { name: "More actions" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Save as our organisation's theme"]);
    expect(areas().getByText("Own theme")).toBeTruthy();
  });
});

describe("Create → Look: the focus after closing (AWK-99)", () => {
  it("opens the save dialog on its name, and gives the focus back to the menu button after Cancel; Done gives it to Picture", async () => {
    await openLook();

    fireEvent.click(areas().getByRole("button", { name: "More actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Save as our organisation's theme" }));
    const dialog = within(screen.getByRole("dialog", { name: "Save as our organisation's theme" }));
    expect(document.activeElement).toBe(dialog.getByRole("textbox", { name: "Name" }));
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(areas().getByRole("button", { name: "More actions" })));

    fireEvent.click(areas().getByRole("button", { name: "Picture" }));
    fireEvent.click(within(areas().getByRole("region", { name: "Picture" })).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(document.activeElement).toBe(areas().getByRole("button", { name: "Picture" })));
  });
});

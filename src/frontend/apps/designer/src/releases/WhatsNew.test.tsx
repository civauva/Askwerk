// SPDX-License-Identifier: AGPL-3.0-only
import type { Locale } from "@askwerk/schema";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeReleasesClient, releasesOf, v130, v132, v140, v150 } from "./testing";
import { useReleases } from "./useReleases";
import { WhatsNewDialog } from "./WhatsNewDialog";

afterEach(cleanup);

/** The app's part of What's new: the notes once loaded, the dialog while it is due. */
function App({ client, seen, locale = "en", onSeeAll = () => undefined }: { client: FakeReleasesClient; seen: string | null; locale?: Locale; onSeeAll?: () => void }) {
  const { line, whatsNew, markSeen } = useReleases(client, locale, seen);

  return (
    <>
      <p>{line === null ? "loading" : `${line.version} ${line.isNew ? "new" : "seen"}`}</p>
      {whatsNew !== null && <WhatsNewDialog {...whatsNew} locale={locale} onClose={markSeen} onSeeAll={() => (markSeen(), onSeeAll())} />}
    </>
  );
}

function shown(seen: string | null, answer = releasesOf([v150, v140, v132, v130]), locale: Locale = "en") {
  const client = new FakeReleasesClient();
  client.answer = answer;
  const onSeeAll = vi.fn();
  const view = render(<App client={client} seen={seen} locale={locale} onSeeAll={onSeeAll} />);

  return { client, onSeeAll, ...view };
}

describe("What's new: once per person and version (W51, AWK-84)", () => {
  it("opens for a version the person has not seen: its date, title, points and screenshots", async () => {
    const { container } = shown("1.4.0");

    const dialog = within(await screen.findByRole("dialog", { name: "Survey kits and Themes" }));

    expect(dialog.getByText("What's new · Version 1.5.0 · 14 Nov 2026")).toBeTruthy();
    expect(dialog.getByText("Templates are now Survey kits")).toBeTruthy();
    expect(dialog.getByText("A kit picks a theme, and every survey made from it follows that theme.")).toBeTruthy();
    expect(dialog.getByText("The Library in the menu")).toBeTruthy();
    expect(dialog.queryByText("controls in table rows keep space above and below.")).toBeNull();
    expect(dialog.getAllByRole("button", { name: /^Enlarge screenshot/ }).length).toBe(2);
    expect(dialog.getByText("1 / 2")).toBeTruthy();
    expect(dialog.queryByText(/earlier version/)).toBeNull();
    expect(screen.getByText("1.5.0 new")).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it("stores the version as seen on Got it, and does not come back", async () => {
    const { client, rerender } = shown("1.4.0");
    const gotIt = await screen.findByRole("button", { name: "Got it" });
    expect(document.activeElement).toBe(gotIt);

    fireEvent.click(gotIt);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(client.calls).toContainEqual(["saveSeenVersion", "1.5.0"]);
    expect(screen.getByText("1.5.0 seen")).toBeTruthy();
    rerender(<App client={client} seen="1.4.0" />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("stores it too when closed with Escape, or by See all versions, which opens the history", async () => {
    const { client, onSeeAll } = shown("1.4.0");
    fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
    expect(client.calls).toContainEqual(["saveSeenVersion", "1.5.0"]);
    cleanup();

    const second = shown("1.4.0");
    fireEvent.click(await screen.findByRole("link", { name: "See all versions" }));

    expect(second.onSeeAll).toHaveBeenCalled();
    expect(onSeeAll).not.toHaveBeenCalled();
    expect(second.client.calls).toContainEqual(["saveSeenVersion", "1.5.0"]);
  });

  it("says how many earlier versions came at once", async () => {
    shown("1.3.0");

    expect(await screen.findByText("and 2 earlier versions")).toBeTruthy();
  });

  it("does not open for a version already seen, a fix-only version or a development build", async () => {
    shown("1.5.0");
    await screen.findByText("1.5.0 seen");
    expect(screen.queryByRole("dialog")).toBeNull();
    cleanup();

    shown("1.3.0", releasesOf([v132, v130]));
    await screen.findByText("1.3.2 new");
    expect(screen.queryByRole("dialog")).toBeNull();
    cleanup();

    shown(null, releasesOf([v150, v140], "0.0.0-dev", true));
    await screen.findByText("0.0.0-dev seen");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not open when the running version has no notes", async () => {
    shown(null, releasesOf([v140], "1.5.0"));

    await screen.findByText("1.5.0 seen");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens for someone who has seen no version yet, without counting earlier versions", async () => {
    shown(null);

    await screen.findByRole("dialog", { name: "Survey kits and Themes" });
    expect(screen.queryByText(/earlier version/)).toBeNull();
  });

  it("enlarges a screenshot on a click, and steps to the other one", async () => {
    shown("1.4.0");

    fireEvent.click((await screen.findAllByRole("button", { name: /^Enlarge screenshot/ }))[0]!);
    const enlarged = within(screen.getByRole("dialog", { name: "Templates are now Survey kits" }));

    expect(enlarged.getByRole("img").getAttribute("src")).toBe("/api/app/releases/1.5.0/images/kits.png");
    fireEvent.click(enlarged.getByRole("button", { name: "Next screenshot" }));
    expect(enlarged.getByRole("img").getAttribute("src")).toBe("/api/app/releases/1.5.0/images/themes.png");
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Templates are now Survey kits" }), { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "Survey kits and Themes" })).toBeTruthy();
  });

  it("speaks German", async () => {
    shown("1.4.0", releasesOf([v150, v140, v132, v130]), "de");

    expect(await screen.findByText("Neuigkeiten · Version 1.5.0 · 14. Nov. 2026")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Verstanden" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Alle Versionen" })).toBeTruthy();
  });
});

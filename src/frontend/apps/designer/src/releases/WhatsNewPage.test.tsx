// SPDX-License-Identifier: AGPL-3.0-only
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { releasesOf, v130, v132, v140, v150 } from "./testing";
import { WhatsNewPage } from "./WhatsNewPage";

afterEach(cleanup);

describe("WhatsNewPage: every version, newest first (W51, AWK-84)", () => {
  it("lists the versions with their dates and shows each as a card, the running one marked", async () => {
    const { container } = render(<WhatsNewPage releases={releasesOf([v150, v140, v132, v130])} locale="en" />);

    expect(screen.getByRole("heading", { level: 1, name: "What's new" })).toBeTruthy();
    expect(screen.getByText("Every version of this Askwerk, newest first. You run version 1.5.0.")).toBeTruthy();
    const list = within(screen.getByRole("navigation", { name: "Versions" }));
    expect(list.getAllByRole("link").map((link) => link.textContent)).toEqual(["1.5.0 14 Nov", "1.4.0 13 Nov", "1.3.2 10 Nov", "1.3.0 4 Nov"]);
    expect(list.getByRole("link", { name: /^1\.4\.0/ }).getAttribute("href")).toBe("#version-1.4.0");
    const current = within(screen.getByRole("article", { name: "1.5.0" }));
    expect(current.getByText("your version")).toBeTruthy();
    expect(current.getByText("14 Nov 2026")).toBeTruthy();
    expect(current.getByText("Templates are now Survey kits")).toBeTruthy();
    expect(current.getByText("Fixed:")).toBeTruthy();
    expect(current.getAllByRole("button", { name: /^Enlarge screenshot/ }).length).toBe(3);
    expect(within(screen.getByRole("article", { name: "1.4.0" })).queryByText("your version")).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("folds a version with only fixes to one line that opens on a click", () => {
    render(<WhatsNewPage releases={releasesOf([v150, v140, v132, v130])} locale="en" />);
    const fixes = within(screen.getByRole("article", { name: "1.3.2" }));

    const toggle = fixes.getByRole("button", { name: /1\.3\.2.*2 fixes/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(fixes.queryByText("the survey list keeps its page after going back.")).toBeNull();
    fireEvent.click(toggle);

    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(fixes.getByText("the survey list keeps its page after going back.")).toBeTruthy();
  });

  it("enlarges a screenshot on a click", () => {
    render(<WhatsNewPage releases={releasesOf([v150, v140])} locale="en" />);

    fireEvent.click(within(screen.getByRole("article", { name: "1.4.0" })).getByRole("button", { name: /^Enlarge screenshot/ }));

    expect(within(screen.getByRole("dialog", { name: "Demo surveys" })).getByRole("img").getAttribute("src")).toBe("/api/app/releases/1.4.0/images/demo.png");
  });

  it("says when there are no notes yet, and that this is a development build", () => {
    render(<WhatsNewPage releases={releasesOf([], "0.0.0-dev", true)} locale="en" />);

    expect(screen.getByText("Every version of this Askwerk, newest first. You run a development build.")).toBeTruthy();
    expect(screen.getByText("No release notes yet. They appear here with the next version.")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Versions" })).toBeNull();
  });

  it("speaks German", () => {
    render(<WhatsNewPage releases={releasesOf([v150, v132])} locale="de" />);

    expect(screen.getByRole("heading", { level: 1, name: "Neuigkeiten" })).toBeTruthy();
    expect(screen.getByText("Jede Version dieses Askwerk, die neueste zuerst. Sie nutzen Version 1.5.0.")).toBeTruthy();
    expect(screen.getByText("Ihre Version")).toBeTruthy();
    expect(screen.getByRole("button", { name: /1\.3\.2.*2 Korrekturen/ })).toBeTruthy();
  });

  it("shows nothing but its heading while the notes load, and counts as seen once they are there", () => {
    const onOpened = vi.fn();
    const { rerender } = render(<WhatsNewPage releases={null} locale="en" onOpened={onOpened} />);

    expect(screen.getByRole("heading", { level: 1, name: "What's new" })).toBeTruthy();
    expect(screen.queryByRole("article")).toBeNull();
    expect(onOpened).not.toHaveBeenCalled();
    rerender(<WhatsNewPage releases={releasesOf([v150])} locale="en" onOpened={onOpened} />);
    expect(onOpened).toHaveBeenCalled();
  });
});

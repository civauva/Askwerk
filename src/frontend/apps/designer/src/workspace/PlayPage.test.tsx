// SPDX-License-Identifier: AGPL-3.0-only
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PreviewPanel } from "../designer/Preview";
import { PlayPage } from "./PlayPage";
import { workspaceText } from "./SurveyBar";
import { FakeWorkspaceSurveys } from "./testing";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("Play in a tab of its own", () => {
  it("shows the survey with the side panel's bar: the note, Approve, the widths and Restart, without a close button", async () => {
    const { container } = render(<PlayPage surveys={new FakeWorkspaceSurveys()} surveyId="s1" locale="en" />);
    const preview = within(screen.getByRole("complementary", { name: "Preview" }));

    expect(await preview.findByRole("heading", { level: 1 })).toBeTruthy();
    expect(preview.getByText("Preview · answers are not saved")).toBeTruthy();
    expect(preview.getByRole("group", { name: "Width" })).toBeTruthy();
    expect(preview.getByRole("button", { name: "Restart" })).toBeTruthy();
    expect(preview.queryByRole("button", { name: "Close preview" })).toBeNull();
    expect(preview.queryByRole("separator")).toBeNull();
    expect(preview.getByTitle("Survey preview").getAttribute("src")).toBe("/s/s1?preview");
    await expectNoAxeViolations(container);
  });
});

describe("The side panel's width", () => {
  it("changes with the arrow keys and is kept for the next time", () => {
    render(<PreviewPanel t={workspaceText("en")} surveyId="s1" onClose={() => undefined} />);
    const edge = screen.getByRole("separator", { name: "Preview width: drag, or use the arrow keys" });

    fireEvent.keyDown(edge, { key: "ArrowLeft" });
    fireEvent.keyDown(edge, { key: "ArrowLeft", shiftKey: true });

    expect(edge.getAttribute("aria-valuenow")).toBe("720");
    expect(window.localStorage.getItem("askwerk.previewWidth")).toBe("720");
    cleanup();

    render(<PreviewPanel t={workspaceText("en")} surveyId="s1" onClose={() => undefined} />);
    expect(screen.getByRole("separator").getAttribute("aria-valuenow")).toBe("720");
  });
});

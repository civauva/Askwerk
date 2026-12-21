// SPDX-License-Identifier: AGPL-3.0-only
import type { ResponseSeen } from "@askwerk/app-client";
import type { SurveyDefinition } from "@askwerk/schema";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Runner } from "./Runner";
import { FakeRunClient, sampleDefinition } from "./testing";

afterEach(cleanup);

const seen = (pages: ResponseSeen["pages"], status: "complete" | "partial" = "complete", changed: Record<string, string> = {}): ResponseSeen<SurveyDefinition> => ({
  survey: { id: "s1", organisation: "Acme", state: "open", definition: sampleDefinition },
  response: { status, pageId: "p2", language: "en", answers: { q1: { number: 4 }, q2: { options: ["1"] }, q3: { option: "1" } } },
  version: 1,
  pages,
  changed,
  name: "Robert Krabb",
});

const open = (view: ResponseSeen<SurveyDefinition>, page?: string) =>
  render(<Runner client={new FakeRunClient()} surveyId="s1" initialLocale="de" reducedMotion seen={view} {...(page !== undefined && { seenPage: page })} />);

describe("a response as the person saw it (W77, AWK-139)", () => {
  it("shows every page they went through in their language, their answers chosen, nothing to change", async () => {
    const view = open(seen([
      { id: "p1", title: "Your visit", state: "shown", savedAt: "2026-12-21T12:37:00Z", why: null },
      { id: "p2", title: "", state: "shown", savedAt: null, why: null },
    ], "complete", { q2: "Recommendation" }));

    expect(await screen.findByText("Your visit")).toBeTruthy();
    expect(screen.getByText(/Page 1 of 2/)).toBeTruthy();
    expect(screen.getByText(/seen \d\d:\d\d/)).toBeTruthy();
    expect(screen.getAllByText(/seen/)).toHaveLength(1);
    expect((screen.getByRole("checkbox", { name: "Search engine" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("checkbox", { name: "Search engine" }) as HTMLInputElement).matches(":disabled")).toBe(true);
    expect(screen.getByText("was Recommendation")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Send|Next/ })).toBeNull();
    await expectNoAxeViolations(view.container);
  });

  it("says why the logic skipped a page, and where a partial response stopped", async () => {
    open(seen([
      { id: "p1", title: "Your visit", state: "skipped", savedAt: null, why: "“How satisfied are you?” is at most 2" },
      { id: "p2", title: "", state: "not-reached", savedAt: null, why: null },
    ], "partial"));

    expect(await screen.findByText("Page 1 · “Your visit” was not shown: “How satisfied are you?” is at most 2")).toBeTruthy();
    expect(screen.getByText("Stopped here")).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("shows one page alone, for the full-size view page by page", async () => {
    open(seen([
      { id: "p1", title: "Your visit", state: "shown", savedAt: null, why: null },
      { id: "p2", title: "", state: "shown", savedAt: null, why: null },
    ]), "p2");

    expect(await screen.findByText(/Page 2 of 2/)).toBeTruthy();
    expect(screen.queryByText("Your visit")).toBeNull();
  });
});

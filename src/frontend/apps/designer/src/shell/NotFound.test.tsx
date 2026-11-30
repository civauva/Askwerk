// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError } from "@askwerk/app-client";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotFoundPage, SurveyGate } from "./NotFound";

afterEach(cleanup);

describe("Not found (AWK-99)", () => {
  it("says the page does not exist and leads back to Surveys", () => {
    const onBack = vi.fn();
    render(<NotFoundPage locale="en" onBack={onBack} />);

    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Go to Surveys" }));
    expect(onBack).toHaveBeenCalled();
  });

  it("shows a survey's screens, and Survey not found when the server does not know it", async () => {
    const known = { summary: () => Promise.resolve({} as never) };
    const unknown = { summary: () => Promise.reject(new ApiError(404, undefined, "not-found", {})) };
    const gone = <NotFoundPage locale="de" kind="survey" onBack={vi.fn()} />;

    const { rerender } = render(
      <SurveyGate key="a" surveys={known} surveyId="a" notFound={gone}>
        <p>Questions</p>
      </SurveyGate>,
    );
    expect(screen.getByText("Questions")).toBeTruthy();

    rerender(
      <SurveyGate key="b" surveys={unknown} surveyId="b" notFound={gone}>
        <p>Questions</p>
      </SurveyGate>,
    );
    expect(await screen.findByRole("heading", { name: "Umfrage nicht gefunden" })).toBeTruthy();
  });
});

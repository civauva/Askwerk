// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FailureProvider, LoadFailed, reasonOf, referenceOf, useFailure } from "./failure";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const trace = "0af7651916cd43dd8448eb211c80319c";

function Buttons({ caught, retry }: { caught: unknown; retry?: () => void }) {
  const { fail, done } = useFailure();

  return (
    <>
      <button type="button" onClick={() => fail("The people were not added", caught, retry === undefined ? {} : { retry })}>
        fail
      </button>
      <button type="button" onClick={() => done("4,439 people added")}>
        done
      </button>
    </>
  );
}

describe("Errors say why (W71, AWK-129)", () => {
  it("gives the reference as the first 8 characters of the trace", () => {
    expect(referenceOf(trace)).toBe("0AF76519");
    expect(referenceOf(undefined)).toBeUndefined();
  });

  it("finds the sentence for a code, a validation code, a page's own sentence, a role, a server error and no connection", () => {
    expect(reasonOf(new ApiError(409, trace, "x", { code: "not-published" }), "de").text).toBe(
      "Diese Umfrage ist noch ein Entwurf. Veröffentlichen Sie sie zuerst (Einstellungen → Status) und versuchen Sie es dann noch einmal.",
    );
    expect(reasonOf(new ApiError(400, trace, "x", { errors: { file: ["no-rows"] } }), "en").text).toBe("The file has no rows.");
    expect(reasonOf(new ApiError(400, trace, "x", { errors: { file: ["no-rows"] } }), "en", { "no-rows": "The file has no rows below the header." }).text).toBe("The file has no rows below the header.");
    expect(reasonOf(new ApiError(403, trace, "x"), "en").text).toBe("Your role does not allow this. An owner or admin of the organisation can.");
    expect(reasonOf(new ApiError(409, trace, "x", { code: "something-new" }), "en").text).toMatch(/^Askwerk had a problem and saved nothing/);
    expect(reasonOf(new ApiError(500, trace, "x"), "en")).toEqual({ text: expect.stringMatching(/give your administrator the reference/), reference: "0AF76519", unreachable: false, code: undefined });
    expect(reasonOf(new ApiError(0, trace, "x"), "en").unreachable).toBe(true);
    expect(reasonOf(new Error("boom"), "en").reference).toBeUndefined();
  });

  it("shows an error that stays, with the reason, the reference and Copy; the same error twice shows once", async () => {
    const writeClipboard = vi.fn(() => Promise.resolve());
    const { container } = render(
      <FailureProvider locale="en" writeClipboard={writeClipboard}>
        <Buttons caught={new ApiError(409, trace, "x", { code: "not-published" })} />
      </FailureProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "fail" }));
    fireEvent.click(screen.getByRole("button", { name: "fail" }));
    const toast = within(screen.getByRole("alert"));

    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(toast.getByText("The people were not added")).toBeTruthy();
    expect(toast.getByText("0AF76519")).toBeTruthy();
    await expectNoAxeViolations(container);
    fireEvent.click(toast.getByRole("button", { name: "Copy" }));
    expect(writeClipboard).toHaveBeenCalledWith("0AF76519");
    expect(await toast.findByRole("button", { name: "Copied" })).toBeTruthy();
    fireEvent.click(toast.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says Askwerk cannot be reached, with Try again, when there is no connection", () => {
    const retry = vi.fn();
    render(
      <FailureProvider locale="de">
        <Buttons caught={new ApiError(0, trace, "x")} retry={retry} />
      </FailureProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "fail" }));
    const toast = within(screen.getByRole("alert"));

    expect(toast.getByText("Askwerk ist nicht erreichbar")).toBeTruthy();
    fireEvent.click(toast.getByRole("button", { name: "Noch einmal" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("lets a success go away after 5 seconds", () => {
    vi.useFakeTimers();
    render(
      <FailureProvider locale="en">
        <Buttons caught={null} />
      </FailureProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "done" }));
    expect(within(screen.getByRole("status")).getByText("4,439 people added")).toBeTruthy();
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows what could not load, why, and the reference in place of a page", () => {
    render(<LoadFailed title="The diagnostics were not loaded" caught={new ApiError(500, trace, "x")} locale="en" />);

    const block = within(screen.getByRole("alert"));
    expect(block.getByText("The diagnostics were not loaded")).toBeTruthy();
    expect(block.getByText("0AF76519")).toBeTruthy();
  });
});

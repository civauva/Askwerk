// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type RestoreClient, type RestoreFacts, type RestoreProgress } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SetupWizard } from "./SetupWizard";
import { FakeAuthClient } from "./testing";

afterEach(() => (cleanup(), vi.useRealTimers()));

const trace = "4bf92f3577b34da6a3ce929d0e0e4736";
const refusal = (problem: Record<string, string>) => {
  const answer = Promise.reject(new ApiError(400, trace, "refused", problem));
  answer.catch(() => undefined);
  return answer;
};

const facts: RestoreFacts = {
  askwerkVersion: "0.2.0",
  thisVersion: "0.3.0",
  createdAt: "2026-12-09T02:00:00Z",
  instanceName: "Surveys at Example",
  counts: { organisations: 4, people: 37, surveys: 128, responses: 52310, files: 1204 },
  encrypted: true,
  size: 412 * 1024 * 1024,
};

function restoreClient(options: { newer?: boolean } = {}) {
  const calls: unknown[][] = [];
  let progress: RestoreProgress = { state: "running", step: "files", filesDone: 640, filesTotal: 1204, error: null };
  let back = false;
  const client: RestoreClient = {
    upload: (file) => (calls.push(["upload", (file as File).name]), Promise.resolve("t1")),
    check: (token, password) => {
      calls.push(["check", token, password]);

      if (options.newer === true) {
        return refusal({ code: "newer", version: "0.4.0", thisVersion: "0.3.0" });
      }

      return password === null ? refusal({ code: "password-required" }) : password === "right one" ? Promise.resolve(facts) : refusal({ code: "password-wrong" });
    },
    start: (token, password) => (calls.push(["start", token, password]), Promise.resolve()),
    progress: () => Promise.resolve(progress),
    isBack: () => Promise.resolve(back),
  };

  return { client, calls, finish: () => (progress = { ...progress, state: "done", step: "restarting" }), comeBack: () => (back = true) };
}

const wizard = (client: RestoreClient, onRestored = vi.fn()) =>
  render(<SetupWizard client={new FakeAuthClient()} locale="en" baseAddress="https://surveys.acme.at" timeZone="Europe/Vienna" onDone={vi.fn()} restore={client} onRestored={onRestored} />);

const chooseFile = () => fireEvent.change(screen.getByLabelText("Choose a backup…"), { target: { files: [new File(["x"], "askwerk-surveys-20261209-0300.askwerk-backup")] } });

describe("Setup: new or from a backup (W61 B–D, AWK-108)", () => {
  it("starts with the choice; a new Askwerk goes on to the account, Back returns", async () => {
    const { client } = restoreClient();
    const { container } = wizard(client);

    expect(screen.getByRole("heading", { name: "Welcome to Askwerk" })).toBeTruthy();
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    expect((screen.getByRole("radio", { name: /Set up a new Askwerk/ }) as HTMLInputElement).checked).toBe(true);
    await expectNoAxeViolations(container);

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("Step 2 of 5")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Welcome to Askwerk" })).toBeTruthy();
  });

  it("restores: the file, its password, what is in it, then progress, restart and sign in", async () => {
    const { client, calls, finish, comeBack } = restoreClient();
    const signIn = vi.fn();
    const { container } = wizard(client, signIn);

    fireEvent.click(screen.getByRole("radio", { name: /Restore a backup/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    chooseFile();

    expect(await screen.findByText("This backup is encrypted. Enter its password.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Restore" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Backup password"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText("The password is not right.")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Backup password"), { target: { value: "right one" } });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText("The backup is complete and the password is right.")).toBeTruthy();
    expect(screen.getByText("4 organisations · 37 people · 128 surveys · 52,310 responses · 1,204 files")).toBeTruthy();
    expect(screen.getByText(/version 0\.2\.0 \(this one: 0\.3\.0, it is updated after the restore\)/)).toBeTruthy();
    expect(screen.getByText(/askwerk-surveys-20261209-0300\.askwerk-backup · 1 KB/)).toBeTruthy();
    await expectNoAxeViolations(container);

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    await act(() => Promise.resolve());
    expect(calls).toContainEqual(["start", "t1", "right one"]);
    expect(screen.getByText("Step 3 of 3")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(1100));
    expect(screen.getByText("Files 640 of 1,204 · then the database")).toBeTruthy();

    finish();
    await act(() => vi.advanceTimersByTimeAsync(1100));
    expect(screen.getByText("Database and files restored · Askwerk restarts and updates to 0.3.0")).toBeTruthy();
    comeBack();
    await act(() => vi.advanceTimersByTimeAsync(1100));
    vi.useRealTimers();

    expect(await screen.findByRole("heading", { name: "Askwerk is back" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(signIn).toHaveBeenCalled();
  });

  it("refuses a backup from a newer Askwerk", async () => {
    const { client } = restoreClient({ newer: true });
    wizard(client);

    fireEvent.click(screen.getByRole("radio", { name: /Restore a backup/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    chooseFile();

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("This backup is from a newer Askwerk"));
    expect(screen.getByText("It was made with version 0.4.0; this Askwerk is 0.3.0. Update Askwerk first, then restore.")).toBeTruthy();
  });
});

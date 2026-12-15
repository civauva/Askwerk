// SPDX-License-Identifier: AGPL-3.0-only
import { ApiError, type BackupItem, type BackupsClient, type BackupsPage as BackupsData } from "@askwerk/app-client";
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render as renderPlain, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { BackupsPage, formatSize } from "./BackupsPage";
import { FailureProvider } from "../shell/failure";

// The page runs in the shell, which shows toasts (W71).
const render = (ui: ReactElement<{ locale?: "de" | "en" }>) => renderPlain(<FailureProvider locale={ui.props.locale ?? "en"}>{ui}</FailureProvider>);

afterEach(cleanup);

const trace = "4bf92f3577b34da6a3ce929d0e0e4736";
const rejected = (error: ApiError) => {
  const answer = Promise.reject(error);
  answer.catch(() => undefined);
  return answer;
};

const now = new Date();
const today = (hour: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, 0).toISOString();

const done = (id: string, at: string, by: BackupItem["by"] = "schedule"): BackupItem => ({ id, createdAt: at, finishedAt: at, size: 412 * 1024 * 1024, target: "sftp", by, byName: by === "person" ? "Anna Berger" : null, status: "done", error: null, encrypted: true, fileName: `askwerk-${id}.askwerk-backup` });

const configured: BackupsData = {
  schedule: { frequency: "daily", at: "03:00", weekday: 0, keep: 14, target: "sftp", sftpHost: "backup.example.org", sftpPort: 22, sftpUser: "askwerk", sftpFolder: "/askwerk", hasSftpSecret: true, hasPassword: true },
  next: null,
  items: [
    { ...done("b3", today(3)), status: "failed", size: null, error: "sign-in-failed" },
    done("b2", today(2), "person"),
    done("b1", today(1)),
  ],
};

const fresh: BackupsData = {
  schedule: { frequency: "off", at: "03:00", weekday: 0, keep: 14, target: "server", sftpHost: null, sftpPort: 22, sftpUser: null, sftpFolder: null, hasSftpSecret: false, hasPassword: false },
  next: null,
  items: [],
};

function backupsClient(page: BackupsData) {
  const calls: unknown[][] = [];
  let current = page;
  const client: BackupsClient = {
    get: () => Promise.resolve(current),
    saveSchedule: (request) => (calls.push(["save", request]), request.keep > 365 ? rejected(new ApiError(400, trace, "invalid", { errors: { keep: ["keep-invalid"] } })) : Promise.resolve()),
    now: () => (calls.push(["now"]), (current = { ...current, items: [{ ...done("b9", new Date().toISOString(), "person"), status: "running", size: null }, ...current.items] }), Promise.resolve()),
    testSftp: (request) => (calls.push(["test", request]), request.sftpSecret === "nope" ? rejected(new ApiError(400, trace, "bad", { code: "sign-in-failed" })) : Promise.resolve()),
    downloadUrl: (id) => `/api/app/installation/backups/${id}/download`,
    remove: (id) => (calls.push(["remove", id]), (current = { ...current, items: current.items.filter((item) => item.id !== id) }), Promise.resolve()),
  };

  return { client, calls };
}

describe("Backups page (W61, AWK-108)", () => {
  it("shows the last backup, the schedule and every backup, with download, delete and try again", async () => {
    const { client, calls } = backupsClient(configured);
    const { container } = render(<BackupsPage client={client} locale="en" />);

    expect(await screen.findByText(/Last backup today at 02:00 · 412 MB · on SFTP backup\.example\.org/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Daily" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("The SFTP server refused the password or key. Administrators were emailed.", { exact: false })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Download" })[0]!.getAttribute("href")).toBe("/api/app/installation/backups/b2/download");
    expect(screen.getByText("Anna Berger")).toBeTruthy();
    expect(screen.getByText("Every backup is encrypted", { exact: false })).toBeTruthy();
    await expectNoAxeViolations(container);

    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[0]!);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/deleted on the SFTP server/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(calls).toContainEqual(["remove", "b2"]));

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(calls).toContainEqual(["now"]));
    expect(await screen.findByText("Running…")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Back up now" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("warns on a first visit: no backup yet, on this server, no password", async () => {
    const { client } = backupsClient(fresh);
    const { container } = render(<BackupsPage client={client} locale="en" />);

    expect(await screen.findByText("No backup yet")).toBeTruthy();
    expect(screen.getByText("A backup on this server is lost together with the server", { exact: false })).toBeTruthy();
    expect(screen.getByText("(recommended)")).toBeTruthy();
    expect(screen.getByText("Without a password a backup holds the key", { exact: false })).toBeTruthy();
    expect(screen.queryByText("keep the last")).toBeNull();
    await expectNoAxeViolations(container);
  });

  it("saves a weekly schedule to SFTP with a password, keeping the stored secret", async () => {
    const { client, calls } = backupsClient({ ...fresh, schedule: { ...configured.schedule, frequency: "off", hasPassword: false } });
    render(<BackupsPage client={client} locale="en" />);

    fireEvent.click(await screen.findByRole("button", { name: "Weekly" }));
    fireEvent.change(screen.getByLabelText("Backup password", { exact: false }), { target: { value: "long enough secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(calls).toContainEqual(["save", { frequency: "weekly", at: "03:00", weekday: 0, keep: 14, target: "sftp", sftpHost: "backup.example.org", sftpPort: 22, sftpUser: "askwerk", sftpFolder: "/askwerk", sftpSecret: null, password: "long enough secret" }]));
    expect((await screen.findByText("The backup settings were saved")).closest('[role="status"]')).not.toBeNull();
  });

  it("shows a field error from the server", async () => {
    const { client } = backupsClient(configured);
    render(<BackupsPage client={client} locale="en" />);

    fireEvent.change(await screen.findByRole("textbox", { name: /keep the last/ }), { target: { value: "999" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Between 1 and 365.")).toBeTruthy();
  });

  it("tests the SFTP connection and says why it failed", async () => {
    const { client } = backupsClient(configured);
    render(<BackupsPage client={client} locale="de" />);

    fireEvent.click(await screen.findByRole("button", { name: "Verbindung testen" }));
    expect(await screen.findByText(/Verbunden, Ordner beschreibbar/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Ersetzen…" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Passwort oder Schlüssel" }), { target: { value: "nope" } });
    fireEvent.click(screen.getByRole("button", { name: "Verbindung testen" }));
    const toast = await screen.findByRole("alert");
    expect(toast.querySelector("strong")?.textContent).toBe("Die Verbindung hat nicht funktioniert");
    expect(toast.textContent).toContain("Der SFTP-Server hat das Passwort oder den Schlüssel abgelehnt.");
    expect(toast.textContent).toContain("Referenz 4BF92F35");
  });

  it("says why a backup was not started, with the reference (W71)", async () => {
    const { client } = backupsClient(configured);
    client.now = () => rejected(new ApiError(409, trace, "running", { code: "already-running" }));
    render(<BackupsPage client={client} locale="en" />);

    fireEvent.click(await screen.findByRole("button", { name: "Back up now" }));

    const toast = await screen.findByRole("alert");
    expect(toast.querySelector("strong")?.textContent).toBe("The backup was not started");
    expect(toast.textContent).toContain("A backup is already being made.");
    expect(toast.textContent).toContain("Reference 4BF92F35");
  });

  it("formats sizes", () => {
    expect([formatSize(null), formatSize(2048), formatSize(412 * 1024 * 1024)]).toEqual(["—", "2 KB", "412 MB"]);
  });
});

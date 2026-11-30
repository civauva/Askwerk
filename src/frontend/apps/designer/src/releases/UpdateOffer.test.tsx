// SPDX-License-Identifier: AGPL-3.0-only
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeReleasesClient } from "./testing";
import { UpdateOffer } from "./UpdateOffer";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Edits that wait for their save, switched by the test. */
class FakeEdits {
  private listeners = new Set<() => void>();
  pending = false;
  waiting = () => this.pending;
  subscribe = (listener: () => void) => (this.listeners.add(listener), () => void this.listeners.delete(listener));
  set(pending: boolean) {
    this.pending = pending;
    this.listeners.forEach((listener) => listener());
  }
}

function offered(running: string[], { locale = "en" as "en" | "de", edits = new FakeEdits() } = {}) {
  const client = new FakeReleasesClient();
  client.running = running;
  const reload = vi.fn();
  const view = render(<UpdateOffer read={client.runningVersion} locale={locale} everyMs={1000} reload={reload} edits={edits} />);

  return { client, reload, edits, ...view };
}

const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("UpdateOffer: a new version is ready (W51, AWK-84)", () => {
  it("offers to load the new version when the server's version changes, and Load reloads the page", async () => {
    const { reload, container } = offered(["1.5.0", "1.5.0", "1.6.0"]);
    await tick(0);
    expect(screen.queryByRole("status")).toBeNull();

    await tick(1000);
    expect(screen.queryByText("Askwerk 1.6.0 is ready.")).toBeNull();
    await tick(1000);

    expect(screen.getByRole("status").textContent).toContain("Askwerk 1.6.0 is ready.");
    expect(screen.getByText("Load it now; your work is saved. Or carry on and it loads the next time you open Askwerk.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Load 1.6.0" }));
    expect(reload).toHaveBeenCalled();
    // axe waits on real timers.
    vi.useRealTimers();
    await expectNoAxeViolations(container);
  });

  it("asks again when the window gets the focus back or the tab becomes visible", async () => {
    const { client } = offered(["1.5.0", "1.6.0"]);
    await tick(0);

    window.dispatchEvent(new Event("focus"));
    await tick(0);
    expect(screen.getByRole("button", { name: "Load 1.6.0" })).toBeTruthy();
    document.dispatchEvent(new Event("visibilitychange"));
    await tick(0);

    expect(client.calls).toEqual([["runningVersion"], ["runningVersion"], ["runningVersion"]]);
  });

  it("hides on Later until the next check finds the new version again", async () => {
    offered(["1.5.0", "1.6.0"]);
    await tick(1000);

    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    expect(screen.queryByRole("button", { name: "Load 1.6.0" })).toBeNull();
    window.dispatchEvent(new Event("focus"));
    await tick(0);
    expect(screen.queryByRole("button", { name: "Load 1.6.0" })).toBeNull();
    await tick(1000);

    expect(screen.getByRole("button", { name: "Load 1.6.0" })).toBeTruthy();
  });

  it("waits while an edit is not saved yet, then shows", async () => {
    const edits = new FakeEdits();
    edits.set(true);
    offered(["1.5.0", "1.6.0"], { edits });
    await tick(1000);
    expect(screen.queryByRole("button", { name: "Load 1.6.0" })).toBeNull();

    act(() => edits.set(false));

    expect(screen.getByRole("button", { name: "Load 1.6.0" })).toBeTruthy();
  });

  it("never offers anything to a development build", async () => {
    const { client } = offered(["0.0.0-dev", "1.6.0"]);
    await tick(3000);

    expect(screen.queryByRole("status")).toBeNull();
    expect(client.calls).toEqual([["runningVersion"]]);
  });

  it("speaks German", async () => {
    offered(["1.5.0", "1.6.0"], { locale: "de" });
    await tick(1000);

    expect(screen.getByRole("status").textContent).toContain("Askwerk 1.6.0 ist bereit.");
    expect(screen.getByRole("button", { name: "1.6.0 laden" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Später" })).toBeTruthy();
  });
});

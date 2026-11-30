// SPDX-License-Identifier: AGPL-3.0-only
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { unsavedEdits, useAutosave, type SaveFunction } from "./autosave";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

class SaveFailed extends Error {
  constructor(readonly traceId: string) {
    super("save failed");
  }
}

function saver(...outcomes: ("ok" | "fail")[]) {
  const save = vi.fn<SaveFunction<string>>(() => {
    const outcome = outcomes.length > 1 ? outcomes.shift()! : outcomes[0]!;

    return outcome === "ok" ? Promise.resolve() : Promise.reject(new SaveFailed("4bf92f3577b34da6a3ce929d0e0e4736"));
  });

  return save;
}

const options = { delayMs: 800, retryMs: 8000, traceIdOf: (error: unknown) => (error instanceof SaveFailed ? error.traceId : undefined) };

describe("useAutosave", () => {
  it("is saved and does not save the value it started with", async () => {
    const save = saver("ok");

    const { result } = renderHook(() => useAutosave("v1", save, options));
    await act(() => vi.advanceTimersByTimeAsync(5000));

    expect(result.current.status).toEqual({ kind: "saved" });
    expect(save).not.toHaveBeenCalled();
  });

  it("saves the latest value once the edits pause", async () => {
    const save = saver("ok");
    const { rerender } = renderHook(({ value }) => useAutosave(value, save, options), { initialProps: { value: "v1" } });

    rerender({ value: "v2" });
    await act(() => vi.advanceTimersByTimeAsync(400));
    rerender({ value: "v3" });
    await act(() => vi.advanceTimersByTimeAsync(800));

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("v3", false);
  });

  it("shows unsaved changes while waiting and saving, and saved afterwards", async () => {
    const save = saver("ok");
    const { result, rerender } = renderHook(({ value }) => useAutosave(value, save, options), { initialProps: { value: "v1" } });

    rerender({ value: "v2" });
    const whileWaiting = result.current.status;
    await act(() => vi.advanceTimersByTimeAsync(800));

    expect(whileWaiting).toEqual({ kind: "pending" });
    expect(result.current.status).toEqual({ kind: "saved" });
  });

  it("reports a failed save with its reference and the seconds until the next try", async () => {
    const save = saver("fail");
    const { result, rerender } = renderHook(({ value }) => useAutosave(value, save, options), { initialProps: { value: "v1" } });

    rerender({ value: "v2" });
    await act(() => vi.advanceTimersByTimeAsync(800));

    expect(result.current.status).toEqual({ kind: "failed", retryInSeconds: 8, traceId: "4bf92f3577b34da6a3ce929d0e0e4736" });
  });

  it("counts down to the next try", async () => {
    const save = saver("fail");
    const { result, rerender } = renderHook(({ value }) => useAutosave(value, save, options), { initialProps: { value: "v1" } });
    rerender({ value: "v2" });
    await act(() => vi.advanceTimersByTimeAsync(800));

    await act(() => vi.advanceTimersByTimeAsync(3000));

    expect(result.current.status).toEqual({ kind: "failed", retryInSeconds: 5, traceId: "4bf92f3577b34da6a3ce929d0e0e4736" });
  });

  it("tries again on its own after the retry delay and is saved when that works", async () => {
    const save = saver("fail", "ok");
    const { result, rerender } = renderHook(({ value }) => useAutosave(value, save, options), { initialProps: { value: "v1" } });
    rerender({ value: "v2" });
    await act(() => vi.advanceTimersByTimeAsync(800));

    await act(() => vi.advanceTimersByTimeAsync(8000));

    expect(save).toHaveBeenCalledTimes(2);
    expect(result.current.status).toEqual({ kind: "saved" });
  });

  it("sends a waiting edit at once when asked, so a preview shows it (AWK-101)", async () => {
    const save = saver("ok");
    const { result, rerender } = renderHook(({ value }) => useAutosave(value, save, options), { initialProps: { value: "v1" } });
    rerender({ value: "v2" });

    act(() => {
      void result.current.saveNow();
    });

    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toBe("v2");
    await act(() => vi.advanceTimersByTimeAsync(800));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("tells when the edit asked for is stored, and when it is not (AWK-101)", async () => {
    const save = saver("ok", "fail");
    const { result, rerender } = renderHook(({ value }) => useAutosave(value, save, options), { initialProps: { value: "v1" } });
    rerender({ value: "v2" });
    let stored: boolean | undefined;
    await act(async () => {
      stored = await result.current.saveNow();
    });
    expect(stored).toBe(true);

    rerender({ value: "v3" });
    await act(async () => {
      stored = await result.current.saveNow();
    });
    expect(stored).toBe(false);
  });

  it("sends nothing when asked with nothing waiting", () => {
    const save = saver("ok");
    const { result } = renderHook(() => useAutosave("v1", save, options));

    act(() => {
      void result.current.saveNow();
    });

    expect(save).not.toHaveBeenCalled();
  });

  it("tries again at once when asked", async () => {
    const save = saver("fail", "ok");
    const { result, rerender } = renderHook(({ value }) => useAutosave(value, save, options), { initialProps: { value: "v1" } });
    rerender({ value: "v2" });
    await act(() => vi.advanceTimersByTimeAsync(800));

    await act(async () => result.current.retryNow());

    expect(save).toHaveBeenCalledTimes(2);
    expect(result.current.status).toEqual({ kind: "saved" });
  });
});

describe("unsavedEdits (W51)", () => {
  it("tells the app while an edit waits for its save, so the update offer can wait too", async () => {
    const save = saver("ok");
    const seen: boolean[] = [];
    const stop = unsavedEdits.subscribe(() => seen.push(unsavedEdits.waiting()));
    const { rerender } = renderHook(({ value }) => useAutosave(value, save, options), { initialProps: { value: "v1" } });

    rerender({ value: "v2" });
    const whileTyping = unsavedEdits.waiting();
    await act(() => vi.advanceTimersByTimeAsync(800));
    stop();

    expect(whileTyping).toBe(true);
    expect(unsavedEdits.waiting()).toBe(false);
    expect(seen).toEqual([true, false]);
  });
});

describe("leaving the page (AWK-99)", () => {
  function hide() {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  }

  it("saves a waiting edit at once when the page is hidden, as a save that outlives the page", async () => {
    const save = saver("ok");
    const { rerender } = renderHook(({ value }) => useAutosave(value, save, options), { initialProps: { value: "v1" } });
    rerender({ value: "v2" });

    act(() => hide());
    await act(() => vi.advanceTimersByTimeAsync(5000));

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("v2", true);
  });

  it("saves a waiting edit at once on pagehide", async () => {
    const save = saver("ok");
    const { rerender } = renderHook(({ value }) => useAutosave(value, save, options), { initialProps: { value: "v1" } });
    rerender({ value: "v2" });

    act(() => void window.dispatchEvent(new Event("pagehide")));

    expect(save).toHaveBeenCalledWith("v2", true);
  });

  it("is saved again without a save when the value goes back to the saved one, e.g. Undo", async () => {
    const save = saver("ok");
    const { result, rerender } = renderHook(({ value }) => useAutosave(value, save, options), { initialProps: { value: "v1" } });

    rerender({ value: "v2" });
    rerender({ value: "v1" });
    await act(() => vi.advanceTimersByTimeAsync(5000));

    expect(save).not.toHaveBeenCalled();
    expect(result.current.status).toEqual({ kind: "saved" });
  });

  it("does not save on leave when nothing waits", async () => {

    const save = saver("ok");
    renderHook(() => useAutosave("v1", save, options));

    act(() => hide());

    expect(save).not.toHaveBeenCalled();
  });

  it("sends a waiting edit as the page is left, without asking", async () => {
    const save = saver("ok");
    const { rerender } = renderHook(({ value }) => useAutosave(value, save, options), { initialProps: { value: "v1" } });
    rerender({ value: "v2" });

    const waiting = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(waiting);
    await act(() => vi.advanceTimersByTimeAsync(800));

    expect(waiting.defaultPrevented).toBe(false);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("asks before the page is left while a save failed", async () => {
    const save = saver("fail");
    const { rerender } = renderHook(({ value }) => useAutosave(value, save, options), { initialProps: { value: "v1" } });
    rerender({ value: "v2" });
    await act(() => vi.advanceTimersByTimeAsync(800));

    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);

    expect(leaving.defaultPrevented).toBe(true);
  });
});

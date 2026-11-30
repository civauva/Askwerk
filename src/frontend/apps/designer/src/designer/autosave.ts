// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useRef, useState } from "react";

/** Saves a value; leaving: the page is closing, so the save must outlive it (keepalive). */
export type SaveFunction<T> = (value: T, leaving?: boolean) => Promise<void>;

export type SaveStatus =
  | { kind: "saved" }
  | { kind: "pending" }
  | { kind: "failed"; retryInSeconds: number; traceId: string | undefined };

/** Whether some edit in the app waits for its save, and who wants to know when that changes. */
export interface UnsavedEdits {
  waiting(): boolean;
  /** Calls the listener on every change; returns the way to stop. */
  subscribe(listener: () => void): () => void;
}

/**
 * Edits that wait for their save, across the whole app (W51, AWK-84): every autosave counts itself in while its status
 * is not saved. The offer to load a new version waits until none is left, so typing is never interrupted.
 */
export const unsavedEdits = (() => {
  let count = 0;
  const listeners = new Set<() => void>();

  return {
    waiting: () => count > 0,
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => void listeners.delete(listener);
    },
    add: (step: 1 | -1) => {
      count += step;
      listeners.forEach((listener) => listener());
    },
  };
})();

export interface AutosaveOptions {
  /** Pause after the last edit before saving. */
  delayMs: number;
  /** Wait after a failed save before trying again on its own. */
  retryMs: number;
  /** Reads the reference (trace id) from a save error, shown to the user. */
  traceIdOf: (error: unknown) => string | undefined;
}

/**
 * Saves the value once edits pause. A failed save keeps everything on screen, shows its reference and a
 * countdown, and tries again on its own (M2 "Save failed" in AWK-5); retryNow tries at once.
 * When the page is hidden or closed, a waiting edit is saved at once; while one waits or failed, the browser
 * asks before the page is left (AWK-99).
 */
export function useAutosave<T>(value: T, save: SaveFunction<T>, options: AutosaveOptions): { status: SaveStatus; retryNow: () => void; saveNow: () => Promise<boolean> } {
  const [status, setStatus] = useState<SaveStatus>({ kind: "saved" });
  const latest = useRef(value);
  const lastSaved = useRef(value);
  const saveRef = useRef(save);
  const optionsRef = useRef(options);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const countdown = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const pause = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The value last sent, so leaving does not send it twice, and how many saves are still on their way.
  const sending = useRef<T | undefined>(undefined);
  const inFlight = useRef(0);
  const failedRef = useRef(false);
  // The save on its way, so whoever needs the edit stored (Publish, Play) can wait for it.
  const pending = useRef<Promise<void>>(Promise.resolve());

  latest.current = value;
  saveRef.current = save;
  optionsRef.current = options;

  const clearRetry = useCallback(() => {
    clearTimeout(retryTimer.current);
    clearInterval(countdown.current);
  }, []);

  const attempt = useCallback((leaving = false) => {
    clearRetry();
    clearTimeout(pause.current);
    const saving = latest.current;
    sending.current = saving;
    inFlight.current += 1;

    pending.current = saveRef.current(saving, leaving).then(
      () => {
        inFlight.current -= 1;
        lastSaved.current = saving;

        if (latest.current === saving) {
          setStatus({ kind: "saved" });
        }
      },
      (error: unknown) => {
        inFlight.current -= 1;

        if (sending.current === saving) {
          sending.current = undefined;
        }

        const { retryMs, traceIdOf } = optionsRef.current;
        const traceId = traceIdOf(error);
        let retryInSeconds = Math.round(retryMs / 1000);

        setStatus({ kind: "failed", retryInSeconds, traceId });
        countdown.current = setInterval(() => {
          retryInSeconds = Math.max(0, retryInSeconds - 1);
          setStatus({ kind: "failed", retryInSeconds, traceId });
        }, 1000);
        retryTimer.current = setTimeout(attempt, retryMs);
      },
    );
  }, [clearRetry]);

  useEffect(() => {
    // Back to what the server has (e.g. Undo right after a delete) with no save on its way: nothing to save.
    if (value === lastSaved.current && inFlight.current === 0) {
      clearRetry();
      setStatus((current) => (current.kind === "saved" ? current : { kind: "saved" }));

      return undefined;
    }


    clearRetry();
    setStatus({ kind: "pending" });
    pause.current = setTimeout(() => attempt(), optionsRef.current.delayMs);

    return () => clearTimeout(pause.current);
  }, [value, attempt, clearRetry]);

  useEffect(() => clearRetry, [clearRetry]);

  // While this edit is not saved, the app knows (W51): the offer to load a new version waits for it.
  const unsaved = status.kind !== "saved";
  failedRef.current = status.kind === "failed";

  // Leaving the page (reload, closing the tab, switching away): a waiting edit is saved at once, not after the pause.
  useEffect(() => {
    const flush = () => {
      if (latest.current !== lastSaved.current && latest.current !== sending.current) {
        attempt(true);
      }
    };
    const onVisibility = () => document.visibilityState === "hidden" && flush();
    // A waiting edit goes out as the page closes; only an edit the server refused needs the browser's "Leave site?".
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      flush();

      if (!failedRef.current) {
        return;
      }

      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [attempt]);

  useEffect(() => {
    if (!unsaved) {
      return undefined;
    }

    unsavedEdits.add(1);

    return () => unsavedEdits.add(-1);
  }, [unsaved]);

  const retryNow = useCallback(() => attempt(), [attempt]);
  // A waiting edit goes out at once (AWK-101): Publish and Play use the last saved draft, so it must hold this edit.
  // Resolves with whether the edit is stored.
  const saveNow = useCallback(async () => {
    if (latest.current !== lastSaved.current && latest.current !== sending.current) {
      attempt();
    }

    const wanted = latest.current;
    await pending.current;

    return lastSaved.current === wanted;
  }, [attempt]);

  return { status, retryNow, saveNow };


}

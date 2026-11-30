// SPDX-License-Identifier: AGPL-3.0-only
import "./releases.css";
import { createTranslator, type Locale } from "@askwerk/schema";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { unsavedEdits, type UnsavedEdits } from "../designer/autosave";
import { releasesMessages } from "./messages";
import { isDevelopment } from "./versions";

/** How often the open app asks for the server's version: every five minutes. */
const fiveMinutes = 5 * 60 * 1000;

type UpdateOfferProps = {
  /** The version the server runs now (the status every app may read). */
  read: () => Promise<string>;
  locale: Locale;
  /** Between two checks; five minutes unless a test says otherwise. */
  everyMs?: number;
  /** Loads the new version: the page again. */
  reload?: () => void;
  /** Edits that wait for their save; the offer waits for them. */
  edits?: UnsavedEdits;
};

/**
 * A new version is ready (W51, AWK-84): the open app asks the server for its version every few minutes and whenever the
 * person comes back to the tab. When it differs from the version this page started with, a dark note at the top offers
 * to load it; Later hides it until the next regular check. A development build never offers anything.
 */
export function UpdateOffer({ read, locale, everyMs = fiveMinutes, reload = () => location.reload(), edits = unsavedEdits }: UpdateOfferProps) {
  const t = createTranslator(releasesMessages, locale);
  const [found, setFound] = useState<string | null>(null);
  const [later, setLater] = useState(false);
  const typing = useSyncExternalStore(edits.subscribe, edits.waiting);
  const started = useRef<string | null>(null);
  const offered = useRef<string | null>(null);
  const readRef = useRef(read);
  readRef.current = read;

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setInterval> | undefined;

    // regular: the timer's check, which brings back an offer put off with Later; coming back to the tab does not.
    const check = (regular: boolean) =>
      readRef.current().then(
        (version) => {
          if (!alive || version === started.current) {
            return;
          }

          if (regular || offered.current !== version) {
            setLater(false);
          }

          offered.current = version;
          setFound(version);
        },
        () => undefined,
      );
    const onFocus = () => void check(false);
    const onVisible = () => {
      if (document.visibilityState !== "hidden") {
        void check(false);
      }
    };

    readRef.current().then(
      (version) => {
        // The version this page loaded with; a development build offers nothing, not even for itself.
        if (!alive || isDevelopment(version)) {
          return;
        }

        started.current = version;
        timer = setInterval(() => void check(true), everyMs);
        window.addEventListener("focus", onFocus);
        document.addEventListener("visibilitychange", onVisible);
      },
      () => undefined,
    );

    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [everyMs]);

  if (found === null || later || typing) {
    return null;
  }

  return (
    <div className="releases-update" role="status">
      <div className="releases-update__text">
        <b>{t("ready", { version: found })}</b>
        <span>{t("readyText")}</span>
      </div>
      <button type="button" className="releases-update__load" onClick={reload}>
        {t("load", { version: found })}
      </button>
      <button type="button" className="releases-update__later" onClick={() => setLater(true)}>
        {t("later")}
      </button>
    </div>
  );
}

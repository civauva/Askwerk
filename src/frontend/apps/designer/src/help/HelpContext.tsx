// SPDX-License-Identifier: AGPL-3.0-only
import { createTranslator, type Locale } from "@askwerk/schema";
import { createContext, useContext, useEffect, useMemo } from "react";
import { helpMessages } from "./messages";

/** A next step Askwerk knows from its own checks, e.g. missing translations; `target` is a control to show. */
export type HelpNext = { text: string; target?: string; tip?: string; action?: string; go?: string };

/** A survey's way (W72g): 0 draft, 1 published, 2 collecting, 3 results; the version once published. */
export type HelpTrack = { step: 0 | 1 | 2 | 3; version: number | null };

/** What a page tells Help about itself (W72 B): where it is, its state in plain words, a next step. */
export type HelpFacts = { where?: readonly string[]; state?: readonly string[]; next?: HelpNext | null; track?: HelpTrack | null };

/** Who tells: the bar (the place and its state) or the page itself (its next step); the page's next step wins. */
export type HelpSource = "bar" | "page";

type HelpControl = {
  open: boolean;
  toggle: () => void;
  panelId: string;
  locale: Locale;
  tell: (source: HelpSource, facts: HelpFacts | null) => void;
};

/** Help inside the shell; null outside it (tests, the embedded designer), where there is no Help. */
export const HelpContext = createContext<HelpControl | null>(null);

/** Tells Help about the page while it is shown. */
export function useHelpFacts(source: HelpSource, facts: HelpFacts | null) {
  const help = useContext(HelpContext);
  const tell = help?.tell;
  // The facts as text, so a new object with the same facts tells nothing new.
  const key = JSON.stringify(facts);

  useEffect(() => {
    if (tell === undefined) {
      return undefined;
    }

    tell(source, JSON.parse(key) as HelpFacts | null);

    return () => tell(source, null);
  }, [tell, source, key]);
}

/** The facts of the bar and the page as one: the page's next step first, both states, the page's first ("22 questions"). */
export function mergeFacts(bar: HelpFacts | null, page: HelpFacts | null): HelpFacts {
  return {
    where: page?.where ?? bar?.where ?? [],
    state: [...(page?.state ?? []), ...(bar?.state ?? [])],
    next: page?.next ?? bar?.next ?? null,
    track: page?.track ?? bar?.track ?? null,
  };
}

/** The round "? Help" button at the right end of every page's bar (W72 A); nothing outside the shell. */
export function HelpButton() {
  const help = useContext(HelpContext);
  const t = useMemo(() => createTranslator(helpMessages, help?.locale ?? "en"), [help?.locale]);

  if (help === null) {
    return null;
  }

  return (
    <button
      type="button"
      className={help.open ? "help-toggle help-toggle--on" : "help-toggle"}
      aria-expanded={help.open}
      aria-controls={help.panelId}
      aria-keyshortcuts="F1"
      title={`${help.open ? t("closeHelp") : t("openHelp")} (F1)`}
      onClick={help.toggle}
    >
      <span className="help-toggle__mark" aria-hidden="true">
        ?
      </span>
      {t("help")}
    </button>
  );
}

// SPDX-License-Identifier: AGPL-3.0-only
import "./releases.css";
import type { Release } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { Dialog } from "@askwerk/ui";
import { useEffect, useRef, useState } from "react";
import { releasesMessages } from "./messages";
import { Lightbox, Thumbnail, type ScreenshotSet } from "./Screenshots";
import { releaseDate } from "./versions";

type WhatsNewDialogProps = {
  release: Release;
  /** Unseen versions before this one; the dialog shows the newest and says how many came before. */
  earlier: number;
  locale: Locale;
  /** Closed, by Got it, Escape or the ✕; the version counts as seen. */
  onClose: () => void;
  /** See all versions: the history; the version counts as seen. */
  onSeeAll: () => void;
};

/**
 * What's new (W51, AWK-84): the first time a person opens a new version, its title and highlights with up to two
 * screenshots each. Fixes are left for the history.
 */
export function WhatsNewDialog({ release, earlier, locale, onClose, onSeeAll }: WhatsNewDialogProps) {
  const t = createTranslator(releasesMessages, locale);
  const [enlarged, setEnlarged] = useState<ScreenshotSet | null>(null);
  const points = release.points.filter((point) => !point.fixed);
  const gotIt = useRef<HTMLButtonElement>(null);

  // The dialog focuses its first control; Got it is the one to start on. This runs after the dialog's own effect.
  // Focus without scrolling: the title and the first points stay in view.
  useEffect(() => gotIt.current?.focus({ preventScroll: true }), []);

  return (
    <Dialog
      title={release.title}
      kicker={t("whatsNewKicker", { version: release.version, date: releaseDate(release.date, locale) })}
      onClose={onClose}
      wide
      className="releases-dialog"
      footer={
        <>
          <a
            href="/whats-new"
            className="releases-dialog__all"
            onClick={(event) => {
              event.preventDefault();
              onSeeAll();
            }}
          >
            {t("seeAll")}
          </a>
          {earlier > 0 && <span className="releases-dialog__earlier">{earlier === 1 ? t("earlierOne") : t("earlierMany", { count: earlier })}</span>}
          <span className="releases-grow" />
          <button ref={gotIt} type="button" className="aw-button" onClick={onClose}>
            {t("gotIt")}
          </button>
        </>
      }
    >
      <ul className="releases-dialog__points">
        {points.map((point, index) => (
          <li key={index} className={point.images.length > 0 ? "releases-dialog__point releases-dialog__point--shot" : "releases-dialog__point"}>
            <div>
              {point.lead !== null && <b>{point.lead}</b>}
              {point.text !== "" && <p>{point.text}</p>}
            </div>
            {point.images.length > 0 && <Thumbnail name={point.lead ?? release.title} images={point.images} counted locale={locale} onOpen={setEnlarged} />}
          </li>
        ))}
      </ul>
      {enlarged !== null && <Lightbox set={enlarged} locale={locale} onClose={() => setEnlarged(null)} />}
    </Dialog>
  );
}

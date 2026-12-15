// SPDX-License-Identifier: AGPL-3.0-only
import { createTranslator, type Locale } from "@askwerk/schema";
import { Dialog } from "@askwerk/ui";
import { useEffect, useRef, useState } from "react";
import { releasesMessages } from "./messages";

/** Screenshots to show large: their addresses and the name they belong to (a point's lead, or the version's title). */
export type ScreenshotSet = { name: string; images: readonly string[]; start: number };

/** A thumbnail that opens the screenshot large; with more than one it says which (1 / 2). */
export function Thumbnail({ name, images, index = 0, counted = false, locale, onOpen }: { name: string; images: readonly string[]; index?: number; counted?: boolean; locale: Locale; onOpen: (set: ScreenshotSet) => void }) {
  const t = createTranslator(releasesMessages, locale);

  return (
    <button type="button" className="releases-shot" data-help="release-screenshot" aria-label={t("enlarge", { name })} onClick={() => onOpen({ name, images, start: index })}>
      <img src={images[index]} alt="" loading="lazy" />
      {counted && images.length > 1 && <span className="releases-shot__count">{t("screenshotOf", { number: index + 1, count: images.length })}</span>}
    </button>
  );
}

/** A screenshot as large as the window allows (W51, AWK-84), with the way to the other one of its point. */
export function Lightbox({ set, locale, onClose }: { set: ScreenshotSet; locale: Locale; onClose: () => void }) {
  const t = createTranslator(releasesMessages, locale);
  const [index, setIndex] = useState(set.start);
  const many = set.images.length > 1;
  const step = (by: number) => setIndex((index + by + set.images.length) % set.images.length);
  const close = useRef<HTMLButtonElement>(null);

  // Start on Close, after the dialog has focused its first control.
  useEffect(() => close.current?.focus(), []);

  return (
    <Dialog
      title={set.name}
      onClose={onClose}
      wide
      className="releases-lightbox"
      footer={
        <>
          {many && (
            <>
              <button type="button" className="aw-button aw-button--secondary" onClick={() => step(-1)}>
                {t("previous")}
              </button>
              <span className="releases-lightbox__count">{t("screenshotOf", { number: index + 1, count: set.images.length })}</span>
              <button type="button" className="aw-button aw-button--secondary" onClick={() => step(1)}>
                {t("next")}
              </button>
            </>
          )}
          <span className="releases-grow" />
          <button ref={close} type="button" className="aw-button" onClick={onClose}>
            {t("close")}
          </button>
        </>
      }
    >
      <img className="releases-lightbox__image" src={set.images[index]} alt={set.name} />
    </Dialog>
  );
}

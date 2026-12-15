// SPDX-License-Identifier: AGPL-3.0-only
import "./releases.css";
import type { Release, Releases } from "@askwerk/app-client";
import { createTranslator, type Locale, type Translate } from "@askwerk/schema";
import { useEffect, useState } from "react";
import { PageBar } from "../shell/PageBar";
import { releasesMessages, type ReleasesMessageKey } from "./messages";
import { Lightbox, Thumbnail, type ScreenshotSet } from "./Screenshots";
import { releaseDate } from "./versions";

type WhatsNewPageProps = {
  /** The notes; null while they load. */
  releases: Releases | null;
  locale: Locale;
  /** Opening the history counts as having seen the running version's notes. */
  onOpened?: () => void;
};

/**
 * The history behind the version number (W51, AWK-84): every version of this Askwerk, newest first, as cards with their
 * points and screenshots; versions with only fixes are folded to one line.
 */
export function WhatsNewPage({ releases, locale, onOpened }: WhatsNewPageProps) {
  const t = createTranslator(releasesMessages, locale);
  const [enlarged, setEnlarged] = useState<ScreenshotSet | null>(null);
  const opened = releases !== null;

  useEffect(() => {
    if (opened) {
      onOpened?.();
    }
  }, [opened, onOpened]);

  return (
    <main className="releases-page" lang={locale}>
      <PageBar title={t("whatsNew")} />
      {releases !== null && releases.versions.length > 0 && (
        <nav className="releases-page__list" aria-label={t("versions")} data-help="versions-list">
          <h2>{t("versions")}</h2>
          {releases.versions.map((release) => (
            <a key={release.version} href={`#version-${release.version}`} aria-current={release.version === releases.current.version ? "true" : undefined}>
              {release.version} <small>{releaseDate(release.date, locale, false)}</small>
            </a>
          ))}
        </nav>
      )}
      <div className="releases-page__main">
        {releases !== null && (
          <>
            <p className="releases-page__lead">{releases.current.development ? t("leadDevelopment") : t("lead", { version: releases.current.version })}</p>
            {releases.versions.length === 0 && <p className="releases-page__empty">{t("empty")}</p>}
            {releases.versions.map((release) => (
              <VersionCard key={release.version} release={release} running={release.version === releases.current.version} t={t} locale={locale} onOpen={setEnlarged} />
            ))}
          </>
        )}
      </div>
      {enlarged !== null && <Lightbox set={enlarged} locale={locale} onClose={() => setEnlarged(null)} />}
    </main>
  );
}

function VersionCard({ release, running, t, locale, onOpen }: { release: Release; running: boolean; t: Translate<ReleasesMessageKey>; locale: Locale; onOpen: (set: ScreenshotSet) => void }) {
  const [open, setOpen] = useState(!release.fixesOnly);
  const fixes = release.points.length;
  const head = (
    <>
      <b className="releases-card__version">{release.version}</b>
      <span className="releases-card__date">{releaseDate(release.date, locale)}</span>
      {running && <span className="releases-card__chip">{t("yourVersion")}</span>}
    </>
  );
  // Every screenshot of the version below its points, each named after its point.
  const shots = release.points.flatMap((point, at) => point.images.map((_, index) => ({ key: `${at}-${index}`, name: point.lead ?? release.title, images: point.images, index })));

  return (
    <article data-help="release-card" id={`version-${release.version}`} className={open ? "releases-card" : "releases-card releases-card--folded"} aria-label={release.version}>
      {release.fixesOnly ? (
        <button type="button" className="releases-card__head releases-card__toggle" data-help="release-fixes" aria-expanded={open} onClick={() => setOpen(!open)}>
          {head}
          <span className="releases-card__fixes">{fixes === 1 ? t("fixesOne") : t("fixesMany", { count: fixes })}</span>
          <span className="releases-card__marker" aria-hidden="true" />
        </button>
      ) : (
        <div className="releases-card__head">{head}</div>
      )}
      {open && (
        <>
          <ul className="releases-card__points">
            {release.points.map((point, index) => (
              <li key={index}>
                {point.fixed && <b>{t("fixed")}</b>}
                {point.fixed && " "}
                {point.lead !== null && <b>{point.lead}</b>}
                {point.lead !== null && point.text !== "" && " "}
                {point.text}
              </li>
            ))}
          </ul>
          {shots.length > 0 && (
            <div className="releases-card__shots">
              {shots.map((shot) => (
                <Thumbnail key={shot.key} name={shot.name} images={shot.images} index={shot.index} locale={locale} onOpen={onOpen} />
              ))}
            </div>
          )}
        </>
      )}
    </article>
  );
}

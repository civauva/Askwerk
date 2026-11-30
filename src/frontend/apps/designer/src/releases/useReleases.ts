// SPDX-License-Identifier: AGPL-3.0-only
import type { Release, Releases, ReleasesClient } from "@askwerk/app-client";
import type { Locale } from "@askwerk/schema";
import { useEffect, useState } from "react";
import { compareVersions } from "./versions";

/** What the sidebar shows under the person (W51). */
export type VersionLine = { version: string; development: boolean; isNew: boolean };

/** What's new while it is due: the running version's notes and how many unseen versions came before it. */
export type WhatsNew = { release: Release; earlier: number };

export type ReleasesState = {
  /** The notes once loaded; null before, or when they could not be read. */
  releases: Releases | null;
  line: VersionLine | null;
  whatsNew: WhatsNew | null;
  /** Remembers on the server that the person has seen the running version's notes; What's new closes. */
  markSeen: () => void;
};

/**
 * The versions for the signed-in person (W51, AWK-84). What's new is due once per person and version: when the running
 * version is no development build, has notes that are not only fixes, and the person has not seen it yet.
 */
export function useReleases(client: ReleasesClient, locale: Locale, seenVersion: string | null): ReleasesState {
  const [releases, setReleases] = useState<Releases | null>(null);
  // Seen here since the account was read; the newer of the two counts.
  const [seenNow, setSeenNow] = useState<string | null>(null);

  useEffect(() => {
    let current = true;

    client.list(locale).then(
      (answer) => current && setReleases(answer),
      () => undefined,
    );

    return () => {
      current = false;
    };
  }, [client, locale]);

  if (releases === null) {
    return { releases, line: null, whatsNew: null, markSeen: () => undefined };
  }

  const running = releases.current;
  const seen = [seenVersion, seenNow].filter((version) => version !== null).sort(compareVersions).pop() ?? null;
  const notes = releases.versions.find((release) => release.version === running.version);
  const unseen = (version: string) => seen === null || compareVersions(seen, version) < 0;
  const isNew = !running.development && notes !== undefined && unseen(running.version);
  // Someone who never saw a version is new here; earlier versions only count for people who saw one before.
  const earlier = seen === null ? 0 : releases.versions.filter((release) => unseen(release.version) && compareVersions(release.version, running.version) < 0).length;
  const markSeen = () => {
    if (isNew) {
      setSeenNow(running.version);
      void client.saveSeenVersion(running.version).catch(() => undefined);
    }
  };

  return {
    releases,
    line: { version: running.version, development: running.development, isNew },
    whatsNew: isNew && !notes.fixesOnly ? { release: notes, earlier } : null,
    markSeen,
  };
}

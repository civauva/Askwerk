// SPDX-License-Identifier: AGPL-3.0-only
// Release notes for the tests (W51, AWK-84): the versions of the mockup, and a hand-written client that records calls.
import type { Release, Releases, ReleasesClient } from "@askwerk/app-client";

export const v150: Release = {
  version: "1.5.0",
  date: "2026-11-14",
  title: "Survey kits and Themes",
  fixesOnly: false,
  points: [
    { lead: "Templates are now Survey kits", text: "A kit picks a theme, and every survey made from it follows that theme.", images: ["/api/app/releases/1.5.0/images/kits.png", "/api/app/releases/1.5.0/images/themes.png"], fixed: false },
    { lead: "The Library in the menu", text: "Survey kits, Themes and Messages together; Administration folds away.", images: ["/api/app/releases/1.5.0/images/library.png"], fixed: false },
    { lead: null, text: "controls in table rows keep space above and below.", images: [], fixed: true },
  ],
};

export const v140: Release = {
  version: "1.4.0",
  date: "2026-11-13",
  title: "Demo surveys",
  fixesOnly: false,
  points: [
    { lead: "Demo surveys", text: "carry a Demo mark; each person can hide them.", images: ["/api/app/releases/1.4.0/images/demo.png"], fixed: false },
    { lead: "Six smaller text sizes", text: "for respondents.", images: [], fixed: false },
  ],
};

export const v132: Release = {
  version: "1.3.2",
  date: "2026-11-10",
  title: "Fixes",
  fixesOnly: true,
  points: [
    { lead: null, text: "the survey list keeps its page after going back.", images: [], fixed: true },
    { lead: null, text: "hidden live regions no longer make the page scroll by a pixel.", images: [], fixed: true },
  ],
};

export const v130: Release = { version: "1.3.0", date: "2026-11-04", title: "Contacts", fixesOnly: false, points: [{ lead: "Contacts", text: "in one list.", images: [], fixed: false }] };

/** Notes as the server answers them, running the newest version unless given otherwise. */
export function releasesOf(versions: Release[], current = versions[0]?.version ?? "1.5.0", development = false): Releases {
  return { current: { version: current, development }, versions };
}

/** A hand-written ReleasesClient: answers set per test, calls recorded. */
export class FakeReleasesClient implements ReleasesClient {
  readonly calls: [string, ...unknown[]][] = [];
  answer: Releases = releasesOf([v150, v140, v132, v130]);
  /** What the status says the server runs, one answer per check; the last one stays. */
  running: string[] = ["1.5.0"];

  list = (language: string) => {
    this.calls.push(["list", language]);

    return Promise.resolve(this.answer);
  };

  saveSeenVersion = (version: string) => {
    this.calls.push(["saveSeenVersion", version]);

    return Promise.resolve();
  };

  runningVersion = () => {
    this.calls.push(["runningVersion"]);
    const version = this.running.length > 1 ? this.running.shift()! : this.running[0]!;

    return Promise.resolve(version);
  };
}

<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Release notes

What changed in each version of Askwerk, as people see it in the app: the **What's new** dialog after an update, and
the history behind the version number at the foot of the sidebar (W51, AWK-84). This folder goes into the image
(`/app/releases`); `ASKWERK_RELEASES_DIR` points the server elsewhere.

## One folder per version

```
releases/
  1.5.0/
    notes.en.md    English
    notes.de.md    German; where it is missing, the English notes are shown
    kits.png       screenshots, PNG or WebP
    library.webp
```

The folder's name is the version (`major.minor.patch`, optionally `-rc.1`); folders with other names are ignored.
Versions are ordered by their numbers, newest first (1.10.0 comes after 1.9.0). The image is built with the same
number: `ASKWERK_VERSION=1.5.0`.

## A notes file

```
---
version: 1.5.0
date: 2026-11-14
title: Survey kits and Themes
---
- **Templates are now Survey kits.** A kit picks a theme, and every survey made from it follows it. ![](kits.png)
- **The Library in the menu.** Survey kits, Themes and Messages together. ![](library.webp)
- Fixed: controls in table rows keep space above and below.
```

- The front matter between the two `---` lines needs `version`, `date` (YYYY-MM-DD) and `title`. A file without them
  is left out.
- Every point is **one line** starting with `- `. Other lines are ignored.
- A point may start with a **bold lead** (`**…**`); the rest of the line is its text.
- Up to **two screenshots** per point, written as `![](file.png)` anywhere in the line. Only files in the version's own
  folder are shown (names of letters, digits, `.`, `_` and `-`, ending in `.png` or `.webp`); more than two are ignored.
- A point that starts with `Fixed:` (in German also `Behoben:`) is a fix. A version with **only fixes** opens no What's
  new; it is listed, folded, in the history.
- Nothing else of Markdown is read: no links, no headings, no nested lists.

## When the notes show

- **What's new** opens once per person after an update, when the running version has notes, is not fix-only, and the
  person has not seen it yet (remembered on the server, so it does not come back on another device).
- Development builds (`ASKWERK_VERSION` missing, `0.0.0…` or ending in `-dev`) show "Development build" in the sidebar,
  open no What's new and offer no update; the history still lists any notes here.

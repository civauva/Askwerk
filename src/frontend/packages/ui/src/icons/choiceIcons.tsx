// SPDX-License-Identifier: AGPL-3.0-only
// Askwerk's own small line icons for answer options and the welcome facts (W56, AWK-87): drawn on a 24 × 24 grid with
// round 1.8 px strokes in the style of the Lucide icons, so one icon set shows on screen (ui-design-system.md, Icons).
// The option names match optionIcons in packages/schema; the runner's type-check keeps them in step.

/** One drawing as path data; several sub-paths in one string. */
const paths = {
  screen: "M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 21h8M12 17v4",
  bank: "M3 10l9-6 9 6M5 10v8M19 10v8M9 10v8M15 10v8M3 20h18",
  repeat: "M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M20 4v5h-5M4 20v-5h5",
  star: "M12 3l2.5 5 5.5.8-4 3.9.9 5.5L12 15.6 7.1 18.2 8 12.7 4 8.8 9.5 8z",
  box: "M7 8h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM9 8V6h6v2M10 13h4",
  heart: "M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z",
  run: "M14 2.7a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zM9 21l2.5-5.5L14 17v4M7 12l3-3.5 4 1.5 2 3 3 1M11.5 15.5L13 10",
  walk: "M12 2.7a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zM10 21l1-6-2-2 1-5h3l2 4 2 1M11 15l3 6",
  cheer: "M5 11V7M3 9h4M12 4v4M17 7l-2 2M8 20l3-8h2l3 8",
  coin: "M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16zM14.5 9.5c-.5-1-1.5-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1 0-2-.5-2.5-1.5M12 6.5V8M12 16v1.5",
  home: "M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6",
  people: "M9 4.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5a3 3 0 0 1 0 5.6M18 14.4c1.8.9 3 2.9 3 5.6",
  chat: "M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-9l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 10h8M8 13h5",
  mail: "M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM3.5 7l8.5 6 8.5-6",
  phone: "M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2",
  news: "M5 5h12v14H6a2 2 0 0 1-2-2V6a1 1 0 0 1 1-1zM17 9h3v8a2 2 0 0 1-2 2M8 9h6M8 12h6M8 15h4",
  meal: "M4 13h16a8 8 0 0 1-16 0zM12 13V9M8 8c0-2 2-2 2-4M14 8c0-2 2-2 2-4M3 21h18",
  bed: "M3 18V7M3 13h18v5M21 18v-3M7 13v-2.5a1.5 1.5 0 0 1 3 0V13M3 18h18",
  book: "M4 5a2 2 0 0 1 2-2h6v16H6a2 2 0 0 0-2 2zM20 5a2 2 0 0 0-2-2h-6v16h6a2 2 0 0 1 2 2zM4 5v16M20 5v16",
  gift: "M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7c-1.5-3-5-3.5-5-1.5S9.5 7 12 7zM12 7c1.5-3 5-3.5 5-1.5S14.5 7 12 7z",
  clock: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7v5l3 2",
  calendar: "M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4",
  car: "M5 16V12l2-5h10l2 5v4M3 16h18v2H3zM5 12h14M7.5 19.5v.5M16.5 19.5v.5",
  leaf: "M5 19c0-8 5-14 15-15-1 10-7 15-15 15zM5 19l7-7",
  "clock-face": "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7v5l3 2",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  lock: "M7 11h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM8 11V8a4 4 0 0 1 8 0v3",
  check: "M5 12l5 5 9-10",
} as const satisfies Record<string, string>;

export type LineIconName = keyof typeof paths;

/** A line icon in the current text colour; decorative, so the label next to it names it. */
export function LineIcon({ name, className }: { name: LineIconName; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={paths[name]} />
    </svg>
  );
}

/** The names of the option icons, for pickers. */
export const lineIconNames = Object.keys(paths) as LineIconName[];

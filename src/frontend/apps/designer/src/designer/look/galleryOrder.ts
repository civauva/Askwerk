// SPDX-License-Identifier: AGPL-3.0-only
// The gallery's order (AWK-144): looks in groups by feel, facts read from each look, search, and the looks used last.
import { contrastRatio, galleryGroups, type GalleryGroup, type ThemePreset, type ThemeTokens } from "@askwerk/schema";

/** What a look is, read from its settings, never typed by hand: the gallery's filters. */
export const lookFacts = ["dark", "photos", "moves", "print", "contrast", "tablets"] as const;
export type LookFact = (typeof lookFacts)[number];

type Rgb = readonly [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255) as unknown as Rgb;
const ratio = (a: string, b: string) => contrastRatio(rgb(a), rgb(b));
const isDark = (colour: string) => ratio(colour, "#ffffff") > ratio(colour, "#000000");

/** The facts that hold for a look. */
export function factsOf(tokens: ThemeTokens): ReadonlySet<LookFact> {
  const facts = new Set<LookFact>();
  const shown = tokens.mode === "dark" && tokens.darkColours !== undefined ? tokens.darkColours : tokens.colours;
  if (tokens.mode === "dark" || isDark(shown.background)) {
    facts.add("dark");
  }
  const pattern = tokens.decoration?.pattern;
  if (JSON.stringify(tokens).includes('"asset"') || pattern === "mountains" || pattern === "hills") {
    facts.add("photos");
  }
  if (tokens.motion === "full") {
    facts.add("moves");
  }
  if (tokens.pdf?.header === "plain" && !isDark(tokens.colours.background)) {
    facts.add("print");
  }
  if (ratio(shown.text, shown.surface) >= 7 && ratio(shown.muted, shown.surface) >= 7) {
    facts.add("contrast");
  }
  if (tokens.scale === "l" && tokens.controls === "tiles") {
    facts.add("tablets");
  }
  return facts;
}

/** Colour words for search, English and German, by the accent's and the background's hue. */
const hueWords: readonly (readonly [number, string])[] = [
  [15, "red rot"],
  [40, "orange"],
  [65, "yellow gold gelb"],
  [160, "green grün"],
  [200, "teal petrol türkis"],
  [255, "blue blau"],
  [290, "violet purple lila violett"],
  [335, "pink rosa"],
  [360, "red rot"],
];

function colourWords(colour: string): string {
  const [r, g, b] = rgb(colour);
  const high = Math.max(r, g, b);
  const low = Math.min(r, g, b);
  const lightness = (high + low) / 2;
  if (high - low < 0.12) {
    return lightness > 0.85 ? "white weiß" : lightness < 0.2 ? "black schwarz" : "grey gray grau";
  }
  const delta = high - low;
  const hue = high === r ? (((g - b) / delta) % 6) * 60 : high === g ? ((b - r) / delta + 2) * 60 : ((r - g) / delta + 4) * 60;
  const degrees = (hue + 360) % 360;
  const words = hueWords.find(([limit]) => degrees < limit)?.[1] ?? "red rot";
  return lightness < 0.3 && degrees < 50 ? `${words} brown braun` : words;
}

const normal = (text: string) => text.toLocaleLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Whether a look matches what was typed: its names, its line, its group's names or a colour word. */
export function matches(preset: ThemePreset, query: string, groupNames: (group: GalleryGroup) => readonly string[]): boolean {
  const words = normal(query).split(/\s+/).filter((word) => word.length > 0);
  if (words.length === 0) {
    return true;
  }
  const colours = preset.tokens.mode === "dark" && preset.tokens.darkColours !== undefined ? preset.tokens.darkColours : preset.tokens.colours;
  const haystack = normal(
    [...Object.values(preset.name), ...Object.values(preset.description ?? {}), ...groupNames(preset.group), colourWords(colours.accent), colourWords(colours.background)].join(" "),
  );
  return words.every((word) => haystack.includes(word));
}

/** The looks in a group, in the gallery's order. */
export function inGroup(presets: readonly ThemePreset[], group: GalleryGroup): ThemePreset[] {
  return presets.filter((preset) => preset.group === group);
}

export { galleryGroups };

const recentKey = "askwerk.recentLooks";

/** The looks this person picked last, newest first (this browser only). */
export function recentLooks(storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): string[] {
  try {
    const list = JSON.parse(storage?.getItem(recentKey) ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string").slice(0, 3) : [];
  } catch {
    return [];
  }
}

/** Remembers a picked look as the newest of the last three. */
export function rememberLook(id: string, storage: Pick<Storage, "getItem" | "setItem"> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(recentKey, JSON.stringify([id, ...recentLooks(storage).filter((each) => each !== id)].slice(0, 3)));
  } catch {
    // Private windows may refuse; the gallery works without.
  }
}

// SPDX-License-Identifier: AGPL-3.0-only
// The look fonts beyond IBM Plex (AWK-143), loaded only when a look uses them: each family is its own CSS chunk, so
// the runner's first page carries none of them. The list matches hostedFonts in @askwerk/schema (themeFonts.test.ts).
// IBM Plex is in tokens.css, always there.

/** The faces of each family, as files of its @fontsource package. */
export const themeFontFaces: Readonly<Record<string, readonly string[]>> = {
  "Inter Tight": ["400", "500", "700"],
  "Manrope": ["400", "600", "800"],
  "Jost": ["400", "500", "700"],
  "Nunito": ["400", "600", "800"],
  "Fraunces": ["400", "600", "900", "900-italic"],
  "Cormorant": ["400", "400-italic", "500", "600"],
  "Archivo Black": ["400"],
  "Anton": ["400"],
  "Shrikhand": ["400"],
  "Orbitron": ["500", "700"],
  "Caveat": ["400", "700"],
};


const loaded = new Map<string, Promise<unknown>>();

/** Loads a look font's faces once; nothing for IBM Plex or a font the organisation uploaded. */
export function loadThemeFont(family: string): Promise<unknown> {
  if (!(family in themeFontFaces)) {
    return Promise.resolve();
  }

  if (!loaded.has(family)) {
    loaded.set(
      family,
      import("./themeFontLoaders").then(({ loaders }) => loaders[family]?.()).catch(() => loaded.delete(family)),
    );
  }

  return loaded.get(family)!;
}

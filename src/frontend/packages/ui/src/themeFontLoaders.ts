// SPDX-License-Identifier: AGPL-3.0-only
// Each look font's files (AWK-143), in a chunk of its own: the runner's first page carries only the call that loads it.
export const loaders: Readonly<Record<string, () => Promise<unknown>>> = {
  "Inter Tight": () => Promise.all([import("@fontsource/inter-tight/400.css"), import("@fontsource/inter-tight/500.css"), import("@fontsource/inter-tight/700.css")]),
  "Manrope": () => Promise.all([import("@fontsource/manrope/400.css"), import("@fontsource/manrope/600.css"), import("@fontsource/manrope/800.css")]),
  "Jost": () => Promise.all([import("@fontsource/jost/400.css"), import("@fontsource/jost/500.css"), import("@fontsource/jost/700.css")]),
  "Nunito": () => Promise.all([import("@fontsource/nunito/400.css"), import("@fontsource/nunito/600.css"), import("@fontsource/nunito/800.css")]),
  "Fraunces": () => Promise.all([import("@fontsource/fraunces/400.css"), import("@fontsource/fraunces/600.css"), import("@fontsource/fraunces/900.css"), import("@fontsource/fraunces/900-italic.css")]),
  "Cormorant": () => Promise.all([import("@fontsource/cormorant/400.css"), import("@fontsource/cormorant/400-italic.css"), import("@fontsource/cormorant/500.css"), import("@fontsource/cormorant/600.css")]),
  "Archivo Black": () => Promise.all([import("@fontsource/archivo-black/400.css")]),
  "Anton": () => Promise.all([import("@fontsource/anton/400.css")]),
  "Shrikhand": () => Promise.all([import("@fontsource/shrikhand/400.css")]),
  "Orbitron": () => Promise.all([import("@fontsource/orbitron/500.css"), import("@fontsource/orbitron/700.css")]),
  "Caveat": () => Promise.all([import("@fontsource/caveat/400.css"), import("@fontsource/caveat/700.css")]),
};

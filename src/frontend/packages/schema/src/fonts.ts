// SPDX-License-Identifier: Apache-2.0
// The type faces Askwerk hosts itself (AWK-17, AWK-143): all under the SIL Open Font License, from @fontsource, so
// nothing loads from a font service. The runner loads a family only when a look uses it; the PDF renderer embeds the
// same families (Askwerk.Infrastructure/Pdf/PdfFonts.cs, its twin); an email falls back to the family's kind.

/** What a face is like: it sorts the font menu and picks the fallback where the face cannot be shown (email). */
export type FontKind = "sans" | "serif" | "display" | "hand" | "mono";

export interface HostedFont {
  readonly family: string;
  readonly kind: FontKind;
  /** The weight headings use in this face. */
  readonly headingWeight: 400 | 500 | 600 | 700 | 800 | 900;
  /** The faces shipped, as @fontsource names them ("400", "900-italic"). */
  readonly faces: readonly string[];
}

export const hostedFonts: readonly HostedFont[] = [
  { family: "IBM Plex Sans", kind: "sans", headingWeight: 700, faces: ["400", "500", "600"] },
  { family: "IBM Plex Sans Condensed", kind: "sans", headingWeight: 700, faces: ["400", "600", "700"] },
  { family: "IBM Plex Serif", kind: "serif", headingWeight: 500, faces: ["400", "400-italic", "500", "600", "700"] },
  { family: "IBM Plex Mono", kind: "mono", headingWeight: 500, faces: ["400", "500"] },
  { family: "Inter Tight", kind: "sans", headingWeight: 700, faces: ["400", "500", "700"] },
  { family: "Manrope", kind: "sans", headingWeight: 800, faces: ["400", "600", "800"] },
  { family: "Jost", kind: "sans", headingWeight: 500, faces: ["400", "500", "700"] },
  { family: "Nunito", kind: "sans", headingWeight: 800, faces: ["400", "600", "800"] },
  { family: "Fraunces", kind: "serif", headingWeight: 600, faces: ["400", "600", "900", "900-italic"] },
  { family: "Cormorant", kind: "serif", headingWeight: 500, faces: ["400", "400-italic", "500", "600"] },
  { family: "Archivo Black", kind: "display", headingWeight: 400, faces: ["400"] },
  { family: "Anton", kind: "display", headingWeight: 400, faces: ["400"] },
  { family: "Shrikhand", kind: "display", headingWeight: 400, faces: ["400"] },
  { family: "Orbitron", kind: "display", headingWeight: 700, faces: ["500", "700"] },
  { family: "Caveat", kind: "hand", headingWeight: 700, faces: ["400", "700"] },
];

/** A hosted family by its name, or undefined for one the organisation uploaded. */
export const hostedFont = (family: string | undefined): HostedFont | undefined => hostedFonts.find((font) => font.family === family);

/** The @fontsource package of a hosted family: "IBM Plex Sans" → "ibm-plex-sans". */
export const fontPackage = (family: string): string => family.toLowerCase().replace(/\s+/g, "-");

/** Safe fallbacks per kind, for places that cannot load a web font (email clients). */
export const fontFallbacks: Readonly<Record<FontKind, string>> = {
  sans: "Arial, Helvetica, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  display: "Impact, 'Arial Black', Arial, sans-serif",
  hand: "'Comic Sans MS', 'Segoe Print', cursive",
  mono: "Consolas, 'Courier New', monospace",
};

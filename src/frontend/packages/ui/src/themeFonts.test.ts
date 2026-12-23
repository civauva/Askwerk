// SPDX-License-Identifier: AGPL-3.0-only
import { fontPackage, hostedFonts } from "@askwerk/schema";
import { describe, expect, it } from "vitest";
import css from "./theme-fonts.css?raw";
import { themeFontFaces } from "./themeFonts";

describe("look fonts (AWK-143)", () => {
  it("loads every hosted family beyond IBM Plex, with the faces the schema names", () => {
    const beyondPlex = hostedFonts.filter((font) => !font.family.startsWith("IBM Plex "));

    expect(Object.fromEntries(beyondPlex.map((font) => [font.family, font.faces]))).toEqual(themeFontFaces);
  });

  it("has the designer's stylesheet import each of those faces", () => {
    for (const [family, faces] of Object.entries(themeFontFaces)) {
      for (const face of faces) {
        expect(css).toContain(`@import "@fontsource/${fontPackage(family)}/${face}.css";`);
      }
    }
  });
});

// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { fontPackage, hostedFont, hostedFonts } from "./fonts";
import { themePresets } from "./theme-checks";

describe("hosted fonts (AWK-143)", () => {
  it("names each family once, with a face for its headings", () => {
    const families = hostedFonts.map((font) => font.family);

    expect(new Set(families).size).toBe(families.length);
    for (const font of hostedFonts) {
      expect(font.faces.length).toBeGreaterThan(0);
      // The heading weight, or the nearest lighter one the browser picks (IBM Plex Sans: 700 shows as 600).
      expect(font.faces.some((face) => parseInt(face, 10) <= font.headingWeight), font.family).toBe(true);
    }
  });

  it("maps a family to its @fontsource package", () => {
    expect(fontPackage("IBM Plex Sans Condensed")).toBe("ibm-plex-sans-condensed");
    expect(fontPackage("Archivo Black")).toBe("archivo-black");
  });

  it("hosts every family the gallery's looks use", () => {
    for (const preset of themePresets) {
      expect(hostedFont(preset.tokens.fonts.heading.family), preset.id).toBeDefined();
      expect(hostedFont(preset.tokens.fonts.body.family), preset.id).toBeDefined();
    }
  });
});

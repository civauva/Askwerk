// SPDX-License-Identifier: AGPL-3.0-only
import { themePresets } from "@askwerk/schema";
import { describe, expect, it } from "vitest";
import { themeLook } from "./theme";

const werkstatt = themePresets.find((preset) => preset.id === "werkstatt")!.tokens;
const asset = (id: string) => `/a/${id}`;

describe("a look's fonts in the runner (AWK-143)", () => {
  it("loads the hosted families a look uses, and sets headings in each face's own weight", () => {
    const look = themeLook({ ...werkstatt, fonts: { heading: { family: "Anton" }, body: { family: "Fraunces" } } }, asset);

    expect(look.hosted).toEqual(["Anton", "Fraunces"]);
    expect(look.style["--run-heading-weight" as never]).toBe("400");
    expect(look.style["--aw-font-display" as never]).toContain('"Anton"');
  });

  it("keeps uploaded fonts apart: those come as @font-face rules", () => {
    const look = themeLook({ ...werkstatt, fonts: { heading: { family: "Acme Sans", asset: "f1" }, body: { family: "IBM Plex Sans" } } }, asset);

    expect(look.hosted).toEqual(["IBM Plex Sans"]);
    expect(look.fonts).toEqual([{ family: "Acme Sans", url: "/a/f1" }]);
    expect(look.style["--run-heading-weight" as never]).toBe("700");
  });
});

it("the heading weights copy the hosted fonts' own (AWK-143)", async () => {
  const { hostedFonts } = await import("@askwerk/schema");
  const { headingWeights } = await import("./theme");

  expect(Object.fromEntries(hostedFonts.filter((font) => font.headingWeight !== 700).map((font) => [font.family, font.headingWeight]))).toEqual(headingWeights);
});

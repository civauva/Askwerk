// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { helpEntryOf } from "./content";
import { helpPages } from "./pages";
import { articleIcon, pageIcon, splitPicture, splitTip, taskIcon } from "./visuals";

describe("Help drawn (AWK-128, W72g)", () => {
  it("gives every page its icon and draws tasks by what they do", () => {
    expect(helpPages.every((page) => pageIcon(page) !== undefined)).toBe(true);
    expect(taskIcon("add-question")).toBe("plus");
    expect(taskIcon("more-settings")).toBe("branch");
    expect(taskIcon("language")).toBe("globe");
    expect(taskIcon("preview")).toBe("play");
    expect(articleIcon("participants.de.md#erinnerungen-senden")).toBe("members");
  });

  it("has an icon of its own for most tasks, not the plain target", () => {
    const targets = helpPages.flatMap((page) => helpEntryOf(page, "en")?.tasks.map((task) => task.target) ?? []);
    const plain = targets.filter((target) => taskIcon(target) === "target");

    expect(plain.length / targets.length).toBeLessThan(0.1);
  });

  it("lifts the closing line after numbered steps into a tip, and the picture out of the text", () => {
    expect(splitTip("Intro.\n\n1. One.\n2. Two.\n\nGood to know.")).toEqual({ body: "Intro.\n\n1. One.\n2. Two.", tip: "Good to know." });
    expect(splitTip("Intro.\n\nMore text.").tip).toBeNull();
    expect(splitPicture("Text.\n\n![Erase a person](images/privacy-erase.png)\n\nMore.")).toEqual({ body: "Text.\n\nMore.", picture: { alt: "Erase a person", file: "images/privacy-erase.png" } });
  });
});

// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import type { GuideSection } from "./content";
import { searchGuide } from "./search";

const section = (id: string, title: string, body: string, language: "en" | "de" = "en"): GuideSection => ({ id, language, article: "Guide", title, body, go: null });

const sections = [
  section("participants.md#send-reminders", "Send reminders", "Askwerk reminds the people who were invited and have not finished."),
  section("participants.md#invite-people", "Invite people by email", "Add people, then send the invitation."),
  section("results.md#who-sees", "Who can see the answers?", "Members with the role Analyst or higher see results."),
  section("participants.de.md#erinnerungen-schicken", "Erinnerungen schicken", "Askwerk erinnert eingeladene Personen, die noch nicht fertig sind.", "de"),
];

describe("Searching the guide (AWK-128, W72 D)", () => {
  it("finds the section whose title fits best first, in the person's language", () => {
    expect(searchGuide(sections, "how do i send reminders", "en").map((hit) => hit.id)).toEqual(["participants.md#send-reminders", "participants.md#invite-people"]);
  });

  it("finds a word in another form: remind, reminded, reminders", () => {
    expect(searchGuide(sections, "remind", "en")[0]?.id).toBe("participants.md#send-reminders");
  });

  it("searches German in German, umlauts and all", () => {
    expect(searchGuide(sections, "Wie schicke ich eine Erinnerung?", "de").map((hit) => hit.id)).toEqual(["participants.de.md#erinnerungen-schicken"]);
  });

  it("finds nothing for words that are not in the guide", () => {
    expect(searchGuide(sections, "banana", "en")).toEqual([]);
    expect(searchGuide(sections, "  ", "en")).toEqual([]);
  });
});

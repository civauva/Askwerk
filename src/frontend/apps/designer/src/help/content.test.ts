// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { guideSections, helpEntries, parseGuide, parseHelpEntry, slugOf } from "./content";
import { helpPages, helpPageOf } from "./pages";

describe("A help entry (AWK-128, W72)", () => {
  const source = [
    "<!-- SPDX-License-Identifier: Apache-2.0 -->",
    "# Questions",
    "",
    "Here you write the questions. Changes are saved as you type.",
    "",
    "## What you can do here",
    "- [Add a question](#add-question): Click **+ Question** under the list.",
    "- [Publish](#publish): Respondents see the survey from then on.",
    "",
    "## Parts of this page",
    "- [Pages and questions](#outline): The survey's pages, in order.",
    "",
    "## Questions people ask",
    "- [How do I send reminders?](../participants.md#send-reminders)",
  ].join("\n");

  it("reads the title, the purpose, the things to do, the parts and the questions", () => {
    expect(parseHelpEntry("survey.questions", "en", source)).toEqual({
      page: "survey.questions",
      language: "en",
      title: "Questions",
      purpose: "Here you write the questions. Changes are saved as you type.",
      tasks: [
        { label: "Add a question", target: "add-question", tip: "Click **+ Question** under the list." },
        { label: "Publish", target: "publish", tip: "Respondents see the survey from then on." },
      ],
      parts: [{ label: "Pages and questions", target: "outline", tip: "The survey's pages, in order." }],
      questions: [{ label: "How do I send reminders?", guide: "participants.md#send-reminders" }],
    });
  });

  it("knows the German headings", () => {
    const german = source.replace("What you can do here", "Was Sie hier tun können").replace("Parts of this page", "Teile dieser Seite").replace("Questions people ask", "Häufige Fragen");

    expect(parseHelpEntry("survey.questions", "de", german).tasks).toHaveLength(2);
  });
});

describe("The guide, in sections (AWK-128)", () => {
  it("makes each ## heading an answer, with its article, its text and where it is in the app", () => {
    const sections = parseGuide("participants.md", ["# Participants", "", "Intro.", "", "## Send reminders", "<!-- go: survey.participants -->", "", "Askwerk reminds people.", "", "1. Open **Participants**.", "", "## Who is reminded?", "", "Only people who did not finish."].join("\n"));

    expect(sections).toEqual([
      { id: "participants.md#send-reminders", language: "en", article: "Participants", title: "Send reminders", body: "Askwerk reminds people.\n\n1. Open **Participants**.", go: "survey.participants" },
      { id: "participants.md#who-is-reminded", language: "en", article: "Participants", title: "Who is reminded?", body: "Only people who did not finish.", go: null },
    ]);
  });

  it("makes anchors as GitHub does, umlauts kept", () => {
    expect(slugOf("Wer sieht die Antworten?")).toBe("wer-sieht-die-antworten");
    expect(slugOf("Größe & Länge")).toBe("größe--länge");
  });
});

// The help that ships: every page has it in both languages, they match, and nothing points at nothing.
describe("The help that ships (AWK-128)", () => {
  const entries = helpEntries();
  const sections = guideSections();
  const sourceText = Object.entries(sources).filter(([path]) => !/\.test\.tsx?$/.test(path)).map(([, text]) => text).join("\n");

  it("has an entry for every page, in English and German", () => {
    for (const page of helpPages) {
      expect.soft(entries.has(`${page}:en`), `${page} (en)`).toBe(true);
      expect.soft(entries.has(`${page}:de`), `${page} (de)`).toBe(true);
    }
  });

  it("gives English and German the same things to do and parts, pointing at the same controls", () => {
    for (const page of helpPages) {
      const en = entries.get(`${page}:en`);
      const de = entries.get(`${page}:de`);

      if (en !== undefined && de !== undefined) {
        expect.soft(de.tasks.map((task) => task.target), page).toEqual(en.tasks.map((task) => task.target));
        expect.soft(de.parts.map((part) => part.target), page).toEqual(en.parts.map((part) => part.target));
        expect.soft(de.questions.length, page).toBe(en.questions.length);
        expect.soft(en.purpose, page).not.toBe("");
      }
    }
  });

  it("points every Show me and every part at a control that exists (data-help)", () => {
    for (const entry of entries.values()) {
      for (const { target } of [...entry.tasks, ...entry.parts]) {
        // data-help="x", or a choice of names: data-help={on ? "x" : "y"}.
        const named = sourceText.includes(`data-help="${target}"`) || new RegExp(`data-help=\\{[^}\\n]*"${target}"`).test(sourceText);
        expect.soft(named, `${entry.page}: ${target}`).toBe(true);
      }
    }
  });

  it("links every question to a section of the guide in the same language", () => {
    const ids = new Set(sections.map((section) => `${section.language}:${section.id}`));

    for (const entry of entries.values()) {
      for (const question of entry.questions) {
        expect.soft(ids.has(`${entry.language}:${question.guide}`), `${entry.page} (${entry.language}): ${question.guide}`).toBe(true);
      }
    }
  });

  it("sends Go there only to pages that exist", () => {
    for (const section of sections) {
      if (section.go !== null) {
        expect.soft(helpPages, section.id).toContain(section.go);
      }
    }
  });

  it("finds the page of every address", () => {
    expect(helpPageOf("/")).toBe("surveys");
    expect(helpPageOf("/?page=2")).toBe("surveys");
    expect(helpPageOf("/surveys/s1")).toBe("survey.questions");
    expect(helpPageOf("/surveys/s1?publish")).toBe("survey.questions");
    expect(helpPageOf("/surveys/s1/look")).toBe("survey.look");
    expect(helpPageOf("/surveys/s1/results")).toBe("survey.results");
    expect(helpPageOf("/api-keys?tab=webhooks")).toBe("api-keys");
    expect(helpPageOf("/installation/backups")).toBe("installation.backups");
    expect(helpPageOf("/nowhere")).toBe("page");
  });
});

/** All .ts and .tsx sources of the app, as text. */
const sources = import.meta.glob<string>("../**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });

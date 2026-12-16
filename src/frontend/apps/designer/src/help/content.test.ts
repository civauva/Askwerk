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

describe("What a control needs before it is on the page (AWK-131, W74)", () => {
  const source = [
    "# Themes",
    "",
    "Your themes.",
    "",
    "## What you can do here",
    "- [Delete a theme](#theme-delete): **Delete** asks first.",
    "  - Needs: Open a theme first",
    "  - Why: Delete is in a theme. No theme is open yet.",
    "  - [Click a theme in the list](#themes-list)",
    "  - Choose **Delete** below its settings.",
    "  - [Publish on Questions](page:survey.questions#publish)",
    "  - If it is archived: [restore it](page:survey.settings#settings-status) first",
    "- [Transfer ownership](#organisation-transfer): Pass it on.",
    "  - Role: owner",
    "- [Set as default](#theme-default): For every survey.",
    "",
    "## Parts of this page",
    "- [Preview](#theme-preview): The survey in this theme.",
    "  - Needs: Open a theme first",
  ].join("\n");

  it("reads the flag, why, the role and each step, on this page or another", () => {
    const entry = parseHelpEntry("themes", "en", source);

    expect(entry.tasks.map((task) => task.label)).toEqual(["Delete a theme", "Transfer ownership", "Set as default"]);
    expect(entry.tasks[0]!.tip).toBe("**Delete** asks first.");
    expect(entry.tasks[0]!.needs).toEqual({
      flag: "Open a theme first",
      why: "Delete is in a theme. No theme is open yet.",
      steps: [
        { text: "Click a theme in the list", target: "themes-list" },
        { text: "Choose **Delete** below its settings." },
        { text: "Publish on Questions", target: "publish", page: "survey.questions" },
        { text: "If it is archived: restore it first", target: "settings-status", page: "survey.settings" },
      ],
    });
    expect(entry.tasks[1]!.needs).toEqual({ flag: "", why: "", steps: [], role: "owner" });
    expect(entry.tasks[2]!.needs).toBeUndefined();
    expect(entry.parts[0]!.needs?.flag).toBe("Open a theme first");
  });

  it("knows the German words", () => {
    const entry = parseHelpEntry("themes", "de", "## Was Sie hier tun können\n- [Löschen](#theme-delete): Fragt zuerst.\n  - Braucht: Zuerst ein Theme öffnen\n  - Warum: Kein Theme ist offen.\n  - Rolle: editor\n");

    expect(entry.tasks[0]!.needs).toEqual({ flag: "Zuerst ein Theme öffnen", why: "Kein Theme ist offen.", steps: [], role: "editor" });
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

  it("gives English and German the same needs, steps and roles (AWK-131)", () => {
    for (const page of helpPages) {
      const en = entries.get(`${page}:en`);
      const de = entries.get(`${page}:de`);

      if (en !== undefined && de !== undefined) {
        const shape = (points: typeof en.tasks) => points.map((point) => ({ role: point.needs?.role, flag: point.needs?.flag !== undefined && point.needs.flag !== "", why: point.needs?.why !== undefined && point.needs.why !== "", steps: point.needs?.steps.map((step) => [step.target, step.page]) }));
        expect.soft(shape(de.tasks), page).toEqual(shape(en.tasks));
        expect.soft(shape(de.parts), page).toEqual(shape(en.parts));
      }
    }
  });

  it("points every step at a control that exists, on a page that exists (AWK-131)", () => {
    for (const entry of entries.values()) {
      for (const point of [...entry.tasks, ...entry.parts]) {
        expect.soft(point.needs === undefined || point.needs.flag !== "" || point.needs.role !== undefined, `${entry.page}: ${point.target} needs a flag`).toBe(true);
        expect.soft(point.needs === undefined || point.needs.flag === "" || point.needs.why !== "", `${entry.page}: ${point.target} needs a why`).toBe(true);

        for (const step of point.needs?.steps ?? []) {
          if (step.page !== undefined) {
            expect.soft(helpPages, `${entry.page}: ${point.target} → ${step.page}`).toContain(step.page);
          }

          if (step.target !== undefined) {
            const named = sourceText.includes(`data-help="${step.target}"`) || new RegExp(`data-help=\\{[^}\\n]*"${step.target}"`).test(sourceText);
            expect.soft(named, `${entry.page}: ${point.target} → ${step.target}`).toBe(true);
          }
        }
      }
    }
  });

  // Controls that are always on their page: every other task says what it needs (W74). A new task either says
  // what brings its control, or is added here because it is always there.
  const alwaysThere: Record<string, string[]> = {
    "api-keys": ["api-keys-tabs"],
    audit: ["audit-search", "audit-filters", "audit-list", "audit-export", "audit-verify"],
    contacts: ["contacts-search", "contacts-export"],
    "developers.drop-in": ["drop-in-components", "drop-in-look", "drop-in-copy"],
    developers: ["developers-nav"],
    domains: ["domains-add", "domains-embed", "domains-designer-embed"],
    "installation.administrators": ["administrators-email", "administrators-list"],
    "installation.audit": ["audit-search", "audit-filters", "audit-verify", "audit-export"],
    "installation.backups": ["backups-now", "backups-schedule", "backups-where", "backups-password"],
    "installation.diagnostics": ["diagnostics-refresh", "diagnostics-parts", "diagnostics-errors"],
    installation: ["installation-name", "installation-defaults", "installation-email", "installation-test-email", "installation-save"],
    "installation.organisations": ["organisations-new", "organisations-totals"],
    members: ["members-invite", "members-roles"],
    messages: ["message-text", "message-placeholders", "message-language"],
    organisation: ["organisation-name", "organisation-logo", "organisation-contacts", "organisation-privacy"],
    page: ["nav"],
    "sign-in": ["sign-in-oidc", "sign-in-ldap", "sign-in-handover", "sign-in-provisioning", "sign-in-save"],
    "survey.participants": ["participants-export"],
    "survey.questions": ["preview"],
    "survey.settings": ["settings-title", "settings-languages"],
    templates: ["kits-search", "kits-view"],
  };

  it("says what each task needs when its control can be missing (AWK-131)", () => {
    for (const entry of entries.values()) {
      if (entry.language === "en") {
        for (const task of entry.tasks) {
          expect.soft(task.needs !== undefined || (alwaysThere[entry.page] ?? []).includes(task.target), `${entry.page}: ${task.target} says nothing about what it needs`).toBe(true);
        }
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

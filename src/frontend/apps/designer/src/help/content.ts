// SPDX-License-Identifier: AGPL-3.0-only
// Help as data (AWK-128, W72): the help entries in docs/user/help and the user guide in docs/user, bundled with the
// app so they match this version and work without a server or the internet. One source for the guide and the help.
import type { Locale } from "@askwerk/schema";

/** Something to do on a page, or one of its parts: its name, the control it points at (data-help) and a short text. */
export type HelpPoint = { label: string; target: string; tip: string };

/** One page's help in one language. */
export type HelpEntry = {
  page: string;
  language: Locale;
  title: string;
  /** What the page is for, in a sentence or two. */
  purpose: string;
  tasks: HelpPoint[];
  parts: HelpPoint[];
  /** Questions people often have here, each a section of the guide ("participants.md#send-reminders"). */
  questions: { label: string; guide: string }[];
};

/** A section of the guide (## heading): one answer. */
export type GuideSection = {
  /** The file under docs/user and the heading's anchor, as GitHub makes it. */
  id: string;
  language: Locale;
  /** The article's title (# heading). */
  article: string;
  title: string;
  /** The section's Markdown, without its heading. */
  body: string;
  /** The page it is about, for Go there ("<!-- go: survey.participants -->"). */
  go: string | null;
};

const taskHeadings = new Set(["what you can do here", "was sie hier tun können"]);
const partHeadings = new Set(["parts of this page", "teile dieser seite"]);
const questionHeadings = new Set(["questions people ask", "häufige fragen"]);

/** "- [label](href): text" */
const item = /^\s*[-*] \[([^\]]+)\]\(([^)]+)\)(?::\s*(.*))?$/;

/** A help entry from its Markdown. */
export function parseHelpEntry(page: string, language: Locale, source: string): HelpEntry {
  const entry: HelpEntry = { page, language, title: "", purpose: "", tasks: [], parts: [], questions: [] };
  const purpose: string[] = [];
  let part: "purpose" | "tasks" | "parts" | "questions" | null = null;

  for (const line of source.replace(/\r\n/g, "\n").split("\n")) {
    if (line.startsWith("<!--")) {
      continue;
    }

    if (line.startsWith("# ")) {
      entry.title = line.slice(2).trim();
      part = "purpose";
    } else if (line.startsWith("## ")) {
      const heading = line.slice(3).trim().toLocaleLowerCase("de");
      part = taskHeadings.has(heading) ? "tasks" : partHeadings.has(heading) ? "parts" : questionHeadings.has(heading) ? "questions" : null;
    } else if (part === "purpose") {
      purpose.push(line.trim());
    } else if (part !== null) {
      const [, label = "", href = "", tip = ""] = item.exec(line) ?? [];

      if (label === "") {
        continue;
      }

      if (part === "questions") {
        entry.questions.push({ label, guide: href.replace(/^(\.\.\/)+/, "") });
      } else {
        entry[part].push({ label, target: href.replace(/^#/, ""), tip: tip.trim() });
      }
    }
  }

  entry.purpose = purpose.join(" ").replace(/\s+/g, " ").trim();

  return entry;
}

/** The anchor GitHub gives a heading: lower case, punctuation dropped, spaces to dashes; letters of any language stay. */
export function slugOf(heading: string): string {
  return heading
    .trim()
    .toLocaleLowerCase("de")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s/g, "-");
}

/** The sections of one guide article (a file under docs/user). */
export function parseGuide(file: string, source: string): GuideSection[] {
  const language: Locale = file.endsWith(".de.md") ? "de" : "en";
  const sections: GuideSection[] = [];
  let article = "";
  let current: { title: string; lines: string[]; go: string | null } | null = null;
  let fenced = false;
  const close = () => {
    if (current !== null) {
      sections.push({ id: `${file}#${slugOf(current.title)}`, language, article, title: current.title, body: current.lines.join("\n").trim(), go: current.go });
    }
  };

  for (const line of source.replace(/\r\n/g, "\n").split("\n")) {
    fenced = line.startsWith("```") ? !fenced : fenced;

    if (!fenced && line.startsWith("# ")) {
      article = line.slice(2).trim();
    } else if (!fenced && line.startsWith("## ")) {
      close();
      current = { title: line.slice(3).trim(), lines: [], go: null };
    } else if (current !== null) {
      const go = /^<!--\s*go:\s*([\w.-]+)\s*-->$/.exec(line.trim());

      if (go !== null) {
        current.go = go[1]!;
      } else if (!line.startsWith("<!--")) {
        current.lines.push(line);
      }
    }
  }

  close();

  return sections;
}

// The files, read when the app is built. Keys look like "../../../../../../docs/user/help/surveys.md".
const files = import.meta.glob<string>("../../../../../../docs/user/**/*.md", { query: "?raw", import: "default", eager: true });

/** The path under docs/user, e.g. "help/surveys.de.md" or "lead-systems/files.md". */
const underUser = (key: string) => key.slice(key.indexOf("docs/user/") + "docs/user/".length);

let entries: Map<string, HelpEntry> | null = null;
let sections: GuideSection[] | null = null;

/** Every page's help, by "<page>:<language>". */
export function helpEntries(): Map<string, HelpEntry> {
  entries ??= new Map(
    Object.entries(files)
      .map(([key, source]) => [underUser(key), source] as const)
      .filter(([path]) => path.startsWith("help/"))
      .map(([path, source]) => {
        const language: Locale = path.endsWith(".de.md") ? "de" : "en";
        const page = path.slice("help/".length).replace(/(\.de)?\.md$/, "");

        return [`${page}:${language}`, parseHelpEntry(page, language, source)] as const;
      }),
  );

  return entries;
}

/** Every section of the user guide, the help entries and the folder's README left out. */
export function guideSections(): GuideSection[] {
  sections ??= Object.entries(files)
    .map(([key, source]) => [underUser(key), source] as const)
    .filter(([path]) => !path.startsWith("help/") && !/(^|\/)README(\.de)?\.md$/.test(path))
    .flatMap(([path, source]) => parseGuide(path, source));

  return sections;
}

/** A page's help in a language, else in English, else the general entry. */
export function helpEntryOf(page: string, language: Locale): HelpEntry | null {
  const all = helpEntries();

  return all.get(`${page}:${language}`) ?? all.get(`${page}:en`) ?? all.get(`page:${language}`) ?? all.get("page:en") ?? null;
}

/** Where a guide section is on GitHub, for "Open in the guide". */
export function guideAddress(id: string): string {
  return `https://github.com/civauva/Askwerk/blob/main/docs/user/${id}`;
}

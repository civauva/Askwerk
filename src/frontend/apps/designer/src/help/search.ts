// SPDX-License-Identifier: AGPL-3.0-only
// Ask (AWK-128, W72 D): the user guide searched in the browser. No server, no internet, no package: words are
// compared in a simple base form, a title counts more than the text.
import type { Locale } from "@askwerk/schema";
import type { GuideSection } from "./content";

const stopWords: Record<Locale, ReadonlySet<string>> = {
  en: new Set("a an and are as at be by can do does for from how i in is it my of on or the this to what when where which who why with you your".split(" ")),
  de: new Set("am an auf aus bei bin das dem den der des die du ein eine einen einer es für hat ich ihr im in ist kann man mit nach nicht oder sie und von was welche wer wie wo zu zum zur".split(" ")),
};

const endings: Record<Locale, readonly string[]> = {
  en: ["ings", "ing", "ers", "er", "ed", "es", "s"],
  de: ["ungen", "ung", "en", "er", "es", "e", "n", "s"],
};

/** A word's base form: lower case, a common ending cut off, at least three letters left. */
function stem(word: string, language: Locale): string {
  const ending = endings[language].find((each) => word.endsWith(each) && word.length - each.length >= 3);

  return ending === undefined ? word : word.slice(0, -ending.length);
}

/** The base forms of a text's words that carry meaning. */
export function wordsOf(text: string, language: Locale): string[] {
  return text
    .toLocaleLowerCase(language)
    .replace(/[*`_[\]()#>]/g, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1 && !stopWords[language].has(word))
    .map((word) => stem(word, language));
}

/** Whether two base forms are the same word: equal, or one starts the other and both are long enough. */
const same = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)));

/** The sections that answer a question, best first; only the person's language. */
export function searchGuide(sections: readonly GuideSection[], question: string, language: Locale, limit = 6): GuideSection[] {
  const asked = [...new Set(wordsOf(question, language))];

  if (asked.length === 0) {
    return [];
  }

  return sections
    .filter((section) => section.language === language)
    .map((section) => {
      const title = wordsOf(section.title, language);
      const body = wordsOf(`${section.article} ${section.body}`, language);
      const score = asked.reduce((sum, word) => sum + (title.some((each) => same(each, word)) ? 3 : 0) + Math.min(2, body.filter((each) => same(each, word)).length), 0);

      return { section, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ section }) => section);
}

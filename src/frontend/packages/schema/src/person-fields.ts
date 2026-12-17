// SPDX-License-Identifier: Apache-2.0
// Participant fields in surveys (AWK-132, W73): a person's details and the fields from your system (e.g. Vbpk, Mannr)
// in texts ({person:Branrede|Dear donor}), in logic (a condition on "person:Mannr"), as a question's starting answer,
// and in results. The C# twin (Askwerk.Domain.Surveys.PersonFields) reads the same forms.
import type { LogicGroup, SurveyDefinition, TranslatedText } from "./definition";
import type { LogicAnswer, LogicAnswers } from "./logic";

/** A person's field values by key: the built-in details (first_name, …) and the fields from your system as named. */
export type PersonValues = Readonly<Record<string, string>>;

/** The prefix of a condition's question when it tests a person's field. */
export const personPrefix = "person:";

/** The built-in details, in the order the person's page shows them; the same keys as the message placeholders. */
export const personDetailKeys = ["first_name", "last_name", "birthdate", "street", "zip", "city", "external_id", "customer_id"] as const;

/** Whether a condition's question names a person's field. */
export const isPersonField = (question: string): boolean => question.startsWith(personPrefix);

/** The field key of a condition's question ("person:Mannr" → "Mannr"). */
export const personKey = (question: string): string => question.slice(personPrefix.length);

/** A field placeholder in a text: {person:Key} or {person:Key|text when empty}. */
export const personToken = /\{person:([^{}|]+)(?:\|([^{}]*))?\}/g;

/** The placeholder for a field, with the text shown when the person has no value (none when empty). */
export const personPlaceholder = (key: string, fallback?: string): string => `{person:${key}${fallback !== undefined && fallback !== "" ? `|${fallback}` : ""}}`;

/** A text with its field placeholders filled in: the person's value, else the text when empty, else nothing. */
export function fillPerson(text: string, values: PersonValues | undefined): string {
  return text.replace(personToken, (_whole, key: string, fallback: string | undefined) => {
    const value = values?.[key.trim()]?.trim() ?? "";
    return value !== "" ? value : (fallback ?? "");
  });
}

/** The parts of a text: plain runs and field placeholders, for editors that show fields as pills. */
export type PersonTextPart = { readonly text: string } | { readonly key: string; readonly fallback?: string };

export function personTextParts(text: string): PersonTextPart[] {
  const parts: PersonTextPart[] = [];
  let last = 0;

  for (const match of text.matchAll(personToken)) {
    if (match.index > last) {
      parts.push({ text: text.slice(last, match.index) });
    }

    parts.push(match[2] === undefined ? { key: match[1]!.trim() } : { key: match[1]!.trim(), fallback: match[2] });
    last = match.index + match[0].length;
  }

  if (last < text.length) {
    parts.push({ text: text.slice(last) });
  }

  return parts;
}

/** A field value as a logic answer: its text as the option and text, and its number when it is one. */
export function personAnswer(value: string): LogicAnswer | undefined {
  const text = value.trim();

  if (text === "") {
    return undefined;
  }

  const number = /^-?\d+(?:[.,]\d+)?$/.test(text) ? Number(text.replace(",", ".")) : undefined;
  return number === undefined ? { option: text, text } : { option: text, text, number };
}

/** A person's values as logic answers under "person:Key", for route() and the conditions. */
export function personAnswers(values: PersonValues | undefined): LogicAnswers {
  const answers: Record<string, LogicAnswer> = {};

  for (const [key, value] of Object.entries(values ?? {})) {
    const answer = personAnswer(value);

    if (answer !== undefined) {
      answers[personPrefix + key] = answer;
    }
  }

  return answers;
}

const textKeys = (text: TranslatedText | undefined, into: Set<string>) => {
  for (const each of Object.values(text ?? {})) {
    for (const match of each.matchAll(personToken)) {
      into.add(match[1]!.trim());
    }
  }
};

const groupKeys = (group: LogicGroup | undefined, into: Set<string>) =>
  group?.conditions.forEach((condition) => isPersonField(condition.question) && into.add(personKey(condition.question)));

/** Every text of a definition a respondent may read, for fills and checks. */
export function definitionTexts(definition: SurveyDefinition): TranslatedText[] {
  const welcome = definition.welcome;
  const texts: (TranslatedText | undefined)[] = [definition.endPage?.text, welcome?.title, welcome?.text, welcome?.eyebrow, welcome?.quote, welcome?.signature];

  for (const page of definition.pages) {
    texts.push(page.title);

    for (const question of page.questions) {
      texts.push(question.text, question.help, question.notice, question.placeholder, question.scale?.minLabel, question.scale?.maxLabel, question.other?.label);
      question.options?.forEach((option) => texts.push(option.label, option.note));
      question.rows?.forEach((row) => texts.push(row.label));
    }
  }

  return texts.filter((text): text is TranslatedText => text !== undefined);
}

/** The field keys a definition uses: in texts, in conditions and as starting answers. A personal link loads only these. */
export function personFieldsUsed(definition: SurveyDefinition): string[] {
  const keys = new Set<string>();
  definitionTexts(definition).forEach((text) => textKeys(text, keys));

  for (const page of definition.pages) {
    groupKeys(page.showWhen, keys);
    groupKeys(page.after?.when, keys);

    for (const question of page.questions) {
      groupKeys(question.showWhen, keys);

      if (question.startsWith !== undefined && question.startsWith.field.trim() !== "") {
        keys.add(question.startsWith.field.trim());
      }
    }
  }

  return [...keys].sort();
}

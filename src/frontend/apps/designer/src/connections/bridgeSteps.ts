// SPDX-License-Identifier: AGPL-3.0-only
// The bridge's steps on screen (W51, AWK-107): first guesses, the starts, what a step may use, and the diff of versions.
import type { BridgeColumnMap, BridgeFolder, BridgeRecipeKind, BridgeSettings, BridgeStep, BridgeStepKind, BridgeTable } from "@askwerk/app-client";

/** Values of a response, in Askwerk's words (the same the planner accepts). */
export const responseSources = ["response.id", "response.completedAt", "response.language", "response.version", "survey.code", "survey.title", "participant.externalId", "participant.email"] as const;

/** Values of an answer; only steps that run per answer see them. */
export const answerSources = ["answer.variable", "answer.question", "answer.questionText", "answer.value", "answer.label", "answer.text"] as const;

/** The kinds, in the order the "Add step" menu shows them. */
export const stepKinds: readonly BridgeStepKind[] = ["find", "create", "update", "each-answer", "translate", "copy", "file", "sql"];

/** Kinds that need the database. */
export const databaseKinds: readonly BridgeStepKind[] = ["find", "create", "update", "each-answer", "copy", "sql"];

/** Whether a step runs once per answer, so it sees the answer's values. */
export function perAnswer(step: BridgeStep): boolean {
  return step.kind === "each-answer" || (step.kind === "file" && step.rows === "answer") || (step.kind === "sql" && step.per === "answer");
}

/** Kinds whose rows later steps can point to. */
function referable(step: BridgeStep): boolean {
  return step.kind === "find" || step.kind === "create" || step.kind === "copy";
}

/** What a column may take at a step: the response's values, the answer's, earlier steps' results, single questions. */
export type SourceOption = { readonly group: "response" | "fields" | "answer" | "steps" | "questions"; readonly value: string; readonly step?: number; readonly column?: string };

/** `fields`: the names of the fields the survey's people came with (AWK-110), offered as `field:<name>`. */
export function sourceOptions(steps: readonly BridgeStep[], index: number, tables: readonly BridgeTable[], questions: readonly string[], fields: readonly string[] = []): SourceOption[] {
  const step = steps[index];
  const options: SourceOption[] = responseSources.map((value) => ({ group: "response", value }));
  options.push(...fields.map((name) => ({ group: "fields" as const, value: `field:${name}` })));

  if (step !== undefined && perAnswer(step)) {
    options.push(...answerSources.map((value) => ({ group: "answer" as const, value })));
  }

  steps.slice(0, index).forEach((earlier, at) => {
    if (earlier.kind === "find") {
      const table = tables.find((candidate) => candidate.name === earlier.table);
      const columns = table?.columns.map((column) => column.name) ?? (earlier.key ? [earlier.key] : []);
      columns.forEach((column) => options.push({ group: "steps", value: `step:${earlier.name}.${column}`, step: at + 1, column }));
    } else if (earlier.kind === "create" || earlier.kind === "copy") {
      const columns = [...(earlier.key ? [earlier.key] : []), ...(earlier.columns ?? []).map((column) => column.column)];
      columns.forEach((column) => options.push({ group: "steps", value: `step:${earlier.name}.${column}`, step: at + 1, column }));
    } else if (earlier.kind === "translate" && (step === undefined || perAnswer(step) || !(answerSources as readonly string[]).includes(earlier.of ?? ""))) {
      options.push({ group: "steps", value: `step:${earlier.name}`, step: at + 1 });
    } else if (earlier.kind === "sql" && earlier.per !== "answer") {
      options.push({ group: "steps", value: `step:${earlier.name}`, step: at + 1 });
    }
  });

  options.push(...questions.map((code) => ({ group: "questions" as const, value: `question:${code}` })));

  return options;
}

type GuessContext = { readonly answers: boolean; readonly earlier: readonly BridgeStep[]; readonly questions?: readonly string[] };

/** A first guess at where a column's value comes from, by its name; required columns without one stay flagged. */
export function guessSource(column: string, context: GuessContext): string {
  const name = column.toLowerCase();

  // A column named after an earlier step points to its row: person_id, contact_id, head_id.
  for (const step of [...context.earlier].reverse()) {
    const short = step.name.toLowerCase();

    if (referable(step) && (name === `${short}_id` || name === `${short}id` || name === `${short}_nr` || (short === "head" && /head/.test(name)))) {
      return `step:${step.name}.${step.key ?? "id"}`;
    }
  }

  const question = context.questions?.find((code) => code.toLowerCase() === name);

  if (question !== undefined) {
    return `question:${question}`;
  }

  if (/response/.test(name) && /id|nr|no/.test(name)) return "response.id";
  if (/extern|person|donor|customer|kunde|spender|member/.test(name)) return "participant.externalId";
  if (/mail/.test(name)) return "participant.email";
  if (/complet|answered|date|datum|_on$|_at$/.test(name)) return "response.completedAt";
  if (/lang|sprache/.test(name)) return "response.language";
  if (/survey|umfrage/.test(name)) return "survey.code";

  if (context.answers) {
    if (/variable/.test(name)) return "answer.variable";
    if (/question|frage/.test(name)) return /text/.test(name) ? "answer.questionText" : "answer.question";
    if (/free|frei|as_text|comment/.test(name)) return "answer.text";
    if (/label|text/.test(name)) return "answer.label";
    if (/value|wert|answer|antwort|code/.test(name)) return "answer.value";
  }

  return "";
}

/** The columns a step writes when its table is chosen: guessed, generated ones left out. */
export function columnsFor(step: BridgeStep, table: BridgeTable | undefined, earlier: readonly BridgeStep[], questions: readonly string[] = []): BridgeColumnMap[] {
  const context = { answers: perAnswer(step), earlier, questions };

  return (table?.columns ?? [])
    .filter((column) => !column.generated)
    .map((column) => ({ column: column.name, from: guessSource(column.name, context) }))
    .filter((column) => column.from !== "");
}

/** The key the database fills, the first generated column. */
export function generatedKey(table: BridgeTable | undefined): string | null {
  return table?.columns.find((column) => column.generated)?.name ?? null;
}

function pick(tables: readonly BridgeTable[], pattern: RegExp, not?: RegExp): BridgeTable | undefined {
  return tables.find((table) => pattern.test(table.name.toLowerCase()) && (not === undefined || !not.test(table.name.toLowerCase())));
}

/** A step of a kind, with its table chosen and its columns guessed when a table fits. */
function withTable(step: BridgeStep, table: BridgeTable | undefined, earlier: readonly BridgeStep[], questions: readonly string[]): BridgeStep {
  if (table === undefined) {
    return { ...step, table: "", columns: [] };
  }

  const key = step.kind === "each-answer" ? null : generatedKey(table);

  return { ...step, table: table.name, columns: columnsFor(step, table, earlier, questions), ...(step.kind === "find" ? {} : { key }) };
}

/** The look-up of a Find: by the column that looks like a number, else the first text column, ← the External ID. */
function findBy(table: BridgeTable | undefined): BridgeStep {
  const column = table?.columns.find((candidate) => !candidate.generated && /number|nummer|nr|no$|extern|code/.test(candidate.name.toLowerCase())) ?? table?.columns.find((candidate) => !candidate.generated && candidate.type === "text");

  return { kind: "find", name: "person", table: table?.name ?? "", where: column === undefined ? [] : [{ column: column.name, from: "participant.externalId" }], missing: "skip", key: generatedKey(table) ?? table?.columns[0]?.name ?? null, columns: [] };
}

/** The steps a start begins with, its tables picked by their names where they fit. */
export function starter(recipe: Exclude<BridgeRecipeKind, "own">, tables: readonly BridgeTable[], folders: readonly BridgeFolder[], questions: readonly string[] = []): BridgeSettings {
  const steps: BridgeStep[] = [];
  const add = (step: BridgeStep, table?: BridgeTable) => steps.push(step.kind === "find" || step.kind === "file" ? step : withTable(step, table, steps, questions));

  switch (recipe) {
    case "one-table":
      add({ kind: "each-answer", name: "answers" }, pick(tables, /answer|antwort/));
      break;
    case "head-rows":
      add({ kind: "create", name: "head" }, pick(tables, /head|kopf/));
      add({ kind: "each-answer", name: "rows" }, pick(tables, /row|zeile|line|position/));
      break;
    case "crm":
      add(findBy(pick(tables, /person|donor|spender|kunde|customer|member/)));
      add({ kind: "create", name: "contact" }, pick(tables, /contact|kontakt/));
      add({ kind: "create", name: "head" }, pick(tables, /head|kopf/));
      add({ kind: "each-answer", name: "rows", per: "question", others: "text" }, pick(tables, /row|zeile|answer|antwort/, /head|kopf/));
      break;
    case "wide":
      add({ kind: "create", name: "responses" }, pick(tables, /response|antwort|answer|survey/));
      break;
    case "files":
      add({
        kind: "file",
        name: "file",
        folder: folders[0]?.name ?? "",
        format: "csv",
        rows: "answer",
        per: "day",
        fileName: "answers-{date}.csv",
        columns: [
          { column: "response", from: "response.id" },
          { column: "completed", from: "response.completedAt" },
          { column: "person", from: "participant.externalId" },
          { column: "question", from: "answer.question" },
          { column: "value", from: "answer.value" },
          { column: "label", from: "answer.label" },
        ],
      });
      break;
  }

  return { recipe, steps, onChange: "replace" };
}

/** A new step of a kind, added at the end, with a name no other step has. */
export function newStep(kind: BridgeStepKind, steps: readonly BridgeStep[], folders: readonly BridgeFolder[]): BridgeStep {
  const base: Record<BridgeStepKind, string> = { find: "found", create: "created", update: "updated", "each-answer": "rows", translate: "values", copy: "copy", file: "file", sql: "sql" };
  let name = base[kind];

  for (let n = 2; steps.some((step) => step.name === name); n++) {
    name = `${base[kind]}_${n}`;
  }

  switch (kind) {
    case "find":
      return { kind, name, table: "", where: [], missing: "skip", key: null, columns: [] };
    case "translate":
      return { kind, name, of: "answer.label", values: [{ from: "Ja", to: "J" }, { from: "Nein", to: "N" }], otherwise: "keep" };
    case "update":
      return { kind, name, of: [...steps].reverse().find((step) => step.kind === "find")?.name ?? "", columns: [] };
    case "copy":
      return { kind, name, of: [...steps].reverse().find((step) => referable(step))?.name ?? "", table: "", columns: [] };
    case "file":
      return { kind, name, folder: folders[0]?.name ?? "", format: "csv", rows: "response", per: "day", fileName: "answers-{date}.csv", columns: [{ column: "response", from: "response.id" }] };
    case "sql":
      return { kind, name, sql: "", per: "response" };
    default:
      return { kind, name, table: "", columns: [], ...(kind === "each-answer" ? { per: "variable" } : {}) };
  }
}

/** The text of a mapping, line by line, for the diff of two versions. */
export function stepLines(settings: BridgeSettings): string[] {
  const lines = [`on change: ${settings.onChange}`];
  const value = (column: BridgeColumnMap) => (column.from === "fixed" ? `"${column.text ?? ""}"` : column.from);

  settings.steps.forEach((step, index) => {
    const head = `step ${index + 1} · ${step.name} (${step.kind})`;
    lines.push(head);
    const add = (text: string) => lines.push(`${head} · ${text}`);

    if (step.table) add(`table ${step.table}`);
    if (step.of) add(`of ${step.of}`);
    if (step.key) add(`key ${step.key}`);
    if (step.missing) add(`missing: ${step.missing}`);
    if (step.per) add(`per ${step.per}`);
    if (step.others) add(`others: ${step.others}`);
    if (step.folder) add(`folder ${step.folder}`);
    if (step.format) add(`format ${step.format}`);
    if (step.fileName) add(`file ${step.fileName}`);
    if (step.rows) add(`rows per ${step.rows}`);
    if (step.otherwise) add(`otherwise: ${step.otherwise}`);
    if (step.sql) add(`sql ${step.sql}`);
    (step.where ?? []).forEach((column) => add(`where ${column.column} = ${value(column)}`));
    (step.columns ?? []).forEach((column) => add(`${column.column} ← ${value(column)}`));
    (step.values ?? []).forEach((pair) => add(`${pair.from} → ${pair.to}`));
    (step.questions ?? []).forEach((question) => add(`question ${question.question}${question.code ? ` as ${question.code}` : ""}`));
  });

  return lines;
}

export type DiffLine = { readonly kind: "same" | "added" | "removed"; readonly text: string };

/** The changes from one version to the next, line by line (longest common subsequence). */
export function diffLines(before: readonly string[], after: readonly string[]): DiffLine[] {
  const lengths = Array.from({ length: before.length + 1 }, () => new Array<number>(after.length + 1).fill(0));

  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      lengths[i]![j] = before[i] === after[j] ? lengths[i + 1]![j + 1]! + 1 : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!);
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;

  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      lines.push({ kind: "same", text: before[i]! });
      i++;
      j++;
    } else if (j < after.length && (i >= before.length || lengths[i]![j + 1]! > lengths[i + 1]![j]!)) {
      lines.push({ kind: "added", text: after[j]! });
      j++;
    } else {
      lines.push({ kind: "removed", text: before[i]! });
      i++;
    }
  }

  return lines;
}

/** A recipe file, as exported and imported: the steps without the organisation's names. */
export type RecipeFile = { readonly format: "askwerk-bridge-recipe"; readonly version: 1; readonly name: string; readonly settings: BridgeSettings };

export function recipeFile(name: string, settings: BridgeSettings): RecipeFile {
  return { format: "askwerk-bridge-recipe", version: 1, name, settings: { ...settings, recipe: "own" } };
}

/** Reads a recipe file; null when it is not one. */
export function readRecipeFile(text: string): RecipeFile | null {
  try {
    const parsed = JSON.parse(text) as Partial<RecipeFile>;

    return parsed.format === "askwerk-bridge-recipe" && typeof parsed.name === "string" && Array.isArray(parsed.settings?.steps) ? (parsed as RecipeFile) : null;
  } catch {
    return null;
  }
}

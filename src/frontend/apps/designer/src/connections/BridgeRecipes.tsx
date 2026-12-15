// SPDX-License-Identifier: AGPL-3.0-only
import type { BridgeItem, BridgeRecipe, BridgeRecipeKind, BridgeSettings, BridgesClient } from "@askwerk/app-client";
import type { Translate } from "@askwerk/schema";
import { useEffect, useId, useRef, useState } from "react";
import type { BridgeMessageKey } from "./bridgeMessages";
import { readRecipeFile, starter } from "./bridgeSteps";
import { useFailure } from "../shell/failure";

type T = Translate<BridgeMessageKey>;
type Start = Exclude<BridgeRecipeKind, "own">;

const starts: { kind: Start; title: BridgeMessageKey; hint: BridgeMessageKey; tables: string[]; chips: BridgeMessageKey[] }[] = [
  { kind: "one-table", title: "recipeOneTable", hint: "recipeOneTableHint", tables: ["answers"], chips: ["chipSteps1", "chipNoLookups"] },
  { kind: "head-rows", title: "recipeHeadRows", hint: "recipeHeadRowsHint", tables: ["head", "rows"], chips: ["chipSteps2"] },
  { kind: "crm", title: "recipeCrm", hint: "recipeCrmHint", tables: ["person", "contact", "head", "rows"], chips: ["chipSteps4", "chipLookups"] },
  { kind: "wide", title: "recipeWide", hint: "recipeWideHint", tables: ["responses (SAT, SOURCE, …)"], chips: ["chipSteps1", "chipNewQuestions"] },
  { kind: "files", title: "recipeFiles", hint: "recipeFilesHint", tables: ["answers-2026-10-19.csv"], chips: ["chipSteps1"] },
];

/** The start's name, for "Start with …" and the first version's note. */
export function recipeName(t: T, kind: BridgeRecipeKind): string {
  return t(starts.find((start) => start.kind === kind)?.title ?? "recipeOwn");
}

/**
 * Starting from a recipe, never from blank (w48b-recipes): Askwerk's five shapes, or a recipe the organisation saved
 * earlier or imported from a file, for example the one built for this kind of lead system at the last customer.
 */
export function RecipeChooser({
  t,
  client,
  bridge,
  connection,
  questions,
  onStart,
  onCancel,
}: {
  t: T;
  client: BridgesClient;
  bridge: BridgeItem;
  connection: string;
  questions?: readonly string[];
  onStart: (settings: BridgeSettings, note: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const file = useRef<HTMLInputElement | null>(null);
  const [chosen, setChosen] = useState<Start | BridgeRecipe>("one-table");
  const [own, setOwn] = useState<BridgeRecipe[]>([]);
  const [error, setError] = useState<BridgeMessageKey | null>(null);
  const { fail } = useFailure();
  const tables = bridge.connections.find((candidate) => candidate.name === connection)?.tables ?? [];
  const title = t("recipeTitle", { bridge: bridge.name, connection: connection || t("filesOnly") });

  useEffect(() => {
    client.recipes().then(setOwn, () => setOwn([]));
  }, [client]);

  const chosenName = typeof chosen === "string" ? recipeName(t, chosen) : chosen.name;

  const importFile = async (picked: File | undefined) => {
    setError(null);
    const read = picked === undefined ? null : readRecipeFile(await picked.text());

    if (read === null) {
      setError("importInvalid");

      return;
    }

    try {
      const saved = await client.createRecipe(read.name, read.settings);
      setOwn((old) => [saved, ...old]);
      setChosen(saved);
    } catch (caught) {
      // A file the server refuses as a recipe keeps the page's own sentence (W71).
      fail(t("recipeNotImported"), caught, { reasons: { "settings-required": t("importInvalid") } });
    }
  };

  return (
    <section className="fd-card bridge-starts" aria-label={title}>
      <div>
        <h2 className="fd-card__title">{title}</h2>
        <p className="fd-card__meta">{t("recipeText")}</p>
      </div>
      <div className="bridge-recipes" role="radiogroup" aria-label={title}>
        {starts.map((start) => (
          <label key={start.kind} className={chosen === start.kind ? "fd-tile fd-tile--on bridge-recipe" : "fd-tile bridge-recipe"}>
            <input type="radio" name={`${id}-recipe`} className="aw-visually-hidden" checked={chosen === start.kind} onChange={() => setChosen(start.kind)} />
            <b>{t(start.title)}</b>
            <span>{t(start.hint)}</span>
            <span className="bridge-recipe__tables" aria-hidden="true">
              {start.tables.map((table, index) => (
                <span key={table}>
                  {index > 0 && " → "}
                  <code>{table}</code>
                </span>
              ))}
            </span>
            <span className="bridge-recipe__chips" aria-hidden="true">
              {start.chips.map((chip) => (
                <span key={chip} className="bridge-recipe__chip">
                  {t(chip)}
                </span>
              ))}
            </span>
          </label>
        ))}
        <div className={typeof chosen === "object" ? "fd-tile fd-tile--on bridge-recipe bridge-recipe--own" : "fd-tile bridge-recipe bridge-recipe--own"}>
          <b>{t("recipeOwn")}</b>
          <span>{t("recipeOwnHint")}</span>
          <span className="bridge-recipe__tables">
            {own.length === 0 && <span className="connection-muted">{t("recipeOwnNone")}</span>}
            {own.map((recipe) => (
              <label key={recipe.id} className={typeof chosen === "object" && chosen.id === recipe.id ? "bridge-own bridge-own--on" : "bridge-own"}>
                <input type="radio" name={`${id}-recipe`} className="aw-visually-hidden" checked={typeof chosen === "object" && chosen.id === recipe.id} onChange={() => setChosen(recipe)} />
                <code>{recipe.name}</code>
              </label>
            ))}
          </span>
          <span>
            <button type="button" className="designer-button" onClick={() => file.current?.click()}>
              {t("importFile")}
            </button>
            <input
              ref={file}
              type="file"
              accept="application/json,.json"
              className="aw-visually-hidden"
              tabIndex={-1}
              aria-label={t("importFile")}
              onChange={(event) => {
                void importFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </span>
        </div>
      </div>
      {error !== null && (
        <p role="alert" className="designer-error">
          {t(error)}
        </p>
      )}
      <div className="fd-actions">
        <button
          type="button"
          className="designer-button designer-button--primary"
          onClick={() => onStart(typeof chosen === "string" ? starter(chosen, tables, bridge.folders, questions) : chosen.settings, t("noteFromRecipe", { recipe: chosenName }))}
        >
          {t("startWith", { recipe: chosenName })}
        </button>
        <button type="button" className="designer-button" onClick={onCancel}>
          {t("cancel")}
        </button>
      </div>
    </section>
  );
}

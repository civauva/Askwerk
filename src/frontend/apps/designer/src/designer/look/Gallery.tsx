// SPDX-License-Identifier: AGPL-3.0-only
// The gallery in groups (AWK-144): suggestions and the organisation's looks on top, then seven groups by feel; a list on
// the left jumps between them, filters read from the looks cut across, search finds by name, line, group or colour.
// Pointing at a card shows it larger. Picking uses the look at once and keeps the gallery open, with Undo.
import type { SurveyLook as StoredLook } from "@askwerk/app-client";
import { themePresets, type GalleryGroup, type Locale, type ThemePreset, type ThemeTokens } from "@askwerk/schema";
import { Menu, MenuItem } from "@askwerk/ui";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ThemeChoice } from "../api";
import { factsOf, galleryGroups, inGroup, lookFacts, matches, recentLooks, type LookFact } from "./galleryOrder";
import { LookThumb } from "./LookThumb";
import type { LookMessageKey } from "./messages";
import type { LookText } from "./SurveyLook";

const groupKeys: Record<GalleryGroup, readonly [LookMessageKey, LookMessageKey]> = {
  calm: ["groupCalm", "groupCalmLine"],
  bold: ["groupBold", "groupBoldLine"],
  crafted: ["groupCrafted", "groupCraftedLine"],
  playful: ["groupPlayful", "groupPlayfulLine"],
  photos: ["groupPhotos", "groupPhotosLine"],
  dark: ["groupDark", "groupDarkLine"],
  formats: ["groupFormats", "groupFormatsLine"],
};

const factKeys: Record<LookFact, readonly [LookMessageKey, string]> = {
  dark: ["factDark", "◐"],
  photos: ["factPhotos", "▣"],
  moves: ["factMoves", "≈"],
  print: ["factPrint", "⎙"],
  contrast: ["factContrast", "◎"],
  tablets: ["factTablets", "▭"],
};

/** How many looks a group shows before "All …". */
const rowLength = 4;

type View = "home" | "all" | GalleryGroup;

export interface GalleryProps {
  t: LookText;
  locale: Locale;
  stored: StoredLook<ThemeTokens>;
  themes: readonly ThemeChoice[];
  sample: { question: string; choices: string[] };
  /** The gallery's specimen in the runner (AWK-143): pointed at, a look shows on a real survey page, not only as a sketch. */
  previewSrc?: string | undefined;
  onPick: (presetId: string) => void;
  onTheme: (themeId: string | null) => void;
  /** Set right after a pick: puts the look from before back. */
  onUndo?: (() => void) | undefined;
  /** The look just picked, for the line beside Undo. */
  picked?: string | undefined;
}

export function Gallery({ t, locale, stored, themes, sample, previewSrc, onPick, onTheme, onUndo, picked }: GalleryProps) {
  const [view, setView] = useState<View>("home");
  const [query, setQuery] = useState("");
  const [facts, setFacts] = useState<ReadonlySet<LookFact>>(new Set());
  const [peek, setPeek] = useState<{ preset: ThemePreset; rect: DOMRect } | null>(null);
  const peekTimer = useRef<number | undefined>(undefined);
  const sections = useRef<Partial<Record<string, HTMLElement | null>>>({});
  const choices = sample.choices.length > 0 ? sample.choices : ["A", "B", "C"];
  const defaultTheme = themes.find((theme) => theme.isDefault);
  const usedTheme = !stored.own ? (themes.find((theme) => theme.id === stored.themeId) ?? defaultTheme) : undefined;
  const nameOf = (preset: ThemePreset) => preset.name[locale] ?? preset.name.en ?? preset.id;
  const groupNames = (group: GalleryGroup) => [t(groupKeys[group][0]), ...(["en", "de"] as const).map((language) => groupLabels[language][group])];
  const factsById = useMemo(() => new Map(themePresets.map((preset) => [preset.id, factsOf(preset.tokens)])), []);
  const fits = (preset: ThemePreset) => [...facts].every((fact) => factsById.get(preset.id)?.has(fact)) && matches(preset, query, groupNames);
  const searching = query.trim().length > 0 || facts.size > 0;
  const inUseId = stored.own && stored.lookBase?.startsWith("preset:") ? stored.lookBase.slice("preset:".length) : undefined;
  // Fixed while the gallery is open: a pick must not push the cards away from under the mouse.
  const [forSurvey] = useState(() =>
    [...new Set([inUseId, ...recentLooks()].filter((id): id is string => id !== undefined))]
      .map((id) => themePresets.find((preset) => preset.id === id))
      .filter((preset): preset is ThemePreset => preset !== undefined),
  );
  const ownThemes = themes.filter((theme) => theme.tokens !== undefined);

  useEffect(() => () => window.clearTimeout(peekTimer.current), []);

  const toggle = (fact: LookFact) =>
    setFacts((current) => {
      const next = new Set(current);
      if (next.has(fact)) {
        next.delete(fact);
      } else {
        next.add(fact);
      }
      return next;
    });

  const jump = (target: string) => {
    if (view !== "home" || searching) {
      setView("home");
      setQuery("");
      setFacts(new Set());
      window.setTimeout(() => sections.current[target]?.scrollIntoView?.({ block: "start", behavior: "smooth" }), 0);
      return;
    }
    sections.current[target]?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  };

  const pointAt = (preset: ThemePreset, element: HTMLElement) => {
    window.clearTimeout(peekTimer.current);
    peekTimer.current = window.setTimeout(() => setPeek({ preset, rect: element.getBoundingClientRect() }), 450);
  };
  const pointAway = () => {
    window.clearTimeout(peekTimer.current);
    setPeek(null);
  };

  const card = (preset: ThemePreset) => {
    const name = nameOf(preset);
    const inUse = inUseId === preset.id;
    const moves = factsById.get(preset.id)?.has("moves");

    return (
      <li key={preset.id} className={inUse ? "sl-card sl-card--in-use" : "sl-card"}>
        <button
          type="button"
          className="sl-card__button"
          aria-label={preset.new === true ? `${t("useLook", { name })} · ${t("newLook")}` : t("useLook", { name })}
          aria-current={inUse ? "true" : undefined}
          onClick={() => {
            pointAway();
            onPick(preset.id);
          }}
          onPointerEnter={(event) => event.pointerType === "mouse" && pointAt(preset, event.currentTarget)}
          onPointerLeave={pointAway}
          onFocus={pointAway}
        >
          <span className="sl-card__thumb">
            <LookThumb tokens={preset.tokens} question={sample.question} choices={choices} />
            {preset.new === true && <span className="sl-card__ribbon">{t("newLook")}</span>}
          </span>
          <span className="sl-card__body">
            <span>
              <b className="sl-card__name">{name}</b>
              <span className="sl-card__desc">{preset.description?.[locale] ?? preset.description?.en}</span>
            </span>
            {inUse ? <span className="sl-card__badge">{t("inUse")}</span> : moves ? <span className="sl-card__moves">≈ {t("movesBadge")}</span> : null}
          </span>
        </button>
      </li>
    );
  };

  const section = (id: string, title: string, line: string | undefined, looks: readonly ThemePreset[], more?: () => void, children?: ReactNode) => (
    <section key={id} className="sl-section" aria-label={title} ref={(element) => void (sections.current[id] = element)}>
      <div className="sl-section__head">
        <h3>{title}</h3>
        {line !== undefined && <span>{line}</span>}
        {more !== undefined && (
          <button type="button" className="sl-link" onClick={more}>
            {t("showAll", { count: looks.length })}
          </button>
        )}
      </div>
      {children ?? <ul className="sl-grid">{(more !== undefined ? looks.slice(0, rowLength) : looks).map(card)}</ul>}
    </section>
  );

  const groups = galleryGroups.map((group) => [group, inGroup(themePresets, group)] as const);
  let main: ReactNode;
  if (searching) {
    const found = groups.map(([group, looks]) => [group, looks.filter(fits)] as const).filter(([, looks]) => looks.length > 0);
    main =
      found.length === 0 ? (
        <div className="sl-empty">
          <p>{t("noMatch")}</p>
          <button
            type="button"
            className="designer-button sl-small"
            onClick={() => {
              setQuery("");
              setFacts(new Set());
            }}
          >
            {t("clearFilters")}
          </button>
        </div>
      ) : (
        found.map(([group, looks]) => section(group, t(groupKeys[group][0]), undefined, looks))
      );
  } else if (view === "all") {
    main = groups.map(([group, looks]) => section(group, t(groupKeys[group][0]), t(groupKeys[group][1]), looks));
  } else if (view !== "home") {
    const looks = inGroup(themePresets, view);
    main = (
      <>
        <button type="button" className="sl-link sl-back" onClick={() => setView("home")}>
          ‹ {t("galleryHome")}
        </button>
        {section(view, t(groupKeys[view][0]), t(groupKeys[view][1]), looks)}
      </>
    );
  } else {
    main = (
      <>
        {forSurvey.length > 0 && section("survey", t("forSurvey"), t("forSurveyLine"), forSurvey)}
        {ownThemes.length > 0 &&
          section(
            "organisation",
            t("yourOrg"),
            t("yourOrgLine"),
            [],
            undefined,
            <ul className="sl-grid">
              {ownThemes.map((theme) => (
                <li key={theme.id} className={usedTheme?.id === theme.id ? "sl-card sl-card--in-use" : "sl-card"}>
                  <button type="button" className="sl-card__button" aria-label={t("useLook", { name: theme.name })} aria-current={usedTheme?.id === theme.id ? "true" : undefined} onClick={() => onTheme(theme.id)}>
                    <span className="sl-card__thumb">
                      <LookThumb tokens={theme.tokens!} question={sample.question} choices={choices} />
                    </span>
                    <span className="sl-card__body">
                      <span>
                        <b className="sl-card__name">{theme.name}</b>
                        <span className="sl-card__desc">{theme.isDefault ? t("orgDefaultShort") : t("yourOrgLine")}</span>
                      </span>
                      {usedTheme?.id === theme.id && <span className="sl-card__badge">{t("inUse")}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>,
          )}
        {groups.map(([group, looks]) => section(group, t(groupKeys[group][0]), t(groupKeys[group][1]), looks, looks.length > rowLength ? () => setView(group) : undefined))}
      </>
    );
  }

  const railItem = (id: string, label: string, count: number, onClick: () => void, current: boolean) => (
    <li key={id}>
      <button type="button" className="sl-rail__item" aria-current={current ? "true" : undefined} onClick={onClick}>
        <span>{label}</span>
        <i>{count}</i>
      </button>
    </li>
  );

  return (
    <div className="sl-gallery">
      <div className="sl-gallery__head">
        <input className="designer-input sl-search" type="search" value={query} placeholder={t("searchLooks")} aria-label={t("searchLooks")} onChange={(event) => setQuery(event.target.value)} />
        {onUndo !== undefined && picked !== undefined && (
          <span className="sl-picked" role="status">
            {t("pickedLook", { name: picked })}{" "}
            <button type="button" className="sl-link" onClick={onUndo}>
              {t("undoPick")}
            </button>
          </span>
        )}
        <span className="sl-grow" />
        <Menu
          label={t("orgLooks")}
          trigger={(props) => (
            <button type="button" className="designer-button designer-button--quiet" {...props}>
              {usedTheme !== undefined ? t("inUseOrg", { name: usedTheme.name }) : t("orgLooks")} <span aria-hidden="true">▾</span>
            </button>
          )}
        >
          <MenuItem onSelect={() => onTheme(null)}>{t("orgDefault", { name: defaultTheme?.name ?? "Werkstatt" })}</MenuItem>
          {themes.map((theme) => (
            <MenuItem key={theme.id} onSelect={() => onTheme(theme.id)}>
              {theme.name}
            </MenuItem>
          ))}
        </Menu>
      </div>
      <div className="sl-filters" role="group" aria-label={t("onlyLooksThat")}>
        <span className="sl-filters__label" aria-hidden="true">
          {t("onlyLooksThat")}
        </span>
        {lookFacts.map((fact) => (
          <button key={fact} type="button" className="sl-chip" aria-pressed={facts.has(fact)} onClick={() => toggle(fact)}>
            <span aria-hidden="true">{factKeys[fact][1]}</span> {t(factKeys[fact][0])}
          </button>
        ))}
        <span className="sl-grow" />
        <span className="sl-note">{searching ? t("resultsCount", { count: themePresets.filter(fits).length }) : t("shownWith")}</span>
      </div>
      <div className="sl-gallery__body">
        <nav className="sl-rail" aria-label={t("galleryGroups")}>
          {(forSurvey.length > 0 || ownThemes.length > 0) && (
            <ul className="sl-rail__top">
              {forSurvey.length > 0 && railItem("survey", t("forSurvey"), forSurvey.length, () => jump("survey"), false)}
              {ownThemes.length > 0 && railItem("organisation", t("yourOrg"), ownThemes.length, () => jump("organisation"), false)}
            </ul>
          )}
          <p className="sl-rail__cap">{t("galleryHome")}</p>
          <ul>
            {groups.map(([group, looks]) => railItem(group, t(groupKeys[group][0]), looks.length, () => {
              if (view === "home" && !searching) {
                jump(group);
              } else {
                setQuery("");
                setFacts(new Set());
                setView(group);
              }
            }, view === group))}
          </ul>
          <ul className="sl-rail__all">{railItem("all", t("allLooks"), themePresets.length, () => {
            setQuery("");
            setFacts(new Set());
            setView("all");
          }, view === "all")}</ul>
        </nav>
        <div className="sl-gallery__main">{main}</div>
      </div>
      <Peek
        peek={peek}
        name={peek === null ? "" : nameOf(peek.preset)}
        description={peek === null ? "" : (peek.preset.description?.[locale] ?? peek.preset.description?.en ?? "")}
        label={peek === null ? "" : t("previewOf", { name: nameOf(peek.preset) })}
        caption={t("peekCaption")}
        src={previewSrc}
        sample={sample.question}
        choices={choices}
      />
    </div>
  );
}

/** The survey's page with questions, where the preview opens a look (any of these types will do). */
const questionTypes = "single,multiple,rating,nps,yesno,scale,matrix,ranking,text";

/**
 * The look larger, beside the card pointed at: to the right when there is room, else to the left (AWK-144). With the
 * specimen (AWK-143) it is a real survey page in that look, every common question kind, some answered: one preview
 * loads with the gallery and takes each look pointed at, so a look shows at once; until it has loaded, the sketch.
 */
function Peek({ peek, name, description, label, caption, src, sample, choices }: { peek: { preset: ThemePreset; rect: DOMRect } | null; name: string; description: string; label: string; caption: string; src?: string | undefined; sample: string; choices: readonly string[] }) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [ready, setReady] = useState(false);
  const width = 560;
  const height = 480 + 54;
  const tokens = peek?.preset.tokens;

  useEffect(() => {
    const target = frame.current?.contentWindow;

    if (ready && tokens !== undefined && target != null) {
      target.postMessage({ type: "askwerk:look", tokens }, window.location.origin);
      target.postMessage({ type: "askwerk:goto", target: questionTypes }, window.location.origin);
    }
  }, [ready, tokens]);

  const rect = peek?.rect;
  const right = rect === undefined || rect.right + 14 + width < window.innerWidth;
  const left = rect === undefined ? -10_000 : right ? rect.right + 14 : Math.max(8, rect.left - 14 - width);
  const top = rect === undefined ? 0 : Math.min(Math.max(8, rect.top + rect.height / 2 - height / 2), window.innerHeight - height - 8);

  return (
    <div className={peek === null ? "sl-peek sl-peek--away" : "sl-peek"} role={peek === null ? undefined : "img"} aria-label={peek === null ? undefined : label} aria-hidden={peek === null ? true : undefined} style={{ left, top, width, height }}>
      <div className="sl-peek__inner">
        {src !== undefined && <iframe ref={frame} className={ready ? "sl-peek__frame" : "sl-peek__frame sl-peek__frame--loading"} src={src} title={caption} tabIndex={-1} aria-hidden="true" onLoad={() => window.setTimeout(() => setReady(true), 150)} />}
        {(!ready || src === undefined) && tokens !== undefined && <LookThumb tokens={tokens} question={sample} choices={choices} />}
      </div>
      <div className="sl-peek__caption">
        <b>{name}</b>
        <span>{description}</span>
        {src !== undefined && <small>{caption}</small>}
      </div>
    </div>
  );
}

/** The group names in both languages, so a search in either finds them. */
const groupLabels: Record<"en" | "de", Record<GalleryGroup, string>> = {
  en: { calm: "Clear & calm", bold: "Bold & graphic", crafted: "Editorial & crafted", playful: "Playful", photos: "With photos", dark: "Dark & premium", formats: "Special formats" },
  de: { calm: "Klar & ruhig", bold: "Kräftig & grafisch", crafted: "Redaktionell & handgemacht", playful: "Verspielt", photos: "Mit Fotos", dark: "Dunkel & edel", formats: "Besondere Formate" },
};

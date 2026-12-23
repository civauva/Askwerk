// SPDX-License-Identifier: AGPL-3.0-only
import type { KitInfo, KitLink, SurveyLook as StoredLook } from "@askwerk/app-client";
import { checkTheme, contrastRatio, createTranslator, hasMotionChanges, hostedFonts, motionEffectNames, motionEffects, motionPresets, themePresets, type Locale, type MotionEffectName, type MotionEffects, type SurveyDefinition, type ThemeIssue, type ThemeMotion, type ThemeMotionEffects, type ThemeTokens } from "@askwerk/schema";
import { Dialog, DialogActions, Menu, MenuItem, Switch, Tabs, ComboBox } from "@askwerk/ui";
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type MouseEvent, type ReactNode, type Ref, type RefObject } from "react";
import type { ThemeChoice } from "../api";
import { changesBetween, darkAccentFor, darkColoursFor, getAt, presetOf, resetPaths, setAt, shownColours, withAccent, withBackground, type LookPath } from "./lookEditing";
import { Gallery } from "./Gallery";
import { previewUrl } from "../Preview";
import { rememberLook } from "./galleryOrder";
import { LookThumb } from "./LookThumb";
import { lookMessages, type LookMessageKey } from "./messages";
import "./look.css";
import { BarNavigate } from "../../shell/PageBar";
import { Locked } from "../../workspace/Locked";
import { LoadFailed, useFailure } from "../../shell/failure";
import { checkImage, imageAccept, oddBackground, pictureSize, uploadChecked, type UploadProblem } from "../uploads";

export type LookText = (key: LookMessageKey, values?: Record<string, string | number>) => string;

/** What Look needs from the App API (W26). */
export interface LookApi {
  look(surveyId: string): Promise<StoredLook<ThemeTokens>>;
  setLook(surveyId: string, tokens: ThemeTokens, lookBase: string | null): Promise<void>;
  setTheme(surveyId: string, themeId: string | null): Promise<void>;
  listThemes(): Promise<ThemeChoice[]>;
  /** Saves the look for the whole organisation; 403 for roles other than owner and admin. */
  saveTheme(name: string, tokens: ThemeTokens): Promise<string>;
  uploadImage(file: File): Promise<string>;
  assetUrl(assetId: string, width?: number): string;
  /** Askwerk's background pictures by topic (AWK-74); optional so older callers keep working. */
  pictures?(): Promise<{ topics: string[]; items: { id: string; topic: string; title: string }[] }>;
  usePicture?(pictureId: string): Promise<string>;
  pictureThumbnailUrl?(pictureId: string): string;
}

/** A choice's value and its label: a message, or a name shown as it is (a font family, AWK-143). */
type Option = readonly [string, LookMessageKey] | readonly [string, null, string];

const optionText = (t: LookText, option: Option) => (option[1] === null ? option[2] : t(option[1]));
type Field =
  | { readonly kind: "choice"; readonly label: LookMessageKey; readonly path: LookPath; readonly options: readonly Option[]; readonly fallback: string }
  | { readonly kind: "switch"; readonly label: LookMessageKey; readonly path: LookPath; readonly fallback: boolean }
  | { readonly kind: "colour"; readonly label: LookMessageKey; readonly path: LookPath; readonly fallback?: LookPath }
  | { readonly kind: "logo" | "header" | "questions-layout" | "mode" | "dark-colours" | "motion" | "photos" };
type Part = { readonly id: string; readonly label: LookMessageKey; readonly fields: readonly Field[]; readonly goto?: string };
type Area = { readonly id: string; readonly label: LookMessageKey; readonly fields?: readonly Field[]; readonly parts?: readonly Part[]; readonly goto?: string };

// IBM Plex by its kind, as before; the look fonts of AWK-143 by their names, sans first, then serif, display, hand.
const plexNames: Readonly<Record<string, LookMessageKey>> = { "IBM Plex Sans": "fontSans", "IBM Plex Sans Condensed": "fontCondensed", "IBM Plex Serif": "fontSerif", "IBM Plex Mono": "fontMono" };
const kindOrder = ["sans", "serif", "display", "hand", "mono"];
const families: readonly Option[] = [
  ...hostedFonts.filter((font) => plexNames[font.family] !== undefined).map((font): Option => [font.family, plexNames[font.family]!]),
  ...hostedFonts
    .filter((font) => plexNames[font.family] === undefined)
    .sort((one, other) => kindOrder.indexOf(one.kind) - kindOrder.indexOf(other.kind))
    .map((font): Option => [font.family, null, font.family]),
];
// Six steps since W48 (AWK-79); more than three options, so each size is a menu.
const sizes: readonly Option[] = [
  ["xs", "sizeXs"],
  ["s", "sizeS"],
  ["m", "sizeM"],
  ["l", "sizeL"],
  ["xl", "sizeXl"],
  ["xxl", "sizeXxl"],
];
const choice = (label: LookMessageKey, path: LookPath, options: readonly Option[], fallback: string): Field => ({ kind: "choice", label, path, options, fallback });
const toggle = (label: LookMessageKey, path: LookPath, fallback: boolean): Field => ({ kind: "switch", label, path, fallback });
const colour = (label: LookMessageKey, name: string): Field => ({ kind: "colour", label, path: ["colours", name] });

/** The seven areas (W26 B), closed by default; Components holds its parts. */
const areas: readonly Area[] = [
  {
    id: "colours",
    label: "areaColours",
    fields: [
      colour("cAccent", "accent"),
      colour("cOnAccent", "onAccent"),
      colour("cBackground", "background"),
      colour("cSurface", "surface"),
      colour("cText", "text"),
      colour("cMuted", "muted"),
      colour("cLine", "line"),
      { kind: "colour", label: "cError", path: ["components", "messages", "error"] },
      { kind: "mode" },
      { kind: "dark-colours" },
    ],
  },
  {
    id: "type",
    label: "areaType",
    goto: "single,multiple",
    fields: [
      choice("headingFont", ["fonts", "heading", "family"], families, ""),
      toggle("headingCaps", ["fonts", "heading", "uppercase"], false),
      toggle("headingItalic", ["fonts", "heading", "italic"], false),
      toggle("headingLower", ["fonts", "heading", "lowercase"], false),
      toggle("headingShadow", ["finish", "headingShadow"], false),
      choice("bodyFont", ["fonts", "body", "family"], families, ""),
      choice("textSize", ["scale"], sizes, "m"),
    ],
  },
  {
    id: "shape",
    label: "areaShape",
    goto: "single,multiple",
    fields: [
      choice("corners", ["corners"], [["sharp", "cornersSharp"], ["rounded", "cornersRounded"], ["pill", "cornersPill"]], "sharp"),
      choice("density", ["spacing"], [["compact", "spacingCompact"], ["normal", "spacingNormal"], ["airy", "spacingAiry"]], "normal"),
      // Finishing touches (AWK-143).
      choice("outline", ["finish", "outline"], [["thin", "outlineThin"], ["bold", "outlineBold"]], "thin"),
      choice("shadow", ["finish", "shadow"], [["none", "shadowNone"], ["hard", "shadowHard"]], "none"),
      choice("contentAlign", ["finish", "align"], [["start", "alignStart"], ["centre", "alignCentre"]], "start"),
      toggle("frame", ["finish", "frame"], false),
      // AWK-143, batch 2.
      toggle("glow", ["finish", "glow"], false),
      { kind: "colour", label: "gradient", path: ["finish", "gradient"], fallback: ["colours", "accent"] },
      choice("marks", ["finish", "marks"], [["plain", "marksPlain"], ["hand", "marksHand"]], "plain"),
      toggle("tilt", ["finish", "tilt"], false),
      toggle("window", ["finish", "window"], false),
      toggle("strip", ["finish", "strip"], false),
    ],
  },
  {
    id: "header",
    label: "areaHeader",
    goto: "welcome",
    fields: [
      choice("layout", ["layout"], [["card", "layoutCard"], ["header-image", "layoutHeaderImage"], ["split-image", "layoutSplit"], ["minimal", "layoutMinimal"]], "card"),
      choice("pattern", ["decoration", "pattern"], [["none", "patternNone"], ["confetti", "patternConfetti"], ["dots", "patternDots"], ["grid", "patternGrid"], ["waves", "patternWaves"], ["hills", "patternHills"], ["stripes", "patternStripes"], ["mountains", "patternMountains"], ["ruled", "patternRuled"], ["floor", "patternFloor"], ["clouds", "patternClouds"], ["sunset", "patternSunset"], ["shapes", "patternShapes"], ["cork", "patternCork"]], "none"),
      toggle("headerBar", ["pages", "header", "show"], true),
      toggle("band", ["finish", "band"], false),
      toggle("orgName", ["pages", "header", "organisation"], true),
      choice("logoSize", ["pages", "header", "logoSize"], sizes, "m"),
      { kind: "logo" },
      { kind: "header" },
    ],
  },
  {
    // AWK-143: the look's photos and what they do; every setting works with any picture.
    id: "photo",
    label: "areaPhoto",
    goto: "single,multiple,rating",
    fields: [
      { kind: "photos" },
      choice("photoMotion", ["photo", "motion"], [["none", "pmNone"], ["drift", "pmDrift"], ["zoom", "pmZoom"], ["parallax", "pmParallax"]], "none"),
      choice("photoSpeed", ["photo", "speed"], [["slow", "speedSlow"], ["normal", "speedNormal"]], "slow"),
      choice("photoEffect", ["photo", "effect"], [["none", "peNone"], ["darken", "peDarken"], ["duotone", "peDuotone"]], "none"),
      toggle("photoGrain", ["photo", "grain"], false),
      toggle("photoLeak", ["photo", "leak"], false),
      choice("photoFrame", ["photo", "frame"], [["none", "pfNone"], ["widescreen", "pfWidescreen"], ["masthead", "pfMasthead"], ["prints", "pfPrints"]], "none"),
      toggle("photoLetters", ["photo", "letters"], false),
      toggle("photoScore", ["photo", "score"], false),
      choice("photoTiles", ["photo", "tiles"], [["colour", "ptColour"], ["grey", "ptGrey"]], "colour"),
      toggle("tape", ["finish", "tape"], false),
    ],
  },
  {
    id: "components",
    label: "areaComponents",
    parts: [
      {
        id: "question",
        label: "partQuestion",
        goto: "single,multiple,rating",
        fields: [
          choice("size", ["components", "question", "size"], sizes, "m"),
          choice("font", ["components", "question", "font"], [["heading", "fontHeading"], ["body", "fontBody"]], "body"),
          choice("qCase", ["components", "question", "case"], [["normal", "caseNormal"], ["spaced", "caseSpaced"], ["upper", "caseUpper"]], "normal"),
          toggle("numbered", ["components", "question", "numbered"], false),
          choice("numbers", ["components", "question", "numbers"], [["badge", "numbersBadge"], ["margin", "numbersMargin"], ["squares", "numbersSquares"], ["prompt", "numbersPrompt"]], "badge"),
          choice("qLayout", ["components", "question", "layout"], [["stacked", "qStacked"], ["side", "qSide"]], "stacked"),
        ],
      },
      {
        id: "choices",
        label: "partChoices",
        goto: "single,multiple",
        fields: [
          choice("style", ["controls"], [["boxes", "styleBoxes"], ["pills", "stylePills"], ["underline", "styleUnderline"], ["tiles", "styleTiles"], ["lines", "styleLines"], ["words", "styleWords"], ["film", "styleFilm"]], "boxes"),
          choice("columns", ["components", "choices", "columns"], [["one", "columnsOne"], ["two", "columnsTwo"], ["auto", "columnsAuto"]], "one"),
          choice("selected", ["components", "choices", "selected"], [["accent", "selAccent"], ["text", "selText"], ["fill", "selFill"]], "text"),
          choice("marker", ["components", "choices", "marker"], [["round", "markerRound"], ["check", "markerCheck"], ["none", "markerNone"], ["brackets", "markerBrackets"], ["symbol", "markerSymbol"]], "round"),
          toggle("markerEnd", ["components", "choices", "markerEnd"], false),
          choice("answerColours", ["components", "choices", "colours"], [["plain", "coloursPlain"], ["palette", "coloursPalette"]], "plain"),
          { kind: "colour", label: "chosenColour", path: ["components", "choices", "accent"], fallback: ["colours", "accent"] },
          choice("other", ["components", "choices", "other"], [["inside", "otherInside"], ["below", "otherBelow"]], "inside"),
          choice("keys", ["components", "choices", "keys"], [["plain", "keysPlain"], ["badge", "keysBadge"], ["letters", "keysLetters"], ["small-letters", "keysSmall"]], "plain"),
        ],
      },
      {
        id: "buttons",
        label: "partButtons",
        goto: "single,multiple,rating",
        fields: [
          choice("style", ["buttons"], [["filled", "bFilled"], ["outline", "bOutline"], ["soft", "bSoft"], ["ink", "bInk"], ["link", "bLink"]], "filled"),
          choice("buttonShape", ["finish", "button"], [["normal", "shapeNormal"], ["circle", "shapeCircle"]], "normal"),
          choice("width", ["components", "buttons", "width"], [["auto", "wAuto"], ["wide", "wWide"], ["full", "wFull"]], "auto"),
          choice("align", ["components", "buttons", "align"], [["split", "aSplit"], ["end", "aEnd"], ["centre", "aCentre"]], "split"),
        ],
      },
      { id: "fields", label: "partFields", goto: "short-text,long-text,number", fields: [choice("style", ["components", "textFields", "style"], [["boxes", "fBoxes"], ["underline", "fUnderline"], ["filled", "fFilled"]], "boxes")] },
      {
        id: "rating",
        label: "partRating",
        goto: "rating,nps,slider",
        fields: [
          choice("ratingSize", ["components", "rating", "size"], sizes, "m"),
          choice("ratingSelected", ["components", "rating", "selected"], [["accent", "selAccent"], ["text", "selText"], ["fill", "selFill"]], "fill"),
          choice("ratingStyle", ["components", "rating", "style"], [["boxes", "rsBoxes"], ["line", "rsLine"], ["segments", "rsSegments"], ["beads", "rsBeads"], ["circles", "rsCircles"], ["plain", "rsPlain"]], "boxes"),
          choice("scaleColours", ["components", "rating", "colours"], [["plain", "coloursPlain"], ["rainbow", "coloursRainbow"]], "plain"),
          { kind: "colour", label: "chosenColour", path: ["components", "rating", "accent"], fallback: ["colours", "accent"] },
          choice("sliderTrack", ["components", "slider", "track"], [["thin", "trackThin"], ["thick", "trackThick"]], "thin"),
          choice("sliderThumb", ["components", "slider", "thumb"], [["round", "thumbRound"], ["square", "thumbSquare"]], "round"),
        ],
      },
      { id: "matrix", label: "partMatrix", goto: "matrix", fields: [toggle("stripes", ["components", "matrix", "stripes"], false), choice("columnHeads", ["components", "matrix", "header"], [["plain", "headPlain"], ["tinted", "headTinted"]], "plain")] },
      {
        id: "progress",
        label: "partProgress",
        goto: "single,multiple,rating",
        fields: [
          choice("style", ["progress"], [["ruler", "pRuler"], ["bar", "pBar"], ["steps", "pSteps"], ["text", "pText"], ["none", "pNone"]], "ruler"),
          toggle("progressLabel", ["components", "progress", "label"], true),
          choice("position", ["components", "progress", "position"], [["top", "posTop"], ["bottom", "posBottom"]], "top"),
        ],
      },
      { id: "text-block", label: "partTextBlock", goto: "text-block", fields: [choice("style", ["components", "textBlock", "style"], [["plain", "tbPlain"], ["tinted", "tbTinted"]], "plain")] },
      { id: "messages", label: "partMessages", fields: [choice("style", ["components", "messages", "style"], [["box", "mBox"], ["bar", "mBar"]], "box")] },
    ],
  },
  {
    id: "pages",
    label: "areaPages",
    fields: [
      // W55, W56 (AWK-87): how the welcome page is built, and how much moves.
      choice("welcomeStyle", ["pages", "welcome", "style"], [["card", "wsCard"], ["split", "wsSplit"], ["cover", "wsCover"], ["ticket", "wsTicket"], ["letter", "wsLetter"]], "card"),
      choice("welcomeLayout", ["pages", "welcome", "layout"], [["left", "plLeft"], ["centre", "plCentre"], ["band", "plBand"]], "left"),
      { kind: "questions-layout" },
      // AWK-143: the questions as a chat, one at a time (Conversation).
      choice("questionFlow", ["pages", "questions", "flow"], [["pages", "flowPages"], ["conversation", "flowConversation"]], "pages"),
      choice("column", ["pages", "questions", "width"], [["narrow", "widthNarrow"], ["normal", "widthNormal"], ["wide", "widthWide"]], "normal"),
      choice("pageTitleSize", ["pages", "questions", "titleSize"], [["m", "sizeM"], ["l", "sizeL"], ["xl", "sizeXl"], ["xxl", "sizeXxl"]], "m"),
      toggle("cards", ["pages", "questions", "cards"], false),
      choice("panel", ["pages", "questions", "panel"], [["solid", "panelSolid"], ["frosted", "panelFrosted"], ["sheet", "panelSheet"]], "solid"),
      choice("titlePlace", ["pages", "title"], [["panel", "titlePanel"], ["over-picture", "titleOver"]], "panel"),
      choice("endLayout", ["pages", "end", "layout"], [["left", "plLeft"], ["centre", "plCentre"], ["band", "plBand"]], "left"),
      // W58 (AWK-94): the preset, and its single effects under "Adjust effects".
      { kind: "motion" },
    ],
  },
  {
    id: "mail-pdf",
    label: "areaMailPdf",
    fields: [
      choice("emailHeader", ["email", "header"], [["logo", "eLogo"], ["band", "eBand"], ["plain", "ePlain"]], "logo"),
      choice("pdfHeader", ["pdf", "header"], [["full", "pdfFull"], ["plain", "pdfPlain"]], "full"),
      toggle("pdfNumbered", ["pdf", "numbered"], true),
    ],
  },
];

const pathsOf = (fields: readonly Field[]): LookPath[] =>
  fields.flatMap((field) =>
    "path" in field ? [field.path] : field.kind === "logo" ? [["logo"]] : field.kind === "mode" ? [["mode"]] : field.kind === "dark-colours" ? [["darkColours"]] : field.kind === "motion" ? [["motion"], ["motionEffects"]] : field.kind === "photos" ? [["headerImage"], ["photo", "pictures"]] : [],
  );
const areaPaths = (area: Area): LookPath[] => [...pathsOf(area.fields ?? []), ...(area.parts ?? []).flatMap((part) => pathsOf(part.fields))];

export type SurveyLookProps = {
  api: LookApi;
  surveyId: string;
  locale: Locale;
  definition: SurveyDefinition;
  language: string;
  onLayout: (layout: "classic" | "one-at-a-time") => void;
  onHeaderImage: (asset: string | null) => void;
  onHeaderAlt: (language: string, value: string) => void;
  /** Play (W58): runs one motion effect in the preview. */
  onPlay?: (effect: MotionEffectName) => void;
  /** The one Preview panel, docked beside the settings; Look sends the look being edited to its frame (W26). */
  renderPreview: (frame: RefObject<HTMLIFrameElement | null>, onFrameLoad: () => void, saves: number, mode?: { value: "edit" | "try"; onChange: (mode: "edit" | "try") => void }) => ReactNode;
  /** An archived survey (AWK-95): the look shows, nothing in it changes. */
  readOnly?: boolean;
  /** Whether the last change to the look is not saved (the checks refused it, or the save failed), for the survey's bar. */
  onUnsaved?: (unsaved: boolean) => void;
};

/**
 * Where the look started (W26): a preset, one of the organisation's themes, or what the survey followed before it had
 * a look of its own. "known" is false for an older look that did not record it: there is nothing to go back to.
 */
type LookBase = { tokens: ThemeTokens; name: string; lookBase: string | null; known: boolean };

/** The look's base, from where it started and the organisation's themes. */
function baseOf(look: StoredLook<ThemeTokens>, themes: readonly ThemeChoice[], locale: Locale, t: LookText): LookBase {
  const preset = presetOf(look.lookBase);

  if (preset !== undefined) {
    return { tokens: preset.tokens, name: preset.name[locale] ?? preset.name.en ?? preset.id, lookBase: look.lookBase ?? null, known: true };
  }

  const defaultTheme = themes.find((theme) => theme.isDefault);

  // Not its own yet: it shows what it follows, its theme, the organisation's default or Askwerk's; edits start there.
  if (!look.own) {
    const followed = themes.find((theme) => theme.id === look.themeId) ?? (look.themeId === null ? defaultTheme : undefined);
    const werkstatt = themePresets[0]!;

    return followed !== undefined
      ? { tokens: look.tokens, name: followed.name, lookBase: `theme:${followed.id}`, known: true }
      : { tokens: look.tokens, name: werkstatt.name[locale] ?? werkstatt.name.en ?? werkstatt.id, lookBase: `preset:${werkstatt.id}`, known: true };
  }

  const themeId = look.lookBase?.startsWith("theme:") ? look.lookBase.slice("theme:".length) : null;
  const theme = themes.find((each) => each.id === themeId);

  return theme?.tokens !== undefined
    ? { tokens: theme.tokens, name: theme.name, lookBase: look.lookBase ?? null, known: true }
    : { tokens: look.tokens, name: theme?.name ?? t("ownLook"), lookBase: look.lookBase ?? null, known: false };
}

/**
 * Create → Look (W26, W33): the survey's look definition. It opens on the editor with the survey's look, beside the one
 * Preview at full height; the gallery opens on demand. Changes save at once, as the survey's own look.
 */
export function SurveyLook({ api, surveyId, locale, definition, language, onLayout, onHeaderImage, onHeaderAlt, onPlay, renderPreview, readOnly = false, onUnsaved }: SurveyLookProps) {
  const t: LookText = useMemo(() => createTranslator(lookMessages, locale), [locale]);
  const [stored, setStored] = useState<StoredLook<ThemeTokens> | null>(null);
  const [tokens, setTokens] = useState<ThemeTokens | null>(null);
  const [base, setBase] = useState<LookBase | null>(null);
  const [dirty, setDirty] = useState(0);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [undo, setUndo] = useState<{ tokens: ThemeTokens; base: LookBase; stored: StoredLook<ThemeTokens>; name: string } | null>(null);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "invalid" | "failed">("idle");
  const [saves, setSaves] = useState(0);
  const [themes, setThemes] = useState<readonly ThemeChoice[]>([]);
  const [loadError, setLoadError] = useState<unknown>(null);
  const { fail, done } = useFailure();
  const frame = useRef<HTMLIFrameElement | null>(null);

  // The look and the organisation's themes together: where the look started may be one of them.
  const load = () =>
    Promise.all([api.look(surveyId), api.listThemes().catch(() => [] as ThemeChoice[])]).then(([look, list]) => {
      setThemes(list);
      setStored(look);
      setTokens(look.tokens);
      setBase(baseOf(look, list, locale, t));
      setLoadError(null);
    }, (error: unknown) => setLoadError(error ?? new Error("look")));

  useEffect(() => {
    onUnsaved?.(status === "invalid" || status === "failed");
    // Tells the bar only when the save state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // Leaving the theme leaves its unsaved change behind: the bar speaks of the survey again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => onUnsaved?.(false), []);

  useEffect(() => {
    void load();
    // Loads once per survey; load reads the latest state when called.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, surveyId]);

  // The look being edited goes to the preview at once; the server keeps it a moment later.
  const post = (message: object) => frame.current?.contentWindow?.postMessage(message, window.location.origin);
  // The survey's own header picture goes with the look (AWK-100), so an upload or removal shows at once.
  const lookMessage = () => ({ type: "askwerk:look", tokens, headerImage: definition.headerImage ?? null });

  useEffect(() => {
    if (tokens !== null) {
      post(lookMessage());
    }
    // lookMessage reads tokens and the header picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokens, definition.headerImage]);

  // The preview says when it has loaded its survey; it then gets the look being edited (W26), and becomes a map of its
  // parts: a click on one opens its settings here (W44 A, AWK-69).
  const [picked, setPicked] = useState<Picked | null>(null);
  // Edit or Try (W46 A, AWK-72): a click in the preview opens a part's settings, or the preview is the survey.
  const [mode, setMode] = useState<"edit" | "try">("edit");
  const picking = !readOnly && mode === "edit";
  const pickLabels = useMemo(() => {
    const labels: Record<string, string> = {};

    labels["background"] = t("clickToEdit", { part: t("backgroundLabel") });

    for (const area of areas) {
      labels[area.id] = t("clickToEdit", { part: t(area.label) });

      for (const part of area.parts ?? []) {
        labels[`${area.id}/${part.id}`] = t("clickToEdit", { part: t(part.label) });
      }
    }

    return labels;
  }, [t]);

  // Switching between Edit and Try tells the preview at once.
  useEffect(() => {
    post(picking ? { type: "askwerk:pick-mode", labels: pickLabels } : { type: "askwerk:pick-mode", off: true });
    // post reads the frame when called.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picking, pickLabels]);

  useEffect(() => {
    const received = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) {
        return;
      }

      const data = event.data as { type?: string; area?: string; part?: string } | null;

      if (data?.type === "askwerk:preview-ready" && tokens !== null) {
        post(lookMessage());

        // In Try nothing is picked from the preview.
        if (picking) {
          post({ type: "askwerk:pick-mode", labels: pickLabels });
        }
      } else if (data?.type === "askwerk:pick" && typeof data.area === "string") {
        setPicked({ area: data.area, ...(typeof data.part === "string" ? { part: data.part } : {}), at: Date.now() });
      }
    };
    window.addEventListener("message", received);

    return () => window.removeEventListener("message", received);
  });

  useEffect(() => {
    if (dirty === 0 || tokens === null) {
      return undefined;
    }

    if (checkTheme(tokens).some((issue) => issue.severity === "error")) {
      setStatus("invalid");
      return undefined;
    }

    setStatus("saving");
    const timer = setTimeout(() => {
      api.setLook(surveyId, tokens, base?.lookBase ?? null).then(
        () => {
          setStatus("saved");
          setSaves((count) => count + 1);
          setStored((current) => (current === null ? current : { ...current, own: true, tokens }));
        },
        (error: unknown) => {
          // The note beside the checks stays; the toast says why (W71).
          setStatus("failed");
          fail(t("themeNotSaved"), error);
        },
      );
    }, 500);

    return () => clearTimeout(timer);
    // Saves on edits only; base and api stay the same while editing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty]);

  if (tokens === null || stored === null || base === null) {
    return loadError !== null && stored === null ? (
      <main className="sl" aria-label={t("look")}>
        <LoadFailed title={t("themeNotLoaded")} caught={loadError} locale={locale} />
      </main>
    ) : (
      <main className="sl" aria-label={t("look")} aria-busy="true" />
    );
  }

  const change = (next: ThemeTokens) => {
    setTokens(next);
    setDirty((count) => count + 1);
  };

  // Picking uses the look at once and keeps the gallery open, so people can try several; Undo puts the one before back (AWK-144).
  const pick = (presetId: string) => {
    const preset = themePresets.find((each) => each.id === presetId)!;
    const name = preset.name[locale] ?? preset.id;
    if (tokens !== null && base !== null && stored !== null) {
      setUndo({ tokens, base, stored, name });
    }
    setBase({ tokens: preset.tokens, name, lookBase: `preset:${preset.id}`, known: true });
    setTokens(preset.tokens);
    setStored((current) => (current === null ? current : { ...current, own: true, lookBase: `preset:${preset.id}`, tokens: preset.tokens }));
    setDirty((count) => count + 1);
    rememberLook(preset.id);
  };

  const undoPick = () => {
    if (undo === null) {
      return;
    }
    setBase(undo.base);
    setTokens(undo.tokens);
    setStored(undo.stored);
    setDirty((count) => count + 1);
    setUndo(null);
  };

  const pickTheme = (themeId: string | null) => {
    void api.setTheme(surveyId, themeId).then(
      () => {
        setSaves((count) => count + 1);
        void load();
        setGalleryOpen(false);
      },
      (error: unknown) => fail(t("themeNotSaved"), error),
    );
  };

  const sample = firstChoiceQuestion(definition, language) ?? { question: t("look"), choices: [] };
  const preview = renderPreview(frame, () => post(lookMessage()), saves, readOnly ? undefined : { value: mode, onChange: setMode });
  const defaultTheme = themes.find((theme) => theme.isDefault);
  // The theme a kit or a survey made from one follows: its own, else the organisation's default (W49c).
  const followed = themes.find((theme) => theme.id === stored.themeId) ?? defaultTheme;
  const gallery = galleryOpen && (
    <Dialog
      title={t("chooseFromGallery")}
      onClose={() => {
        setGalleryOpen(false);
        setUndo(null);
      }}
      className="sl-gallery-dialog"
      closeLabel={t("close")}
    >
      <Gallery t={t} locale={locale} stored={stored} themes={themes} sample={sample} previewSrc={`${previewUrl("specimen")}&specimen&lang=${locale}`} onPick={pick} onTheme={pickTheme} onUndo={undo !== null ? undoPick : undefined} picked={undo?.name} />
    </Dialog>
  );

  // A kit has no look of its own (W49c, AWK-82): it picks one of the organisation's themes, and its surveys follow it.
  if (stored.kit != null) {
    return (
      <main className="sl sl--editor" aria-label={t("look")}>
        <Locked locked={readOnly}>
          <KitSide t={t} kit={stored.kit} themes={themes} chosen={followed} onTheme={(themeId) => pickTheme(themeId)} />
        </Locked>
        {preview}
      </main>
    );
  }

  // A survey made from a kit follows the kit's theme until it gets its own (W49c).
  if (stored.madeFromKit != null && !stored.own) {
    return (
      <main className="sl sl--editor" aria-label={t("look")}>
        {gallery}
        <Locked locked={readOnly}>
        <FollowSide
          t={t}
          locale={locale}
          kit={stored.madeFromKit}
          theme={followed}
          tokens={tokens}
          onOwn={() =>
            void api.setLook(surveyId, tokens, followed === undefined ? null : `theme:${followed.id}`).then(
              () => {
                setSaves((count) => count + 1);
                void load();
              },
              (error: unknown) => fail(t("themeNotSaved"), error),
            )
          }
          onChoose={() => setGalleryOpen(true)}
        />
        </Locked>
        {preview}
      </main>
    );
  }

  return (
    <PlayEffect.Provider value={onPlay}>
    <main className="sl sl--editor" aria-label={t("look")}>
      {gallery}
      <Locked locked={readOnly}>
      <LookSide
        t={t}
        tokens={tokens}
        base={base}
        definition={definition}
        language={language}
        api={api}
        onChange={change}
        onLayout={onLayout}
        onHeaderImage={onHeaderImage}
        onHeaderAlt={onHeaderAlt}
        onGoto={(target) => post({ type: "askwerk:goto", target })}
        picked={picked}
        status={status}
        onGallery={() => setGalleryOpen(true)}
        onSaveForOrg={(name) =>
          api.saveTheme(name, tokens).then(
            () => {
              done(t("savedForOrg", { name }));
              api.listThemes().then(setThemes, () => undefined);
            },
            (error: unknown) => fail(t("orgThemeNotSaved"), error, { reasons: { "role-not-allowed": t("notAllowed") } }),
          )
        }
      />
      </Locked>
      {preview}
    </main>
    </PlayEffect.Provider>
  );
}

/** Sets a ref given to a component, whichever kind it is. */
function setRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === "function") {
    ref(value);
  } else if (ref !== null && ref !== undefined) {
    (ref as { current: T | null }).current = value;
  }
}

/** A link inside the app: the shell opens it in place, outside the shell (tests) it is an ordinary link. */
function AppLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  const navigate = useContext(BarNavigate);
  const open = (event: MouseEvent) => {
    if (navigate !== null) {
      event.preventDefault();
      navigate(to);
    }
  };

  return (
    <a href={to} className={className} onClick={open}>
      {children}
    </a>
  );
}

/** The two halves of a theme's chip dot (W49c): its accent and its text colour. */
const swatchOf = (tokens: ThemeTokens) => `linear-gradient(135deg, ${tokens.colours.accent} 0 50%, ${tokens.colours.text} 50%)`;

/**
 * A kit's Theme (W49c, AWK-82): no colours or fonts, the kit picks one of the organisation's themes. Surveys made from
 * it use that theme and follow its changes; the theme itself is changed in Themes.
 */
function KitSide({ t, kit, themes, chosen, onTheme }: { t: LookText; kit: KitInfo; themes: readonly ThemeChoice[]; chosen: ThemeChoice | undefined; onTheme: (themeId: string) => void }) {
  const id = useId();

  return (
    <aside className="sl-side sl-kit" aria-label={t("areas")}>
      <div className="sl-kit__body">
        <p className="sl-crumbs">
          <span>{t("surveyKits")}</span>
          <span aria-hidden="true"> › </span>
          <span>{kit.name}</span>
          <span aria-hidden="true"> › </span>
          <b>{t("look")}</b>
        </p>
        <span className="sl-lbl" id={`${id}-theme`}>
          {t("themeLabel")}
        </span>
        <ComboBox
          labelledBy={`${id}-theme`}
          options={themes.map((theme) => ({ value: theme.id, label: theme.name }))}
          value={chosen?.id ?? null}
          onChange={onTheme}
          texts={{ choose: t("themeLabel"), search: t("themeLabel"), results: (shown) => String(shown), noResults: "" }}
        />
        <p className="sl-kit__note">
          {t("kitNote")} <b>{kit.surveysMade === 1 ? t("kitSurveysOne") : t("kitSurveysMany", { count: kit.surveysMade })}</b> {kit.surveysMade === 1 ? t("kitUsesNow") : t("kitUseNow")}
        </p>
        {chosen !== undefined && (
          <AppLink className="designer-button sl-small sl-kit__edit" to={`/look?theme=${chosen.id}`}>
            {t("editInThemes", { name: chosen.name })}
          </AppLink>
        )}
      </div>
    </aside>
  );
}

/**
 * The Theme of a survey made from a kit (W49c): it follows the kit's theme, so changes to the theme reach it. It can
 * take that theme as its own look, or choose another one.
 */
function FollowSide({
  t,
  locale,
  kit,
  theme,
  tokens,
  onOwn,
  onChoose,
}: {
  t: LookText;
  locale: Locale;
  kit: KitLink;
  theme: ThemeChoice | undefined;
  tokens: ThemeTokens;
  onOwn: () => void;
  onChoose: () => void;
}) {
  const name = theme?.name ?? "Werkstatt";
  const kitName = kit.names?.[locale] ?? kit.name;

  return (
    <aside className="sl-side sl-kit" aria-label={t("areas")}>
      <div className="sl-kit__body">
        <div className="sl-side__current" data-help="survey-look-current">
          <span className="sl-swatch" aria-hidden="true" style={{ background: swatchOf(tokens) }} />
          <div className="sl-side__name">
            <b>{name}</b>
            <span className="sl-side__changed">
              {t("fromKit")} <AppLink to="/templates">{kitName}</AppLink> · {t("followsChanges", { name })}
            </span>
          </div>
        </div>
        <p className="sl-kit__note">{t("followNote", { name })}</p>
        <div className="sl-side__actions">
          <button type="button" className="designer-button sl-small" onClick={onOwn}>
            {t("makeOwn")}
          </button>
          <button type="button" className="designer-button sl-small" onClick={onChoose}>
            {t("chooseAnother")}
          </button>
        </div>
      </div>
    </aside>
  );
}

/** The survey's first question with options, in the editing language, to show the looks with. */
function firstChoiceQuestion(definition: SurveyDefinition, language: string): { question: string; choices: string[] } | undefined {
  const text = (value: Record<string, string> | undefined) => value?.[language] || value?.[definition.defaultLanguage] || "";
  const question = definition.pages.flatMap((page) => page.questions).find((each) => (each.type === "single" || each.type === "multiple") && (each.options?.length ?? 0) > 0);

  return question === undefined ? undefined : { question: text(question.text), choices: (question.options ?? []).map((option) => text(option.label)) };
}


/** A part chosen in the preview (W44 A): its area, its part inside Components, and when, so the same part opens again. */
type Picked = { area: string; part?: string; at: number };

type SideProps = {
  picked?: Picked | null;
  t: LookText;
  tokens: ThemeTokens;
  base: LookBase;
  definition: SurveyDefinition;
  language: string;
  api: LookApi;
  status: "idle" | "saving" | "saved" | "invalid" | "failed";
  onChange: (tokens: ThemeTokens) => void;
  onLayout: (layout: "classic" | "one-at-a-time") => void;
  onHeaderImage: (asset: string | null) => void;
  onHeaderAlt: (language: string, value: string) => void;
  onGoto: (target: string) => void;
  onGallery: () => void;
  onSaveForOrg: (name: string) => Promise<void>;
};

type LookTab = "style" | "parts" | "pages" | "mail";

/** The areas each tab holds (W33): Style is drawn on its own; the rest are folded areas, every colour under Parts. */
const tabAreas: Record<Exclude<LookTab, "style">, readonly string[]> = { parts: ["colours", "type", "shape", "components"], pages: ["header", "photo", "pages"], mail: ["mail-pdf"] };

/**
 * The look's settings beside the preview (W33): what the look is and where it came from, the gallery and the rare
 * actions, then four tabs. Style holds the choices most people make, as tiles; the other tabs hold every detail.
 */
function LookSide({ t, tokens, base, definition, language, api, status, onChange, onLayout, onHeaderImage, onHeaderAlt, onGoto, onGallery, onSaveForOrg, picked = null }: SideProps) {
  const [tab, setTab] = useState<LookTab>("style");
  const [open, setOpen] = useState<string | null>(null);
  const [openPart, setOpenPart] = useState<string | null>(null);
  const areasBox = useRef<HTMLDivElement>(null);

  // A part chosen in the preview (W44 A): its tab, its area and part open, and it scrolls into view with a short flash.
  useEffect(() => {
    if (picked === null) {
      return;
    }

    // The page behind the survey: Style's Background, with the picture panel open (AWK-74).
    if (picked.area === "background") {
      setTab("style");

      return;
    }

    const holder = (Object.entries(tabAreas) as [Exclude<LookTab, "style">, readonly string[]][]).find(([, ids]) => ids.includes(picked.area));

    if (holder === undefined) {
      return;
    }

    setTab(holder[0]);
    setOpen(picked.area === "mail-pdf" ? null : picked.area);
    setOpenPart(picked.part ?? null);
    const timer = window.setTimeout(() => {
      const row = areasBox.current?.querySelector<HTMLElement>(picked.part === undefined ? `[data-area="${picked.area}"]` : `[data-part="${picked.part}"]`);
      row?.scrollIntoView?.({ block: "start", behavior: "smooth" });
      row?.classList.add("sl-picked");
      window.setTimeout(() => row?.classList.remove("sl-picked"), 1600);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [picked]);
  const [naming, setNaming] = useState(false);
  // Without a known start, nothing is counted and there is nothing to go back to.
  const changes = base.known ? changesBetween(base.tokens, tokens) : 0;
  const id = useId();
  const name = base.name || t("ownLook");
  const shown = shownColours(tokens);
  // A menu item or the dialog it opened is gone once done: the focus goes back to the ⋯ button.
  const moreButton = useRef<HTMLButtonElement | null>(null);
  const backToMore = () => window.setTimeout(() => moreButton.current?.focus(), 0);

  const label = (field: Field) => {
    if (field.kind === "choice") {
      const value = String(getAt(tokens, field.path) ?? field.fallback);
      const option = field.options.find(([optionValue]) => optionValue === value);

      return option === undefined ? value.replace(/^IBM Plex /, "") : optionText(t, option);
    }

    return field.kind === "switch" ? `${t(field.label)} ${(getAt(tokens, field.path) as boolean | undefined) ?? field.fallback ? t("on") : t("off")}` : "";
  };
  const summary = (area: Area) =>
    area.parts !== undefined ? t("partsCount", { count: area.parts.length }) : (area.fields ?? []).filter((field) => field.kind === "choice").slice(0, 2).map(label).join(" · ");

  const fieldsOf = (fields: readonly Field[]) => (
    <div className="sl-fields">
      {fields.map((field, index) => (
        <FieldControl key={index} t={t} field={field} tokens={tokens} definition={definition} language={language} api={api} onChange={onChange} onLayout={onLayout} onHeaderImage={onHeaderImage} onHeaderAlt={onHeaderAlt} />
      ))}
    </div>
  );

  const folded = (area: Area) => {
    const isOpen = open === area.id;

    return (
      <div key={area.id} className={isOpen ? "sl-area sl-area--open" : "sl-area"} data-area={area.id}>
        <button
          type="button"
          className="sl-area__row"
          aria-expanded={isOpen}
          aria-controls={`${id}-${area.id}`}
          onClick={() => {
            setOpen(isOpen ? null : area.id);

            if (!isOpen && area.goto !== undefined) {
              onGoto(area.goto);
            }
          }}
        >
          <span className="sl-chev" aria-hidden="true">
            {isOpen ? "▾" : "▸"}
          </span>
          <b>{t(area.label)}</b>
          <span className="sl-area__sum">{summary(area)}</span>
        </button>
        {isOpen && (
          <div id={`${id}-${area.id}`} className="sl-area__body">
            {area.fields !== undefined && fieldsOf(area.fields)}
            {area.parts?.map((part) => {
              const partOpen = openPart === part.id;

              return (
                <div key={part.id} className="sl-part" data-part={part.id}>
                  <button
                    type="button"
                    className="sl-area__row sl-part__row"
                    aria-expanded={partOpen}
                    onClick={() => {
                      setOpenPart(partOpen ? null : part.id);

                      if (!partOpen && part.goto !== undefined) {
                        onGoto(part.goto);
                      }
                    }}
                  >
                    <span className="sl-chev" aria-hidden="true">
                      {partOpen ? "▾" : "▸"}
                    </span>
                    {t(part.label)}
                    <span className="sl-area__sum">{part.fields.filter((field) => field.kind === "choice").slice(0, 1).map(label).join("")}</span>
                  </button>
                  {partOpen && (
                    <>
                      {fieldsOf(part.fields)}
                      {base.known && (
                        <button type="button" className="sl-link" onClick={() => onChange(resetPaths(tokens, base.tokens, pathsOf(part.fields)))}>
                          {t("backTo", { name })}
                        </button>
                      )}
                    </>
                  )}
                </div>
              );
            })}
            {area.parts === undefined && base.known && (
              <button type="button" className="sl-link" onClick={() => onChange(resetPaths(tokens, base.tokens, areaPaths(area)))}>
                {t("backTo", { name })}
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="sl-side" aria-label={t("areas")} data-help="survey-look-side">
      <div className="sl-side__head">
        <div className="sl-side__current" data-help="survey-look-current">
          <span className="sl-swatch" aria-hidden="true" style={{ background: `linear-gradient(135deg, ${shown.accent} 0 40%, ${shown.background} 40% 70%, ${shown.text} 70%)` }} />
          <div className="sl-side__name">
            <b>{name}</b>
            <span className="sl-side__changed">{changes === 0 ? t("subtitleNone") : changes === 1 ? t("subtitleOne") : t("subtitleMany", { count: changes })}</span>
          </div>
        </div>
        <div className="sl-side__actions">
          <button type="button" className="designer-button sl-small sl-side__gallery" data-help="survey-look-gallery" onClick={onGallery}>
            <span aria-hidden="true">▦ </span>
            {t("chooseFromGallery")}
          </button>
          <Menu
            label={t("moreActions")}
            trigger={({ ref, ...props }) => (
              <button
                type="button"
                className="designer-button sl-small"
                aria-label={t("moreActions")}
                data-help="survey-look-more"
                ref={(element) => {
                  moreButton.current = element;
                  setRef(ref, element);
                }}
                {...props}
              >
                ⋯
              </button>
            )}
          >
            <MenuItem onSelect={() => setNaming(true)}>{t("saveForOrg")}</MenuItem>
            {base.known && (
              <MenuItem
                onSelect={() => {
                  onChange(base.tokens);
                  backToMore();
                }}
              >
                {t("backTo", { name })}
              </MenuItem>
            )}
          </Menu>
        </div>
      </div>
      <Tabs
        label={t("areas")}
        tabs={[
          ["style", t("tabStyle")],
          ["parts", t("tabParts")],
          ["pages", t("tabPages")],
          ["mail", t("areaMailPdf")],
        ]}
        value={tab}
        onChange={(next) => setTab(next as LookTab)}
      />
      <div className="sl-areas" ref={areasBox}>
        {tab === "style" ? (
          <div className="sl-tab" data-help="survey-look-style">
            <StyleTab t={t} tokens={tokens} baseAccent={shownColours(base.tokens).accent} api={api} onChange={onChange} picked={picked?.area === "background" ? picked.at : null} />
            <Checks t={t} tokens={tokens} status={status} />
          </div>
        ) : tab === "mail" ? (
          <div className="sl-tab">
            {fieldsOf(areas.find((area) => area.id === "mail-pdf")!.fields!)}
            {!["none", "mountains"].includes(tokens.decoration?.pattern ?? "none") && <p className="sl-note">{t("pdfPattern")}</p>}
            <Checks t={t} tokens={tokens} status={status} />
          </div>
        ) : (
          <>
            {areas.filter((area) => tabAreas[tab].includes(area.id)).map(folded)}
            <div className="sl-tab">
              <Checks t={t} tokens={tokens} status={status} />
            </div>
          </>
        )}
      </div>
      {naming && (
        <NameDialog
          t={t}
          initial={base.name}
          onCancel={() => {
            setNaming(false);
            backToMore();
          }}
          onSave={(newName) =>
            onSaveForOrg(newName).then(() => {
              setNaming(false);
              backToMore();
            })
          }
        />
      )}
    </aside>
  );
}

/** The accent colours Style offers (W32), after the look's own; any other colour is set under Parts → Colours. */
const accents = ["#c2391a", "#1f5f8b", "#2f6f4f", "#7c5cff", "#b8860b", "#1a1a1a"];

/** The patterns Style offers for the background (as Pages does; Mountains is a picture, None is Colour). */
const stylePatterns: readonly Option[] = [
  ["confetti", "patternConfetti"],
  ["dots", "patternDots"],
  ["grid", "patternGrid"],
  ["waves", "patternWaves"],
  ["hills", "patternHills"],
  ["stripes", "patternStripes"],
];

/**
 * The accent swatches of Style (W32): the look's own accent first, then Askwerk's, always in this order; a colour set
 * under Parts comes second. On a dark look each is lightened to read on its dark cards, so the swatch shows what is set.
 */
export function accentSwatches(tokens: ThemeTokens, baseAccent: string): string[] {
  const dark = tokens.mode === "dark" ? tokens.darkColours : undefined;
  const offered = dark === undefined ? accents : accents.map((accent) => darkAccentFor(accent, dark.surface));
  const current = shownColours(tokens).accent.toLowerCase();
  const own = baseAccent.toLowerCase();
  const list = [own, ...offered.filter((accent) => accent !== own)];

  return (list.includes(current) ? list : [own, current, ...list.slice(1)]).slice(0, 6);
}

/** One visual choice among a few (W33): a picture of the option and its name. */
function Tile({ on, label, picture, onClick }: { on: boolean; label: string; picture: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="sl-tile" aria-pressed={on} onClick={onClick}>
      <span className="sl-tile__picture" aria-hidden="true">
        {picture}
      </span>
      {label}
    </button>
  );
}

/** One labelled choice in Style (W32): the label above, the choice below. */
function StyleField({ label, children, box }: { label: string; children: ReactNode; box?: Ref<HTMLDivElement> }) {
  const id = useId();

  return (
    <div className="sl-f" role="group" aria-labelledby={id} ref={box}>
      <span className="sl-lbl" id={id}>
        {label}
      </span>
      {children}
    </div>
  );
}

/** The three type faces of Style (W32), each tile with an "Aa" in its face. */
const faces: readonly (readonly [string, LookMessageKey, number])[] = [
  ["IBM Plex Sans", "fontSans", 600],
  ["IBM Plex Sans Condensed", "fontCondensed", 700],
  ["IBM Plex Serif", "fontSerif", 600],
];

/**
 * Style (W32): accent colour, type, shape, background and density, the choices most people make, as tiles. Every
 * colour, the mode and each pattern sit under Parts and Pages.
 */
/** Why an upload was not used, as a message (AWK-100). */
function problemText(problem: UploadProblem): LookMessageKey {
  return problem === "type" ? "uploadWrongType" : problem === "size" ? "uploadTooBig" : "uploadNotStored";
}

/** A picture topic's name (AWK-74). */
function topicName(t: LookText, topic: string): string {
  const names: Record<string, LookMessageKey> = { charity: "topicCharity", technology: "topicTechnology", finance: "topicFinance", holidays: "topicHolidays", landscapes: "topicLandscapes", animals: "topicAnimals", illustrations: "topicIllustrations" };

  return names[topic] !== undefined ? t(names[topic]) : topic;
}

function StyleTab({ t, tokens, baseAccent, api, onChange, picked = null }: { t: LookText; tokens: ThemeTokens; baseAccent: string; api: LookApi; onChange: (tokens: ThemeTokens) => void; picked?: number | null }) {
  const file = useRef<HTMLInputElement>(null);
  // The colours the survey shows: a dark look's dark ones (W26).
  const shown = shownColours(tokens);
  const pictureTile = useRef<HTMLDivElement>(null);
  const pattern = tokens.decoration?.pattern ?? "none";
  const image = tokens.background?.kind !== "colour" ? tokens.background?.image : undefined;
  const background = image !== undefined || pattern === "mountains" ? "picture" : pattern !== "none" ? "pattern" : "colour";
  const withPicture = (asset: string) =>
    onChange(setAt(setAt(tokens, ["decoration"], undefined), ["background"], { kind: "image-overlay", image: { asset }, fit: "cover", overlay: tokens.colours.background, overlayOpacity: tokens.background?.overlayOpacity ?? 0.8 }));
  // The picture panel (W46 B, AWK-72): Askwerk's pictures, your own with the rules, and how calm it is under the text.
  const [choosing, setChoosing] = useState(false);
  const backgroundBox = useRef<HTMLDivElement>(null);

  // A click on the page behind the survey in the preview (AWK-74): Background scrolls into view with a short flash,
  // and with a picture there the picture panel is open at once.
  useEffect(() => {
    if (picked === null) {
      return undefined;
    }

    if (background === "picture") {
      setChoosing(true);
    }

    const timer = window.setTimeout(() => {
      const box = backgroundBox.current;
      box?.scrollIntoView?.({ block: "start", behavior: "smooth" });
      box?.classList.add("sl-picked");
      window.setTimeout(() => box?.classList.remove("sl-picked"), 1600);
    }, 0);

    return () => window.clearTimeout(timer);
    // Only a new click opens it; changing the background later does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked]);
  const [pictures, setPictures] = useState<{ topics: string[]; items: { id: string; topic: string; title: string }[] } | null>(null);

  // Askwerk's photos load when the panel first opens.
  useEffect(() => {
    if (choosing && pictures === null && api.pictures !== undefined) {
      api.pictures().then(setPictures, () => setPictures({ topics: [], items: [] }));
    }
  }, [choosing, pictures, api]);
  // Why a picture was not used, or that it may look cut off (AWK-100): one way for every upload.
  const [pictureError, setPictureError] = useState<UploadProblem | null>(null);
  const [pictureOdd, setPictureOdd] = useState(false);
  const upload = (chosen: File) => {
    setPictureError(null);
    setPictureOdd(false);
    void uploadChecked(chosen, checkImage, (file) => api.uploadImage(file)).then(async (result) => {
      if ("problem" in result) {
        setPictureError(result.problem);

        return;
      }

      withPicture(result.id);
      const size = await pictureSize(chosen);
      setPictureOdd(size !== null && oddBackground(size));
    });
  };

  return (
    <>
      <StyleField label={t("accentColour")}>
        <span className="sl-swatches">
          {accentSwatches(tokens, baseAccent).map((colour) => (
            <button
              key={colour}
              type="button"
              className="sl-swatch-button"
              aria-label={colour}
              aria-pressed={colour === shown.accent.toLowerCase()}
              style={{ background: colour }}
              onClick={() => onChange(withAccent(tokens, colour))}
            />
          ))}
        </span>
      </StyleField>
      <StyleField label={t("typeLabel")}>
        <div className="sl-opts">
          {faces.map(([family, key, weight]) => (
            <Tile key={family} on={tokens.fonts.heading.family === family} label={t(key)} picture={<span className="sl-tile__face" style={{ fontFamily: `"${family}"`, fontWeight: weight }}>Aa</span>} onClick={() => onChange(setAt(tokens, ["fonts", "heading"], { family }))} />
          ))}
        </div>
      </StyleField>
      <StyleField label={t("shapeLabel")}>
        <div className="sl-opts">
          {(["sharp", "rounded", "pill"] as const).map((corners) => (
            <Tile
              key={corners}
              on={tokens.corners === corners}
              label={t(corners === "sharp" ? "cornersSharp" : corners === "rounded" ? "cornersRounded" : "cornersPill")}
              picture={<i className="sl-tile__fill sl-tile__fill--shape" style={{ borderRadius: corners === "sharp" ? 1 : corners === "rounded" ? 8 : 20 }} />}
              onClick={() => onChange(setAt(tokens, ["corners"], corners))}
            />
          ))}
        </div>
      </StyleField>
      <StyleField label={t("backgroundLabel")} box={backgroundBox}>
        <div className="sl-opts" ref={pictureTile}>
          <Tile
            on={background === "colour"}
            label={t("bgPlain")}
            picture={<i className="sl-tile__fill" style={{ background: shown.background }} />}
            onClick={() => {
              setChoosing(false);
              onChange(setAt(setAt(tokens, ["decoration"], undefined), ["background"], undefined));
            }}
          />
          <Tile
            on={background === "pattern"}
            label={t("bgPattern")}
            picture={<i className="sl-tile__fill sl-tile__fill--pattern" style={{ backgroundColor: shown.background }} />}
            onClick={() => {
              setChoosing(false);

              if (background !== "pattern") {
                onChange(setAt(setAt(tokens, ["background"], undefined), ["decoration"], { pattern: "confetti" }));
              }
            }}
          />
          <Tile
            on={background === "picture"}
            label={t("bgPicture")}
            picture={<i className="sl-tile__fill sl-tile__fill--picture" style={image !== undefined ? { backgroundImage: `url("${api.assetUrl(image.asset, 240)}")` } : undefined} />}
            onClick={() => setChoosing((open) => !open)}
          />
        </div>
        {/* A pattern: which one. A plain background or a pattern: its colour right here, as in Parts. */}
        {background !== "picture" && !choosing && (
          <div className="sl-f__more">
            {background === "pattern" && (
              <Segment label={t("pattern")} value={pattern} options={stylePatterns.map((option) => [option[0], optionText(t, option)] as const)} onChange={(next) => onChange(setAt(tokens, ["decoration"], { ...tokens.decoration, pattern: next }))} />
            )}
            <ColourField t={t} label={t("cBackground")} value={shown.background} onChange={(colour) => onChange(withBackground(tokens, colour))} />
          </div>
        )}
        {choosing && (
          <div className="sl-picture" role="region" aria-label={t("bgPicture")}>
            {/* The picture in use under its own heading, not among Askwerk's (AWK-100). */}
            {image !== undefined && (
              <>
                <span className="sl-picture__head">{t("pictureChosen")}</span>
                <div className="sl-picture__gallery">
                  <button type="button" className="sl-picture__item" aria-pressed={true} aria-label={t("pictureChosen")} style={{ backgroundImage: `url("${api.assetUrl(image.asset, 240)}")` }} onClick={() => withPicture(image.asset)} />
                </div>
              </>
            )}
            <span className="sl-picture__head">{t("pictureAskwerk")}</span>
            <div className="sl-picture__gallery">
              <button
                type="button"
                className="sl-picture__item sl-picture__item--mountains"
                aria-pressed={pattern === "mountains"}
                aria-label={t("pictureMountains")}
                onClick={() => onChange(setAt(setAt(tokens, ["background"], undefined), ["decoration"], { pattern: "mountains" }))}
              />
            </div>
            {/* Askwerk's photos by topic (AWK-74): choosing one copies it into the organisation's files. */}
            {pictures?.topics.map((topic) => {
              const items = pictures.items.filter((picture) => picture.topic === topic);

              return items.length === 0 ? null : (
                <div key={topic} className="sl-picture__topic" role="group" aria-label={topicName(t, topic)}>
                  <span className="sl-picture__subhead">{topicName(t, topic)}</span>
                  <div className="sl-picture__gallery">
                    {items.map((picture) => (
                      <button
                        key={picture.id}
                        type="button"
                        className="sl-picture__item"
                        aria-label={picture.title}
                        title={picture.title}
                        onClick={() => {
                          setPictureError(null);
                          setPictureOdd(false);
                          void api.usePicture?.(picture.id).then(withPicture, () => setPictureError("failed"));
                        }}
                      >
                        <img src={api.pictureThumbnailUrl?.(picture.id) ?? ""} alt="" loading="lazy" />
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            <span className="sl-picture__head">{t("pictureOwn")}</span>
            <div
              className="sl-picture__drop"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                const dropped = event.dataTransfer.files[0];

                if (dropped !== undefined) {
                  upload(dropped);
                }
              }}
            >
              {t("pictureDrop")}{" "}
              <button type="button" className="sl-link" onClick={() => file.current?.click()}>
                {t("pictureChoose")}
              </button>
              <span className="sl-picture__rules">{t("pictureRules")}</span>
            </div>
            {pictureError !== null && (
              <p className="sl-picture__error" role="alert">
                {t(problemText(pictureError))}
              </p>
            )}
            {pictureOdd && <p className="sl-picture__hint">{t("pictureOdd")}</p>}
            {image !== undefined && (
              <label className="sl-picture__calm">
                <span>{t("pictureCalm")}</span>
                <span className="sl-picture__value">{Math.round((tokens.background?.overlayOpacity ?? 0.8) * 100)} %</span>
                <input
                  type="range"
                  min={0}
                  max={95}
                  step={5}
                  value={Math.round((tokens.background?.overlayOpacity ?? 0.8) * 100)}
                  onChange={(event) => onChange(setAt(tokens, ["background", "overlayOpacity"], Number(event.target.value) / 100))}
                />
              </label>
            )}
            <button
              type="button"
              className="designer-button sl-small sl-picture__done"
              onClick={() => {
                setChoosing(false);
                // The panel is gone: the focus goes back to the Picture tile that opened it.
                window.setTimeout(() => pictureTile.current?.querySelectorAll<HTMLElement>("button")[2]?.focus(), 0);
              }}
            >
              {t("pictureDone")}
            </button>
          </div>
        )}
        <input
          ref={file}
          type="file"
          className="designer-visually-hidden"
          aria-label={t("pictureFile")}
          accept={imageAccept}
          tabIndex={-1}
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            event.target.value = "";

            if (chosen !== undefined) {
              upload(chosen);
            }
          }}
        />
      </StyleField>
      <StyleField label={t("density")}>
        <span className="sl-seg">
          {(["compact", "normal", "airy"] as const).map((spacing) => (
            <button key={spacing} type="button" aria-pressed={tokens.spacing === spacing} onClick={() => onChange(setAt(tokens, ["spacing"], spacing))}>
              {t(spacing === "compact" ? "spacingCompact" : spacing === "normal" ? "spacingNormal" : "spacingAiry")}
            </button>
          ))}
        </span>
      </StyleField>
    </>
  );
}

/**
 * Readable or not (W26, W32), the last item of the settings: a green box with the contrast of text and buttons, or
 * what is hard to read. Saving is told to screen readers only; a save that did not happen is shown.
 */
function Checks({ t, tokens, status }: { t: LookText; tokens: ThemeTokens; status: "idle" | "saving" | "saved" | "invalid" | "failed" }) {
  const errors = checkTheme(tokens).filter((issue) => issue.severity === "error");
  const hexRgb = (hex: string) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255) as unknown as [number, number, number];
  const ratio = (a: string, b: string) => (Math.floor(contrastRatio(hexRgb(a), hexRgb(b)) * 10) / 10).toFixed(1);
  const what = (path: string | undefined) => partName(t, path ?? "");
  const shown = shownColours(tokens);
  const failed = status === "invalid" || status === "failed";

  return (
    <>
      <div className={errors.length === 0 ? "sl-readable" : "sl-readable sl-readable--bad"} data-help="survey-look-checks">
        {errors.length === 0 ? (
          <p>
            <span aria-hidden="true">✓ </span>
            {t("readableEverywhere", { text: ratio(shown.text, shown.surface), buttons: ratio(shown.onAccent, shown.accent) })}
          </p>
        ) : (
          errors.map((issue: ThemeIssue, index) => (
            <p key={index}>
              !{" "}
              {issue.code === "contrast-too-low"
                ? t("checkContrast", { what: what(issue.path), against: what(issue.against), ratio: issue.ratio ?? 0 })
                : issue.code === "dark-colours-missing"
                  ? t("checkDarkMissing")
                  : issue.code === "colour-invalid"
                    ? t("checkInvalid", { what: what(issue.path) })
                    : t("checkOther", { code: issue.code, what: issue.path })}
            </p>
          ))
        )}
      </div>
      <p className={failed ? "sl-note sl-bad" : "designer-visually-hidden"} role="status">
        {status === "saving" ? t("saving") : status === "saved" ? t("saved") : status === "invalid" ? t("notSaved") : status === "failed" ? t("failed") : ""}
      </p>
    </>
  );
}

/** The names the settings show for the colours the checks speak of (W26): "Text on accent", "Cards", never a token. */
const partNames: Record<string, LookMessageKey> = {
  accent: "cAccent",
  onAccent: "cOnAccent",
  background: "cBackground",
  surface: "cSurface",
  text: "cText",
  muted: "cMuted",
  line: "cLine",
  error: "cError",
  overlay: "cOverlay",
};

/** A checked colour by the name its field shows; one of the dark colours says so. */
export function partName(t: LookText, path: string): string {
  const key = partNames[path.split("/").at(-1) ?? ""];
  const name = key === undefined ? path : t(key);

  return path.startsWith("darkColours/") ? t("inDark", { what: name }) : name;
}

function NameDialog({ t, initial, onCancel, onSave }: { t: LookText; initial: string; onCancel: () => void; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState(initial);
  const id = useId();
  const field = useRef<HTMLInputElement>(null);

  // The dialog opens on the name (after the dialog has placed the focus on its first control).
  useEffect(() => field.current?.focus(), []);

  return (
    <Dialog title={t("saveForOrgTitle")} onClose={onCancel} closeLabel={t("close")}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void onSave(name.trim());
        }}
      >
        <label className="designer-label" htmlFor={`${id}-name`}>
          {t("lookName")}
        </label>
        <input id={`${id}-name`} ref={field} className="designer-input sl-name" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        <DialogActions>
          <button type="button" className="designer-button designer-button--quiet" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button type="submit" className="designer-button designer-button--primary" disabled={name.trim() === ""}>
            {t("save")}
          </button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

type FieldProps = Omit<SideProps, "base" | "onGoto" | "onGallery" | "onSaveForOrg" | "status"> & { field: Field };

function FieldControl({ t, field, tokens, definition, language, api, onChange, onLayout, onHeaderImage, onHeaderAlt }: FieldProps) {
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  // A logo or header picture that was not used is said so (AWK-100), never an error in the console.
  const [problem, setProblem] = useState<UploadProblem | null>(null);
  const uploadThen = (chosen: File, use: (asset: string) => void) => {
    setProblem(null);
    void uploadChecked(chosen, checkImage, (file) => api.uploadImage(file)).then((result) => ("problem" in result ? setProblem(result.problem) : use(result.id)));
  };
  const problemNote = problem !== null && (
    <p className="sl-picture__error" role="alert">
      {t(problemText(problem))}
    </p>
  );

  switch (field.kind) {
    case "choice": {
      const value = String(getAt(tokens, field.path) ?? field.fallback);

      return (
        <Segment label={t(field.label)} value={value} options={field.options.map((option) => [option[0], optionText(t, option)] as const)} onChange={(next) => onChange(setAt(tokens, field.path, next))} fonts={field.options === families} />
      );
    }
    case "switch":
      return <Switch label={t(field.label)} checked={(getAt(tokens, field.path) as boolean | undefined) ?? field.fallback} onChange={(on) => onChange(setAt(tokens, field.path, on))} />;
    case "colour": {
      // Errors may be left to Askwerk: its colour then shows greyed in the field, the light or the dark one.
      const standard = field.path.join("/") === "components/messages/error" ? (tokens.mode === "dark" ? "#f2877b" : "#b42318") : undefined;

      return (
        <ColourField
          t={t}
          label={t(field.label)}
          value={(getAt(tokens, field.path) as string | undefined) ?? ""}
          {...(standard !== undefined && { standard })}
          onChange={(next) => onChange(setAt(tokens, field.path, next === "" ? undefined : next))}
        />
      );
    }
    case "dark-colours":
      return tokens.darkColours === undefined ? null : (
        <div className="sl-dark">
          <span className="designer-label">{t("darkColours")}</span>
          {(["accent", "onAccent", "background", "surface", "text", "muted", "line"] as const).map((name) => (
            <ColourField
              key={name}
              t={t}
              label={t(`c${name[0]!.toUpperCase()}${name.slice(1)}` as LookMessageKey)}
              value={tokens.darkColours![name]}
              onChange={(next) => onChange(setAt(tokens, ["darkColours", name], next))}
            />
          ))}
        </div>
      );
    case "mode":
      return (
        <Segment
          label={t("mode")}
          value={tokens.mode ?? "light"}
          options={[
            ["light", t("modeLight")],
            ["dark", t("modeDark")],
            ["auto", t("modeAuto")],
          ]}
          onChange={(mode) => {
            const withMode = setAt(tokens, ["mode"], mode === "light" ? undefined : mode);
            onChange(mode !== "light" && withMode.darkColours === undefined ? setAt(withMode, ["darkColours"], darkColoursFor(tokens.colours)) : withMode);
          }}
        />
      );
    case "motion":
      return <MotionField t={t} tokens={tokens} onChange={onChange} />;
    case "photos":
      return <PhotosField t={t} tokens={tokens} api={api} onChange={onChange} />;
    case "questions-layout":
      return (
        <Segment
          label={t("questionsLayout")}
          value={definition.layout ?? "classic"}
          options={[
            ["classic", t("qlClassic")],
            ["one-at-a-time", t("qlOne")],
          ]}
          onChange={(next) => onLayout(next as "classic" | "one-at-a-time")}
        />
      );
    case "logo":
      return (
        <div className="sl-upload">
          <span className="designer-label">{t("logo")}</span>
          {tokens.logo !== undefined && <img className="sl-upload__logo" src={api.assetUrl(tokens.logo.asset, 240)} alt="" />}
          <span className="designer-row">
            <button type="button" className="designer-button designer-button--quiet" onClick={() => file.current?.click()}>
              {t("uploadLogo")}
            </button>
            {tokens.logo !== undefined && (
              <button type="button" className="designer-button designer-button--quiet" onClick={() => onChange(setAt(tokens, ["logo"], undefined))}>
                {t("removeLogo")}
              </button>
            )}
          </span>
          <input
            ref={file}
            type="file"
            className="designer-visually-hidden"
            aria-label={t("logoFile")}
            accept={imageAccept}
            tabIndex={-1}
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              event.target.value = "";

              if (chosen !== undefined) {
                uploadThen(chosen, (asset) => onChange(setAt(tokens, ["logo"], { asset })));
              }
            }}
          />
          {problemNote}
        </div>
      );
    case "header": {
      const header = definition.headerImage;

      return (
        <div className="sl-upload">
          <span className="designer-label">{t("surveyHeader")}</span>
          {header !== undefined && <img className="designer-header-image" src={api.assetUrl(header.asset, 480)} alt={header.alt?.[language] ?? header.alt?.[definition.defaultLanguage] ?? ""} />}
          <span className="designer-row">
            <button type="button" className="designer-button designer-button--quiet" onClick={() => file.current?.click()}>
              {t("uploadImage")}
            </button>
            {header !== undefined && (
              <button type="button" className="designer-button designer-button--quiet" onClick={() => onHeaderImage(null)}>
                {t("removeHeader")}
              </button>
            )}
          </span>
          <input
            ref={file}
            type="file"
            className="designer-visually-hidden"
            aria-label={t("headerFile")}
            accept={imageAccept}
            tabIndex={-1}
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              event.target.value = "";

              if (chosen !== undefined) {
                uploadThen(chosen, onHeaderImage);
              }
            }}
          />
          {problemNote}
          {header !== undefined && (
            <>
              <label className="designer-label" htmlFor={`${id}-alt`}>
                {t("headerAlt", { language: language.toUpperCase() })}
              </label>
              <input id={`${id}-alt`} className="designer-input" value={header.alt?.[language] ?? ""} onChange={(event) => onHeaderAlt(language, event.target.value)} />
            </>
          )}
          <p className="designer-note">{t("headerNote")}</p>
        </div>
      );
    }
  }
}

/**
 * A choice in Look (W46 B2, AWK-72): up to three short options as a soft track split evenly across the row, the chosen
 * one on a raised white thumb; four or more, or a word too long for a third of the row, as a menu. Never a second row
 * and nothing cut off.
 */
/** Play (W58): runs one motion effect in the docked preview; absent where nothing can play. */
const PlayEffect = createContext<((effect: MotionEffectName) => void) | undefined>(undefined);

/**
 * The look's photos (AWK-143): its own picture (the header's, or the one behind the page) and up to five more, one for
 * each page in turn. Any can be swapped for one of Askwerk's photos or an upload; Askwerk's stay named, not copied.
 */
function PhotosField({ t, tokens, api, onChange }: { t: LookText; tokens: ThemeTokens; api: LookApi; onChange: (tokens: ThemeTokens) => void }) {
  const [choosing, setChoosing] = useState<number | null>(null);
  const [pictures, setPictures] = useState<{ topics: string[]; items: { id: string; topic: string; title: string }[] } | null>(null);
  const [problem, setProblem] = useState<UploadProblem | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const behind = tokens.headerImage === undefined && tokens.background?.image !== undefined;
  const main = tokens.headerImage ?? tokens.background?.image;
  const more = tokens.photo?.pictures ?? [];
  const all = [...(main === undefined ? [] : [main]), ...more];

  useEffect(() => {
    if (choosing !== null && pictures === null && api.pictures !== undefined) {
      api.pictures().then(setPictures, () => setPictures({ topics: [], items: [] }));
    }
  }, [choosing, pictures, api]);

  // Puts a picture at a place: 0 is the look's own, the others its more pictures; one past the end adds one.
  const put = (place: number, asset: string) => {
    setChoosing(null);

    if (place === 0 || main === undefined) {
      onChange(behind ? setAt(tokens, ["background", "image"], { ...tokens.background!.image, asset }) : setAt(tokens, ["headerImage"], { asset }));

      return;
    }

    const next = [...more];
    next[place - 1] = { asset };
    onChange(setAt(tokens, ["photo", "pictures"], next));
  };
  const remove = (place: number) => {
    const next = more.filter((_, index) => index !== place - 1);
    onChange(setAt(tokens, ["photo", "pictures"], next.length === 0 ? undefined : next));
  };

  return (
    <div className="sl-upload sl-photos">
      <span className="designer-label">{t("photos")}</span>
      <div className="sl-photos__row">
        {all.map((picture, index) => (
          <span key={index} className="sl-photos__item">
            <button type="button" className="sl-photos__pick" aria-pressed={choosing === index} aria-label={t("photoChange", { n: index + 1 })} onClick={() => setChoosing(choosing === index ? null : index)}>
              <img src={api.assetUrl(picture.asset, 240)} alt="" />
            </button>
            {index > 0 && (
              <button type="button" className="sl-photos__remove" aria-label={t("photoRemove", { n: index + 1 })} onClick={() => remove(index)}>
                ×
              </button>
            )}
          </span>
        ))}
        {all.length < 6 && (
          <button type="button" className="sl-photos__add" aria-pressed={choosing === all.length} onClick={() => setChoosing(choosing === all.length ? null : all.length)}>
            + {t("photoAdd")}
          </button>
        )}
      </div>
      {choosing !== null && (
        <div className="sl-picture" role="region" aria-label={t("photos")}>
          {pictures?.topics.map((topic) => {
            const items = pictures.items.filter((picture) => picture.topic === topic);

            return items.length === 0 ? null : (
              <div key={topic} className="sl-picture__topic" role="group" aria-label={topicName(t, topic)}>
                <span className="sl-picture__subhead">{topicName(t, topic)}</span>
                <div className="sl-picture__gallery">
                  {items.map((picture) => (
                    <button key={picture.id} type="button" className="sl-picture__item" aria-label={picture.title} title={picture.title} onClick={() => put(choosing, `picture:${picture.id}`)}>
                      <img src={api.pictureThumbnailUrl?.(picture.id) ?? ""} alt="" loading="lazy" />
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          <button type="button" className="designer-button designer-button--quiet" onClick={() => file.current?.click()}>
            {t("uploadImage")}
          </button>
          <input
            ref={file}
            type="file"
            className="designer-visually-hidden"
            aria-label={t("photoFile")}
            accept={imageAccept}
            tabIndex={-1}
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              event.target.value = "";

              if (chosen !== undefined) {
                setProblem(null);
                void uploadChecked(chosen, checkImage, (upload) => api.uploadImage(upload)).then((result) => ("problem" in result ? setProblem(result.problem) : put(choosing, result.id)));
              }
            }}
          />
          {problem !== null && (
            <p className="sl-picture__error" role="alert">
              {t(problemText(problem))}
            </p>
          )}
        </div>
      )}
      <p className="designer-note">{t("photosNote")}</p>
    </div>
  );
}

const presetKeys: Record<ThemeMotion, LookMessageKey> = { full: "motionFull", calm: "motionCalm", none: "motionNone" };
const effectKey = (effect: MotionEffectName, suffix = ""): LookMessageKey => `fx${effect[0]!.toUpperCase()}${effect.slice(1)}${suffix}` as LookMessageKey;

/**
 * Motion (W58, AWK-94): Full, Calm or None, and "Adjust effects" for the single effects, each with ▶ to play it once in
 * the preview. A changed effect makes the motion Custom, which remembers its preset; picking a preset clears the changes.
 */
function MotionField({ t, tokens, onChange }: { t: LookText; tokens: ThemeTokens; onChange: (tokens: ThemeTokens) => void }) {
  const play = useContext(PlayEffect);
  const preset = tokens.motion ?? "full";
  const changes = tokens.motionEffects;
  const custom = hasMotionChanges(changes);
  const [open, setOpen] = useState(custom);
  const effects = motionEffects(preset, changes);
  const id = useId();
  const pickPreset = (next: ThemeMotion) => onChange(setAt(setAt(tokens, ["motion"], next), ["motionEffects"], undefined));
  // A change back to the preset's own value is no change: the look keeps only what differs.
  const setEffect = (name: keyof ThemeMotionEffects, value: string | boolean) => {
    const next: Record<string, unknown> = { ...changes, [name]: value };

    if (motionPresets[preset][name as keyof MotionEffects] === value) {
      delete next[name];
    }

    onChange(setAt(tokens, ["motionEffects"], Object.keys(next).length === 0 ? undefined : (next as ThemeMotionEffects)));
  };
  const playButton = (effect: MotionEffectName) =>
    play !== undefined && (
      <button type="button" className="sl-fx__play" aria-label={t("playEffect", { effect: t(effectKey(effect)) })} onClick={() => play(effect)}>
        <span aria-hidden="true">▶</span>
      </button>
    );
  const rowClass = (name: keyof ThemeMotionEffects) => `sl-fx__row${changes?.[name] !== undefined ? " sl-fx__row--changed" : ""}`;
  const text = (effect: MotionEffectName) => (
    <span className="sl-fx__text">
      {t(effectKey(effect))}
      <small>{t(effectKey(effect, "Note"))}</small>
    </span>
  );

  return (
    <div className="sl-motion">
      <div className="sl-field">
        <span className="sl-field__label">{t("motion")}</span>
        <span className="sl-track" role="group" aria-label={t("motion")}>
          {(["full", "calm", "none"] as const).map((each) => (
            <button key={each} type="button" aria-pressed={!custom && preset === each} onClick={() => pickPreset(each)}>
              {t(presetKeys[each])}
            </button>
          ))}
          {custom && (
            <button type="button" aria-pressed="true">
              {t("motionCustom")}
            </button>
          )}
        </span>
      </div>
      <button type="button" className="sl-motion__adjust" aria-expanded={open} aria-controls={`${id}-effects`} onClick={() => setOpen(!open)}>
        <span aria-hidden="true">{open ? "▾" : "▸"}</span> {t("adjustEffects")}
      </button>
      {open && (
        <div className="sl-fx" id={`${id}-effects`}>
          {motionEffectNames.map((effect) =>
            effect === "pageChange" ? (
              <div key={effect} className={rowClass(effect)}>
                {text(effect)}
                <span className="sl-track" role="group" aria-label={t(effectKey(effect))}>
                  {(["slide", "fade", "off"] as const).map((value) => (
                    <button key={value} type="button" aria-pressed={effects.pageChange === value} onClick={() => setEffect("pageChange", value)}>
                      {t(value === "slide" ? "pcSlide" : value === "fade" ? "pcFade" : "pcOff")}
                    </button>
                  ))}
                </span>
                {playButton(effect)}
              </div>
            ) : (
              <div key={effect} className={rowClass(effect)}>
                {text(effect)}
                <Switch label={<span className="designer-visually-hidden">{t(effectKey(effect))}</span>} checked={effects[effect]} onChange={(on) => setEffect(effect, on)} />
                {playButton(effect)}
              </div>
            ),
          )}
          <div className={rowClass("speed")}>
            <span className="sl-fx__text">
              {t("speed")}
              <small>{t("speedNote")}</small>
            </span>
            <span className="sl-track" role="group" aria-label={t("speed")}>
              {(["relaxed", "normal", "brisk"] as const).map((value) => (
                <button key={value} type="button" aria-pressed={effects.speed === value} onClick={() => setEffect("speed", value)}>
                  {t(value === "relaxed" ? "speedRelaxed" : value === "normal" ? "speedNormal" : "speedBrisk")}
                </button>
              ))}
            </span>
            <span />
          </div>
          {custom && (
            <div className="sl-fx__foot">
              <span className="sl-fx__tag">{t("customFrom", { preset: t(presetKeys[preset]) })}</span>
              <button type="button" className="sl-fx__back" onClick={() => pickPreset(preset)}>
                {t("backToPreset", { preset: t(presetKeys[preset]) })}
              </button>
            </div>
          )}
        </div>
      )}
      <p className="sl-note">{t("motionReducedNote")}</p>
    </div>
  );
}

function Segment({ label, value, options, onChange, fonts = false }: { label: string; value: string; options: readonly (readonly [string, string])[]; onChange: (value: string) => void; fonts?: boolean }) {
  const id = useId();

  return (
    <div className="sl-field">
      <span className="sl-field__label" id={`${id}-label`}>
        {label}
      </span>
      {options.length <= 3 && options.every(([, optionLabel]) => optionLabel.length <= 8) ? (
        <span className="sl-track" role="group" aria-label={label}>
          {options.map(([optionValue, optionLabel]) => (
            <button key={optionValue} type="button" aria-pressed={optionValue === value} onClick={() => onChange(optionValue)}>
              {optionLabel}
            </button>
          ))}
        </span>
      ) : (
        <ComboBox
          labelledBy={`${id}-label`}
          options={options.map(([optionValue, optionLabel]) => ({ value: optionValue, label: optionLabel, ...(fonts && { font: optionValue }) }))}
          value={value}
          onChange={onChange}
          texts={{ choose: label, search: label, results: (shown) => String(shown), noResults: "" }}
        />
      )}
    </div>
  );
}

function ColourField({ t, label, value, standard, onChange }: { t: LookText; label: string; value: string; standard?: string; onChange: (value: string) => void }) {
  const id = useId();
  const [text, setText] = useState(value);

  useEffect(() => setText(value), [value]);

  return (
    <div className="sl-field">
      <label className="sl-field__label" htmlFor={`${id}-hex`}>
        {label}
      </label>
      <span className="sl-colour">
        <input type="color" aria-label={`${label} · ${t("pickColour")}`} value={/^#[0-9a-f]{6}$/i.test(value) ? value : (standard ?? "#000000")} onChange={(event) => onChange(event.target.value)} />
        <input
          id={`${id}-hex`}
          className="designer-input sl-colour__hex"
          value={text}
          placeholder={standard}
          spellCheck={false}
          onChange={(event) => {
            setText(event.target.value);

            if (/^#[0-9a-f]{6}$/i.test(event.target.value) || event.target.value === "") {
              onChange(event.target.value);
            }
          }}
        />
      </span>
    </div>
  );
}

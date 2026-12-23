// SPDX-License-Identifier: AGPL-3.0-only
// The survey's look in the runner (AWK-17 step 3, W10 E): the theme's tokens become the page's CSS variables and
// data attributes, so runner.css draws every theme with the same rules. Without a theme the Werkstatt look stays.
import { type SurveyDefinition, type ThemeColours, type ThemeImage, type ThemeMotion, type ThemeMotionEffects, type ThemeTokens, type TranslatedText, type WelcomeStyle } from "@askwerk/schema";
import { loadThemeFont } from "@askwerk/ui";
import { useEffect, useState, type CSSProperties } from "react";

export type AssetUrl = (assetId: string, width?: number) => string;

/** A picture of the look, sized for the screen. */
export interface LookPicture {
  readonly src: string;
  readonly srcSet: string;
  readonly position: string;
  readonly alt?: TranslatedText;
  /** Words on it (AWK-143). */
  readonly caption?: TranslatedText;
}

export interface Look {
  readonly style: CSSProperties;
  /** The colours in dark mode (W26); dark: always, auto: when the device prefers dark. */
  readonly dark?: { readonly style: CSSProperties; readonly always: boolean };
  readonly data: Record<`data-${string}`, string>;
  readonly progress: ThemeTokens["progress"];
  /** A pattern drawn from the colours above the content (W26). */
  readonly pattern: NonNullable<ThemeTokens["decoration"]>["pattern"];
  /** The page's place in the look's own words (AWK-143), {page} and {pages} filled in. */
  readonly pageLabel?: TranslatedText | undefined;
  readonly logo: string | undefined;
  readonly hero: LookPicture | undefined;
  /** More pictures after the hero or backdrop (AWK-143), one for each page in turn. */
  readonly pictures: readonly LookPicture[];
  /** A photo look's picture behind the whole page (AWK-143), drawn as a layer so it can move. */
  readonly backdrop?: LookPicture | undefined;
  readonly fonts: readonly { readonly family: string; readonly url: string }[];
  /** Hosted families the look uses (AWK-143), loaded only then. */
  readonly hosted: readonly string[];
  /** How the welcome page is built (W55); card when the look does not say. */
  readonly welcomeStyle: WelcomeStyle;
  /** How much moves (W56); the device's reduced-motion setting still wins in the runner. */
  readonly motion: ThemeMotion;
  /** Single effects changed from the motion preset (W58). */
  readonly motionEffects: ThemeMotionEffects | undefined;
  /** The picture a split or cover welcome shows, and its strip on the question pages (W55). */
  readonly photo: { readonly src: string; readonly srcSet: string; readonly position: string; readonly alt?: TranslatedText } | undefined;
}

/** Welcome styles that put the header picture on the welcome page itself instead of a band above every page. */
const pictureStyles: readonly WelcomeStyle[] = ["split", "cover"];

/** Serif headings read lighter (W56): 500 for a serif family, 700 for the sans and condensed ones. */
// The weight each hosted face sets headings in (AWK-143), where it is not bold: a copy of hostedFonts' headingWeight, so
// the first page carries no font list (theme.test.ts keeps them equal). An uploaded font: medium for a serif, bold otherwise.
export const headingWeights: Readonly<Record<string, number>> = {
  "IBM Plex Serif": 500,
  "IBM Plex Mono": 500,
  Manrope: 800,
  Jost: 500,
  Nunito: 800,
  Fraunces: 600,
  Cormorant: 500,
  "Archivo Black": 400,
  Anton: 400,
  Shrikhand: 400,
};
const hostedFamilies = /^(IBM Plex (Sans|Sans Condensed|Serif|Mono)|Inter Tight|Manrope|Jost|Nunito|Fraunces|Cormorant|Archivo Black|Anton|Shrikhand|Orbitron|Caveat)$/;
const headingWeight = (family: string) => String(headingWeights[family] ?? (!hostedFamilies.test(family) && /serif/i.test(family) && !/sans/i.test(family) ? 500 : 700));

const radii: Record<ThemeTokens["corners"], [string, string]> = { sharp: ["2px", "4px"], rounded: ["8px", "12px"], pill: ["999px", "16px"] };

const stack = (family: string) => `"${family.replace(/"/g, "")}", "IBM Plex Sans", "Segoe UI", system-ui, sans-serif`;

const position = (image: ThemeImage) => `${Math.round((image.focalX ?? 0.5) * 100)}% ${Math.round((image.focalY ?? 0.5) * 100)}%`;

function rgba(hex: string, opacity: number): string {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));

  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

const heroOf = (asset: string, assetUrl: AssetUrl) => ({
  src: assetUrl(asset, 1600),
  srcSet: [960, 1600, 2400].map((width) => `${assetUrl(asset, width)} ${width}w`).join(", "),
});

/** The colours as the page's CSS variables. */
function colourVariables(colours: ThemeColours): Record<string, string> {
  return {
    "--aw-signal": colours.accent,
    "--aw-on-signal": colours.onAccent,
    "--aw-focus": colours.accent,
    "--aw-paper": colours.background,
    "--aw-surface": colours.surface,
    "--aw-ink": colours.text,
    "--aw-graphite": `color-mix(in srgb, ${colours.text} 80%, ${colours.surface})`,
    "--aw-muted": colours.muted,
    "--aw-line": colours.line,
    "--aw-line-strong": `color-mix(in srgb, ${colours.line} 70%, ${colours.text})`,
    "--aw-signal-soft": `color-mix(in srgb, ${colours.accent} 14%, ${colours.surface})`,
    "--aw-signal-ink": `color-mix(in srgb, ${colours.accent} 70%, ${colours.text})`,
  };
}

const flag = (value: boolean | undefined, on: string, off: string) => (value === undefined ? undefined : value ? on : off);

/** The finer settings (W26) as data attributes; unset ones are left out, so runner.css keeps the main settings' look. */
function partAttributes(theme: ThemeTokens): Record<`data-${string}`, string> {
  const { components: parts = {}, pages = {} } = theme;
  const all: Record<`data-${string}`, string | undefined> = {
    "data-q-size": parts.question?.size,
    "data-q-font": parts.question?.font,
    "data-numbered": flag(parts.question?.numbered, "on", "off"),
    "data-columns": parts.choices?.columns ?? (theme.controls === "tiles" ? "two" : undefined),
    "data-selected": parts.choices?.selected,
    "data-marker": parts.choices?.marker,
    "data-other": parts.choices?.other,
    "data-button-width": parts.buttons?.width,
    "data-button-align": parts.buttons?.align,
    "data-fields": parts.textFields?.style ?? (theme.controls === "underline" ? "underline" : undefined),
    "data-rating-size": parts.rating?.size,
    "data-rating-selected": parts.rating?.selected,
    "data-slider-track": parts.slider?.track,
    "data-slider-thumb": parts.slider?.thumb,
    "data-matrix-stripes": flag(parts.matrix?.stripes, "on", "off"),
    "data-matrix-header": parts.matrix?.header,
    "data-progress-label": flag(parts.progress?.label, "on", "off"),
    "data-progress-position": parts.progress?.position,
    "data-messages": parts.messages?.style,
    "data-header": flag(pages.header?.show, "on", "off"),
    "data-org": flag(pages.header?.organisation, "on", "off"),
    "data-logo-size": pages.header?.logoSize,
    "data-welcome": pages.welcome?.layout,
    "data-end": pages.end?.layout,
    "data-width": pages.questions?.width,
    "data-cards": flag(pages.questions?.cards, "on", "off"),
    "data-pattern": theme.decoration?.pattern === "none" ? undefined : theme.decoration?.pattern,
    "data-panel": pages.questions?.panel,
    "data-flow": pages.questions?.flow === "conversation" ? "conversation" : undefined,
    "data-title": pages.title,
    "data-text-block": parts.textBlock?.style,
    // AWK-143: drawn by runner-finish.css, loaded only for looks that use them.
    "data-numbers": parts.question?.numbers,
    "data-q-case": parts.question?.case,
    "data-keys": parts.choices?.keys,
    "data-rating-style": parts.rating?.style,
    "data-q-layout": parts.question?.layout,
    "data-ptitle-size": pages.questions?.titleSize,
    "data-choice-colours": parts.choices?.colours,
    "data-marker-end": flag(parts.choices?.markerEnd, "on", "off"),
    "data-rating-colours": parts.rating?.colours,
    "data-choice-accent": parts.choices?.accent === undefined ? undefined : "on",
    // Every finishing touch by its own name: data-frame="on", data-heading-shadow="on", data-marks="hand"; colours and
    // words go elsewhere (themeLook, Runner).
    ...Object.fromEntries(
      Object.entries(theme.photo ?? {}).map(([key, value]) => [`data-photo-${key}`, typeof value === "boolean" ? (value ? "on" : "off") : typeof value === "string" ? value : undefined]),
    ),
    ...Object.fromEntries(
      Object.entries(theme.finish ?? {}).map(([key, value]) => [`data-${key.replace(/[A-Z]/g, (capital) => `-${capital.toLowerCase()}`)}`, typeof value === "boolean" ? (value ? "on" : "off") : typeof value === "string" ? (value.startsWith("#") ? "on" : value) : undefined]),
    ),
  };

  return Object.fromEntries(Object.entries(all).filter((entry): entry is [`data-${string}`, string] => entry[1] !== undefined));
}

/** Everything the page needs from the theme, with file addresses for this survey; the survey's own header image wins. */
export function themeLook(theme: ThemeTokens, assetUrl: AssetUrl, own?: SurveyDefinition["headerImage"]): Look {
  const { colours } = theme;
  const [control, card] = radii[theme.corners] ?? radii.sharp;
  const background = theme.background;
  const style: Record<string, string> = {
    ...colourVariables(colours),
    "--aw-font": stack(theme.fonts.body.family),
    "--aw-font-display": stack(theme.fonts.heading.family),
    "--run-radius": control,
    "--run-radius-card": card,
    "--run-heading-weight": headingWeight(theme.fonts.heading.family),
  };

  if (theme.components?.rating?.accent !== undefined) {
    style["--run-step"] = theme.components.rating.accent;
  }

  // AWK-143: the gradient's end, the chosen answer's colour, and the palette in turn (--run-p1, --run-p2 …).
  if (theme.finish?.gradient !== undefined) {
    style["--run-gradient"] = theme.finish.gradient;
  }

  if (theme.components?.choices?.accent !== undefined) {
    style["--run-choice"] = theme.components.choices.accent;
  }

  theme.finish?.palette?.forEach((colour, index) => {
    style[`--run-p${index + 1}`] = colour;
  });

  if (theme.components?.messages?.error !== undefined) {
    style["--aw-error"] = theme.components.messages.error;
  }

  if (background?.kind === "image-overlay" && background.image !== undefined && background.overlay !== undefined) {
    const veil = rgba(background.overlay, background.overlayOpacity ?? 1);
    style.backgroundImage = `linear-gradient(${veil}, ${veil}), url("${assetUrl(background.image.asset, 1600)}")`;
    style.backgroundSize = background.fit === "tile" ? "auto" : background.fit === "contain" ? "contain" : "cover";
    style.backgroundRepeat = background.fit === "tile" ? "repeat" : "no-repeat";
    style.backgroundPosition = position(background.image);
    style.backgroundAttachment = "fixed";
  } else if (background?.kind === "image" && background.image !== undefined) {
    style.backgroundImage = `url("${assetUrl(background.image.asset, 1600)}")`;
    style.backgroundSize = background.fit === "tile" ? "auto" : background.fit === "contain" ? "contain" : "cover";
    style.backgroundPosition = position(background.image);
  }

  // A photo look (AWK-143) draws its background picture as a layer of its own, so it can move and take effects.
  const photoLayer = theme.photo !== undefined && (background?.kind === "image" || background?.kind === "image-overlay") && background.image !== undefined;

  if (photoLayer) {
    delete style.backgroundImage;
    delete style.backgroundSize;
    delete style.backgroundRepeat;
    delete style.backgroundPosition;
    delete style.backgroundAttachment;

    if (background.kind === "image-overlay" && background.overlay !== undefined) {
      style["--run-veil"] = rgba(background.overlay, background.overlayOpacity ?? 1);
    }
  }

  const pictureOf = (image: ThemeImage): LookPicture => ({ ...heroOf(image.asset, assetUrl), position: position(image), ...(image.caption !== undefined && { caption: image.caption }) });
  const backdrop = photoLayer ? pictureOf(background.image!) : undefined;

  const header = theme.headerImage;
  const welcomeStyle = theme.pages?.welcome?.style ?? "card";
  const pictureWelcome = pictureStyles.includes(welcomeStyle);
  const showsHero = !pictureWelcome && header !== undefined && (theme.layout === "header-image" || theme.layout === "split-image");
  const ownPicture = own === undefined ? undefined : { ...heroOf(own.asset, assetUrl), position: "50% 50%", ...(own.alt !== undefined && { alt: own.alt }) };
  const themePicture = header === undefined ? undefined : pictureOf(header);
  const main = ownPicture ?? themePicture ?? backdrop;

  // The picture for the letters and the chosen score (AWK-143).
  if (theme.photo !== undefined && main !== undefined) {
    style["--run-photo"] = `url("${main.src}")`;
  }

  const dark =
    theme.darkColours !== undefined && (theme.mode === "dark" || theme.mode === "auto") ? { style: colourVariables(theme.darkColours) as CSSProperties, always: theme.mode === "dark" } : undefined;

  return {
    style: style as CSSProperties,
    ...(dark !== undefined && { dark }),
    pattern: theme.decoration?.pattern ?? "none",
    pageLabel: theme.finish?.pageLabel,
    data: {
      ...partAttributes(theme),
      "data-layout": theme.layout,
      "data-corners": theme.corners,
      "data-controls": theme.controls,
      "data-buttons": theme.buttons,
      "data-progress": theme.progress,
      "data-scale": theme.scale,
      "data-spacing": theme.spacing,
      "data-welcome-style": welcomeStyle,
      ...(theme.fonts.heading.uppercase === true && { "data-heading-case": "upper" }),
      ...(theme.fonts.heading.italic === true && { "data-heading-style": "italic" }),
      ...(theme.fonts.heading.lowercase === true && { "data-heading-case": "lower" }),
    },
    progress: theme.progress,
    logo: theme.logo === undefined ? undefined : assetUrl(theme.logo.asset, 480),
    hero: pictureWelcome ? undefined : (ownPicture ?? (showsHero ? themePicture : undefined)),
    pictures: (theme.photo?.pictures ?? []).slice(0, 5).map(pictureOf),
    backdrop,
    welcomeStyle,
    motion: theme.motion ?? "full",
    motionEffects: theme.motionEffects,
    photo: pictureWelcome ? (ownPicture ?? themePicture) : undefined,
    fonts: [theme.fonts.heading, theme.fonts.body].flatMap((font) => (font.asset === undefined ? [] : [{ family: font.family, url: assetUrl(font.asset) }])),
    hosted: [...new Set([theme.fonts.heading, theme.fonts.body].filter((font) => font.asset === undefined).map((font) => font.family))],
  };
}

/** The look's fonts: hosted ones loaded on demand, uploaded ones as @font-face rules in the head, removed when the look goes. */
export function ThemeFonts({ look }: { look: Look }) {
  const hosted = look.hosted.join("|");

  // The look's own faces beyond IBM Plex (AWK-143); the page shows Plex until they are there (font-display: swap).
  useEffect(() => {
    for (const family of hosted.split("|")) {
      if (family !== "") {
        void loadThemeFont(family);
      }
    }
  }, [hosted]);

  const rules = look.fonts.map((font) => `@font-face { font-family: "${font.family.replace(/"/g, "")}"; src: url("${font.url}"); font-display: swap; }`).join("\n");

  useEffect(() => {
    if (rules === "") {
      return undefined;
    }

    const style = document.createElement("style");
    style.dataset.runTheme = "fonts";
    style.textContent = rules;
    document.head.append(style);

    return () => style.remove();
  }, [rules]);

  return null;
}

/** Whether the device prefers dark colours, kept up to date (W26). */
export function usePrefersDark(): boolean {
  const [query] = useState(() => (typeof window === "undefined" || typeof window.matchMedia !== "function" ? null : window.matchMedia("(prefers-color-scheme: dark)")));
  const [dark, setDark] = useState(query?.matches ?? false);

  useEffect(() => {
    if (query === null) {
      return undefined;
    }

    const changed = (event: MediaQueryListEvent) => setDark(event.matches);
    query.addEventListener?.("change", changed);

    return () => query.removeEventListener?.("change", changed);
  }, [query]);

  return dark;
}

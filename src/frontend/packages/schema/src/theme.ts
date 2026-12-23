// SPDX-License-Identifier: Apache-2.0
// A survey's look as data (AWK-17, W10 rev. 2): the runner, the email renderer and the PDF renderer each map the same
// tokens; nothing here is web-only. Twin of Askwerk.Domain/Themes/ThemeTokens.cs.
import type { TranslatedText } from "./definition";

/** A colour as "#rrggbb". */
export type ThemeColour = string;

/** A font: one of the self-hosted families, or a font file the organisation uploaded (asset id). */
export interface ThemeFont {
  readonly family: string;
  readonly asset?: string;
  /** Headings only (W56): set in capitals, e.g. condensed headlines of the Finish line look. */
  readonly uppercase?: boolean;
  /** Headings only (AWK-143): set in italics, e.g. the Luxe look's title. */
  readonly italic?: boolean;
  /** Headings only (AWK-143): set in lower case, e.g. the Bauhaus look's title. */
  readonly lowercase?: boolean;
}

/** An uploaded image; the focal point (0–1 from the left and top) stays visible when the image is cropped. */
export interface ThemeImage {
  readonly asset: string;
  readonly focalX?: number;
  readonly focalY?: number;
  /** Words on the picture (AWK-143): a place under a split picture, the line under a print. */
  readonly caption?: TranslatedText;
}

/**
 * Photos in a look (AWK-143). Every setting works with any picture, so the organisation's own photos get the same
 * treatment. Email and PDF keep a still picture (duotone applied); motion is web only and stops for reduced motion.
 */
export interface ThemePhoto {
  /** More pictures, at most five: one for each page in turn after the look's own picture, faded into the next. */
  readonly pictures?: readonly ThemeImage[];
  /** drift: a slow pan; zoom: a slow push-in; parallax: the picture moves slower than the page when scrolling. */
  readonly motion?: "none" | "drift" | "zoom" | "parallax";
  readonly speed?: "slow" | "normal";
  /** darken: a dark veil; duotone: the picture in the accent and the background colour. */
  readonly effect?: "none" | "darken" | "duotone";
  /** Film grain over the picture. */
  readonly grain?: boolean;
  /** Warm light leaking in from the side. */
  readonly leak?: boolean;
  /** widescreen: black bars and the title over the picture; masthead: the title huge over it; prints: the pictures pinned on the page as prints. */
  readonly frame?: "none" | "widescreen" | "masthead" | "prints";
  /** The picture inside the headings' letters, sliding slowly. */
  readonly letters?: boolean;
  /** Answers with pictures: in colour, or in grey until chosen. */
  readonly tiles?: "colour" | "grey";
  /** The chosen score filled with the picture. */
  readonly score?: boolean;
}

/** Behind the content: a colour, an image, or an image under a colour overlay. */
export interface ThemeBackground {
  readonly kind: "colour" | "image" | "image-overlay";
  readonly image?: ThemeImage;
  readonly fit?: "cover" | "contain" | "tile";
  readonly overlay?: ThemeColour;
  /** 0–1. */
  readonly overlayOpacity?: number;
}

export interface ThemeColours {
  readonly accent: ThemeColour;
  /** Text and icons on the accent colour (buttons, chosen answers). */
  readonly onAccent: ThemeColour;
  readonly background: ThemeColour;
  /** Cards and answer controls. */
  readonly surface: ThemeColour;
  readonly text: ThemeColour;
  readonly muted: ThemeColour;
  readonly line: ThemeColour;
}

/** Six steps since W48 (AWK-79): extra small to largest. */
export type ThemeSize = "xs" | "s" | "m" | "l" | "xl" | "xxl";
export type SelectedStyle = "accent" | "text" | "fill";
export type PageLayout = "left" | "centre" | "band";
/** ruled, floor and clouds (AWK-143) lie behind the whole page; sunset and shapes behind the page's head. */
export type ThemePattern = "none" | "confetti" | "dots" | "grid" | "waves" | "hills" | "stripes" | "mountains" | "ruled" | "floor" | "clouds" | "sunset" | "shapes" | "cork";

/**
 * How the welcome page is built (W55, AWK-87). card: title and text on the page as before (default). split: the
 * look's or the survey's header picture on one half, the text on the other; question pages keep a narrow strip of the
 * picture with the welcome quote. cover: the text over the picture on a dark gradient; question pages sit under a strip
 * of it. ticket: a ticket card on stripes of the accent colour, the key figures below it. letter: a letter on the
 * accent colour, its first key figure as a stamp. Email and PDF show each as the header picture with title and text.
 */
export type WelcomeStyle = "card" | "split" | "cover" | "ticket" | "letter";

/** How much moves (W56, AWK-87): full, calm (short fades, nothing that loops), or none. Reduced motion on the device is always none. */
export type ThemeMotion = "full" | "calm" | "none";

/** How a page changes to the next (W58). */
export type MotionPageChange = "slide" | "fade" | "off";

/** How fast all effects run (W58). */
export type MotionSpeed = "relaxed" | "normal" | "brisk";

/**
 * Single effects changed from the motion preset (W58, AWK-94). Each field left out follows the preset; a look with
 * any field set shows as "Custom" in the editor, and picking a preset again clears them all.
 */
export interface ThemeMotionEffects {
  readonly pageChange?: MotionPageChange;
  /** Questions rise in one after another as a page opens; the welcome's parts, the ticket and the letter arrive. */
  readonly rise?: boolean;
  /** The question being answered stands out, the others step back. */
  readonly glow?: boolean;
  /** After an answer, the next question comes into view. */
  readonly moveOn?: boolean;
  /** Choices pop, checks draw themselves, buttons and ranked items move. */
  readonly feedback?: boolean;
  /** Picture drift, candlelight, moving stripes on the welcome page. */
  readonly living?: boolean;
  /** Key figures and the goal bar count up. */
  readonly countUp?: boolean;
  /** The end page's check draws itself, with a small burst. */
  readonly burst?: boolean;
  readonly speed?: MotionSpeed;
}

/** The single effects, in the order the editor lists them and its Play runs them (W58). */
export const motionEffectNames = ["pageChange", "rise", "glow", "moveOn", "feedback", "living", "countUp", "burst"] as const;

export type MotionEffectName = (typeof motionEffectNames)[number];

/** Every effect, as the runner uses them (W58). */
export interface MotionEffects {
  readonly pageChange: MotionPageChange;
  readonly rise: boolean;
  readonly glow: boolean;
  readonly moveOn: boolean;
  /** How moving on goes: a smooth scroll, or a jump. */
  readonly smoothScroll: boolean;
  readonly feedback: boolean;
  readonly living: boolean;
  readonly countUp: boolean;
  readonly burst: boolean;
  readonly speed: MotionSpeed;
}

/** What each preset switches on (W58 B). */
export const motionPresets: Readonly<Record<ThemeMotion, MotionEffects>> = {
  full: { pageChange: "slide", rise: true, glow: true, moveOn: true, smoothScroll: true, feedback: true, living: true, countUp: true, burst: true, speed: "normal" },
  calm: { pageChange: "fade", rise: false, glow: true, moveOn: true, smoothScroll: false, feedback: false, living: false, countUp: false, burst: false, speed: "normal" },
  none: { pageChange: "off", rise: false, glow: false, moveOn: true, smoothScroll: false, feedback: false, living: false, countUp: false, burst: false, speed: "normal" },
};

/** The effective effects: the preset, then the look's single changes. */
export function motionEffects(motion: ThemeMotion | undefined, changes: ThemeMotionEffects | undefined): MotionEffects {
  const preset = motionPresets[motion ?? "full"];
  const set = Object.fromEntries(Object.entries(changes ?? {}).filter(([, value]) => value !== undefined)) as Partial<MotionEffects>;

  return { ...preset, ...set };
}

/** Whether a look changes any single effect, so the editor shows its motion as "Custom". */
export function hasMotionChanges(changes: ThemeMotionEffects | undefined): boolean {
  return Object.values(changes ?? {}).some((value) => value !== undefined);
}

/** The key beside each choice (AWK-143): the keyboard number at the end, a filled badge in front, a letter badge, or a small italic letter. */
export type ChoiceKeys = "plain" | "badge" | "letters" | "small-letters";
export type RatingStyle = "boxes" | "line" | "segments" | "beads" | "circles" | "plain";

/**
 * Finishing touches (AWK-143): heavy outlines, a hard offset shadow, a thin frame around the page, centred content and
 * the survey's title on a band of the accent colour. Unset ones keep the main look.
 */
export interface ThemeFinish {
  readonly outline?: "thin" | "bold";
  readonly shadow?: "none" | "hard";
  readonly frame?: boolean;
  readonly align?: "start" | "centre";
  readonly band?: boolean;
  /** Headings and the chosen answer light up (Neon). */
  readonly glow?: boolean;
  /** A second accent: headings, buttons and chosen answers run from the accent to it (Aurora). onAccent must read on it. */
  readonly gradient?: ThemeColour;
  /** Colours in turn, for answers (choices.colours) and question numbers (squares); text on each in black or white. */
  readonly palette?: readonly ThemeColour[];
  /** Chosen answers marked by hand: a pen circle and tick (Notebook). */
  readonly marks?: "plain" | "hand";
  /** The page in a window with a title bar (Terminal). */
  readonly window?: boolean;
  /** The questions on a narrow paper strip with a torn edge (Receipt). */
  readonly strip?: boolean;
  /** A hard shadow under headings, in the text colour (Retro). */
  readonly headingShadow?: boolean;
  /** The chosen answer tilts a little and lifts (Playful). */
  readonly tilt?: boolean;
  /** A round button (Bauhaus). */
  readonly button?: "normal" | "circle";
  /** The page's place in other words, {page} and {pages} filled in: "Level {page} / {pages}" (Neon). */
  readonly pageLabel?: TranslatedText;
  /** The questions on a sheet held with tape (AWK-143), as on a cork board. */
  readonly tape?: boolean;
}

/** Finer settings of each part of a page (W26). Every field is optional; unset ones follow the main settings. */
export interface ThemeComponents {
  /** numbers (AWK-143): a badge before the text, large in the margin, in coloured squares (finish.palette) or a "?" prompt; case: spaced capitals, small and wide; layout: side puts the question left of its answers. */
  readonly question?: { readonly size?: ThemeSize; readonly font?: "heading" | "body"; readonly numbered?: boolean; readonly numbers?: "badge" | "margin" | "squares" | "prompt"; readonly case?: "normal" | "spaced" | "upper"; readonly layout?: "stacked" | "side" };
  /** The style is ThemeTokens.controls. colours: each answer a colour of finish.palette; markerEnd: the mark after the label; accent: the chosen answer's own colour, its text black or white. */
  readonly choices?: { readonly columns?: "one" | "two" | "auto"; readonly selected?: SelectedStyle; readonly marker?: "round" | "check" | "none" | "brackets" | "symbol"; readonly other?: "inside" | "below"; readonly keys?: ChoiceKeys; readonly colours?: "plain" | "palette"; readonly markerEnd?: boolean; readonly accent?: ThemeColour };
  /** The style is ThemeTokens.buttons. */
  readonly buttons?: { readonly width?: "auto" | "wide" | "full"; readonly align?: "split" | "end" | "centre" };
  readonly textFields?: { readonly style?: "boxes" | "underline" | "filled" };
  /** style (AWK-143): separate boxes, numbers on a line, joined segments, or beads on a thread; accent: a second colour for the chosen step, with onAccent on it. */
  readonly rating?: { readonly size?: ThemeSize; readonly selected?: SelectedStyle; readonly style?: RatingStyle; readonly accent?: ThemeColour; readonly colours?: "plain" | "rainbow" };
  readonly slider?: { readonly track?: "thin" | "thick"; readonly thumb?: "round" | "square" };
  readonly matrix?: { readonly stripes?: boolean; readonly header?: "plain" | "tinted" };
  /** The style is ThemeTokens.progress. */
  readonly progress?: { readonly label?: boolean; readonly position?: "top" | "bottom" };
  readonly messages?: { readonly error?: ThemeColour; readonly style?: "box" | "bar" };
  /** Text blocks between the questions (W28): on a lighter tint with an accent edge, or plain. */
  readonly textBlock?: { readonly style?: "tinted" | "plain" };
}

/** Header, welcome, question and end pages (W26). */
export interface ThemePages {
  readonly header?: { readonly show?: boolean; readonly organisation?: boolean; readonly logoSize?: ThemeSize };
  /** style (W55): card when not given. */
  readonly welcome?: { readonly layout?: PageLayout; readonly style?: WelcomeStyle };
  /** panel (W28): the content on the surface, or frosted over the background; flow (AWK-143): conversation asks one question at a time as a chat, earlier answers staying as replies. */
  readonly questions?: { readonly width?: "narrow" | "normal" | "wide"; readonly cards?: boolean; readonly panel?: "solid" | "frosted" | "sheet"; readonly titleSize?: ThemeSize; readonly flow?: "pages" | "conversation" };
  /** Thank-you, closed and other messages. */
  readonly end?: { readonly layout?: PageLayout };
  /** Where the survey's title shows on question pages (W28). */
  readonly title?: "panel" | "over-picture";
}

export interface ThemeTokens {
  readonly schemaVersion: 1;
  readonly colours: ThemeColours;
  readonly fonts: { readonly heading: ThemeFont; readonly body: ThemeFont };
  readonly scale: ThemeSize;
  readonly spacing: "compact" | "normal" | "airy";
  readonly corners: "sharp" | "rounded" | "pill";
  /** ink (W56): filled with the text colour, for looks whose accent is too light to carry a button; link (AWK-143): underlined text. */
  readonly buttons: "filled" | "outline" | "soft" | "ink" | "link";
  /** lines and words (AWK-143): ruled rows like a list, or words in a row with the chosen one underlined. */
  readonly controls: "boxes" | "pills" | "underline" | "tiles" | "lines" | "words" | "film";
  readonly progress: "ruler" | "bar" | "steps" | "none" | "text";
  readonly layout: "card" | "header-image" | "split-image" | "minimal";
  readonly logo?: ThemeImage;
  readonly headerImage?: ThemeImage;
  readonly background?: ThemeBackground;
  readonly components?: ThemeComponents;
  readonly pages?: ThemePages;
  /** A pattern drawn from the colours, no file needed (W26). */
  readonly decoration?: { readonly pattern: ThemePattern };
  readonly finish?: ThemeFinish;
  /** Photo motion, effects and frames (AWK-143). */
  readonly photo?: ThemePhoto;
  /** Light, dark, or the device's choice (W26); dark uses darkColours. */
  readonly mode?: "light" | "dark" | "auto";
  readonly darkColours?: ThemeColours;
  /** How invitation emails follow the look (W26). */
  readonly email?: { readonly header?: "logo" | "band" | "plain" };
  /** How the PDF follows the look (W26): plain header for printing, numbered questions. */
  readonly pdf?: { readonly header?: "full" | "plain"; readonly numbered?: boolean };
  /** Page transitions and small movements (W56); full when not given. */
  readonly motion?: ThemeMotion;
  /** Single effects changed from the motion preset (W58). */
  readonly motionEffects?: ThemeMotionEffects;
}

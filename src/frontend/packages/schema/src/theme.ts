// SPDX-License-Identifier: Apache-2.0
// A survey's look as data (AWK-17, W10 rev. 2): the runner, the email renderer and the PDF renderer each map the same
// tokens; nothing here is web-only. Twin of Askwerk.Domain/Themes/ThemeTokens.cs.

/** A colour as "#rrggbb". */
export type ThemeColour = string;

/** A font: one of the self-hosted families, or a font file the organisation uploaded (asset id). */
export interface ThemeFont {
  readonly family: string;
  readonly asset?: string;
  /** Headings only (W56): set in capitals, e.g. condensed headlines of the Finish line look. */
  readonly uppercase?: boolean;
}

/** An uploaded image; the focal point (0–1 from the left and top) stays visible when the image is cropped. */
export interface ThemeImage {
  readonly asset: string;
  readonly focalX?: number;
  readonly focalY?: number;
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
export type ThemePattern = "none" | "confetti" | "dots" | "grid" | "waves" | "hills" | "stripes" | "mountains";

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

/** Finer settings of each part of a page (W26). Every field is optional; unset ones follow the main settings. */
export interface ThemeComponents {
  readonly question?: { readonly size?: ThemeSize; readonly font?: "heading" | "body"; readonly numbered?: boolean };
  /** The style is ThemeTokens.controls. */
  readonly choices?: { readonly columns?: "one" | "two" | "auto"; readonly selected?: SelectedStyle; readonly marker?: "round" | "check" | "none"; readonly other?: "inside" | "below" };
  /** The style is ThemeTokens.buttons. */
  readonly buttons?: { readonly width?: "auto" | "wide" | "full"; readonly align?: "split" | "end" | "centre" };
  readonly textFields?: { readonly style?: "boxes" | "underline" | "filled" };
  readonly rating?: { readonly size?: ThemeSize; readonly selected?: SelectedStyle };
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
  /** panel (W28): the content on the surface, or frosted over the background. */
  readonly questions?: { readonly width?: "narrow" | "normal" | "wide"; readonly cards?: boolean; readonly panel?: "solid" | "frosted" };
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
  /** ink (W56): filled with the text colour, for looks whose accent is too light to carry a button. */
  readonly buttons: "filled" | "outline" | "soft" | "ink";
  readonly controls: "boxes" | "pills" | "underline" | "tiles";
  readonly progress: "ruler" | "bar" | "steps" | "none";
  readonly layout: "card" | "header-image" | "split-image" | "minimal";
  readonly logo?: ThemeImage;
  readonly headerImage?: ThemeImage;
  readonly background?: ThemeBackground;
  readonly components?: ThemeComponents;
  readonly pages?: ThemePages;
  /** A pattern drawn from the colours, no file needed (W26). */
  readonly decoration?: { readonly pattern: ThemePattern };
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

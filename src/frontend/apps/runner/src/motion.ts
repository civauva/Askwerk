// SPDX-License-Identifier: AGPL-3.0-only
// Motion in the runner (W56, W58; AWK-87, AWK-94): page transitions through the browser's View Transitions, scrolling
// within the survey's own scroll container, and the single effects the look and the device allow. No library; only
// transform and opacity move.
import { motionEffectNames, motionEffects, motionPresets, type MotionEffectName, type MotionEffects, type ThemeMotion, type ThemeMotionEffects } from "@askwerk/schema";
import { createContext } from "react";
import { flushSync } from "react-dom";

/** The single effect the editor's Play runs (W58), as named in the preview's address (?play=…). */
export type PlayableEffect = MotionEffectName;

export const isPlayableEffect = (value: string | null | undefined): value is PlayableEffect => motionEffectNames.includes(value as PlayableEffect);

/** The effects the runner uses: the look's, or none when the device asks for reduced motion. */
export const Motion = createContext<MotionEffects>(motionPresets.full);

/**
 * The look's effects, unless the device asks for less. The editor's Play (W58) runs one effect on purpose: that one is
 * on, whatever the look or the device says, and the look's other effects stay as they are.
 */
export function motionFor(look: ThemeMotion | undefined, changes: ThemeMotionEffects | undefined, reducedMotion: boolean, play?: PlayableEffect): MotionEffects {
  const effects = motionEffects(look, changes);

  if (play !== undefined) {
    return { ...effects, ...(play === "pageChange" ? { pageChange: effects.pageChange === "off" ? "slide" : effects.pageChange } : { [play]: true }), ...(play === "moveOn" && { smoothScroll: true }) };
  }

  return reducedMotion ? motionPresets.none : effects;
}

/** How much longer or shorter every effect runs (W58): a factor for the stylesheet's --fx-speed. */
export const speedFactor = (effects: MotionEffects): number => (effects.speed === "relaxed" ? 1.4 : effects.speed === "brisk" ? 0.7 : 1);

/** The data attributes the stylesheets read: one per effect that is on. */
export function effectAttributes(effects: MotionEffects, play: boolean): Record<string, string> {
  const on = (name: string, value: boolean) => (value ? { [`data-fx-${name}`]: "on" } : {});

  return {
    "data-fx-page": effects.pageChange,
    ...on("rise", effects.rise),
    ...on("glow", effects.glow),
    ...on("feedback", effects.feedback),
    ...on("living", effects.living),
    ...on("burst", effects.burst),
    ...on("play", play),
  };
}

type ViewTransitionDocument = Document & { startViewTransition?: (update: () => void) => { ready?: Promise<unknown>; finished?: Promise<unknown> } | undefined };

/**
 * Changes the screen: with the View Transitions API the old page slides out and the new one in (back the other way),
 * or fades; without the API, or with page change off, it simply switches.
 */
export function changePage(effects: MotionEffects, back: boolean, update: () => void): void {
  const page = document as ViewTransitionDocument;

  if (effects.pageChange === "off" || typeof page.startViewTransition !== "function") {
    update();
    return;
  }

  page.documentElement.dataset.runTurn = effects.pageChange === "fade" ? "fade" : back ? "back" : "forward";
  page.documentElement.style.setProperty("--fx-speed", String(speedFactor(effects)));
  const transition = page.startViewTransition(() => flushSync(update));
  // A transition the browser skips (the viewport changed, another one started) still shows the new page; no error.
  transition?.ready?.catch(() => undefined);
  transition?.finished?.catch(() => undefined);
}

/** The element the survey scrolls in: the nearest scrolling parent, or the page itself. */
export function scrollContainerOf(element: Element): Element {
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;

    if ((overflow === "auto" || overflow === "scroll") && parent.scrollHeight > parent.clientHeight) {
      return parent;
    }
  }

  return document.scrollingElement ?? document.documentElement;
}

/**
 * Brings a question to the middle of the survey's scroll container. Only that container scrolls: scrollIntoView would
 * also scroll a page that embeds the survey.
 */
export function scrollToMiddle(element: HTMLElement, effects: MotionEffects): void {
  const container = scrollContainerOf(element);
  const page = container === document.scrollingElement || container === document.documentElement;
  const box = element.getBoundingClientRect();
  const view = page ? { top: 0, height: window.innerHeight } : { top: container.getBoundingClientRect().top, height: container.clientHeight };
  const top = container.scrollTop + box.top - view.top - Math.max(0, (view.height - box.height) / 2);

  container.scrollTo?.({ top, behavior: effects.smoothScroll ? "smooth" : "auto" });
}

/** The element nearest the middle of the view, among the given ones. */
export function nearestMiddle(elements: readonly HTMLElement[]): HTMLElement | undefined {
  const middle = window.innerHeight / 2;
  let best: HTMLElement | undefined;
  let distance = Number.POSITIVE_INFINITY;

  for (const element of elements) {
    const box = element.getBoundingClientRect();
    const away = Math.abs(box.top + box.height / 2 - middle);

    if (away < distance) {
      distance = away;
      best = element;
    }
  }

  return best;
}

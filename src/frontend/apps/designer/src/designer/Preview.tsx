// SPDX-License-Identifier: AGPL-3.0-only
import type { MotionEffectName } from "@askwerk/schema";
import { Menu, MenuItem, Icon } from "@askwerk/ui";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { DeviceSwitch, deviceWidth, ZoomBox, type Device } from "./ZoomBox";
/** The texts the preview needs; the designer's and the results' translators both have them. */
export type PreviewKey =
  | "preview"
  | "previewSidePanel"
  | "previewNewTab"
  | "previewPdf"
  | "previewResize"
  | "play"
  | "playOptions"
  | "previewBanner"
  | "previewWidth"
  | "previewPhone"
  | "previewDesktop"
  | "previewTablet"
  | "previewZoom"
  | "previewZoomIn"
  | "previewZoomOut"
  | "previewFit"
  | "previewRestart"
  | "previewClose"
  | "previewFrame"
  | "previewSaved";

type T = (key: PreviewKey) => string;

/** The draft as a printable PDF in a language (AWK-17 step 7). */
export const pdfUrl = (surveyId: string, language: string, host?: string) =>
  `/api/app/surveys/${encodeURIComponent(surveyId)}/pdf?language=${encodeURIComponent(language)}${host === undefined ? "" : `&host=${encodeURIComponent(host)}`}`;

/** Where the runner shows a survey's draft to the organisation's members (AWK-22, AWK-27); nothing is stored. */
const panelWidthKey = "askwerk.previewWidth";
const minPanelWidth = 360;
const maxPanelWidth = () => Math.max(minPanelWidth, (typeof window === "undefined" ? 1600 : window.innerWidth) - 120);
const clampWidth = (width: number) => Math.round(Math.min(Math.max(width, minPanelWidth), maxPanelWidth()));

/** The side panel's width: dragged or stepped with the arrow keys, and kept in this browser. */
function usePanelWidth() {
  const [width, setWidth] = useState(() => {
    try {
      const kept = Number(window.localStorage.getItem(panelWidthKey));
      return Number.isFinite(kept) && kept >= minPanelWidth ? clampWidth(kept) : 620;
    } catch {
      return 620;
    }
  });
  const [resizing, setResizing] = useState(false);
  const resize = (next: number | "start" | "end") => {
    if (next === "start" || next === "end") {
      setResizing(next === "start");
      return;
    }

    const clamped = clampWidth(next);
    setWidth(clamped);

    try {
      window.localStorage.setItem(panelWidthKey, String(clamped));
    } catch {
      // Without storage the width lasts until the page is left.
    }
  };

  return [width, resize, resizing] as const;
}

/** The panel's left edge: drag it, or focus it and use the arrow keys (Shift for bigger steps). */
function ResizeHandle({ label, width, onResize }: { label: string; width: number; onResize: (next: number | "start" | "end") => void }) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={minPanelWidth}
      aria-valuemax={maxPanelWidth()}
      tabIndex={0}
      className="designer-preview__resize"
      onPointerDown={(event) => {
        event.preventDefault();
        const handle = event.currentTarget;
        const startX = event.clientX;
        const startWidth = width;
        handle.setPointerCapture?.(event.pointerId);
        onResize("start");
        const move = (moved: PointerEvent) => onResize(startWidth + (startX - moved.clientX));
        const stop = () => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", stop);
          handle.removeEventListener("pointercancel", stop);
          onResize("end");
        };
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", stop);
        handle.addEventListener("pointercancel", stop);
      }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 80 : 20;
        const next = event.key === "ArrowLeft" ? width + step : event.key === "ArrowRight" ? width - step : event.key === "Home" ? maxPanelWidth() : event.key === "End" ? minPanelWidth : null;

        if (next !== null) {
          event.preventDefault();
          onResize(next);
        }
      }}
    />
  );
}

/** Play in a tab of its own: the app's preview page, with the same bar as the side panel. */
export function playUrl(surveyId: string): string {
  return `/surveys/${encodeURIComponent(surveyId)}/play`;
}

export const previewUrl = (surveyId: string, play?: MotionEffectName) => `/s/${encodeURIComponent(surveyId)}?preview${play === undefined ? "" : `&play=${play}`}`;

/** A run of one motion effect in the preview (W58); a new nonce plays it again. */
export type PlayRun = { readonly effect: MotionEffectName; readonly nonce: number };

/**
 * Play ▾ in the top bar (W9 B, W58): the survey in a side panel, a new tab or as PDF; below, each motion effect, played
 * once in the preview where it shows.
 */
/** Where Play opens the preview: the person's own setting under Account → Preferences; a new tab unless they chose otherwise. */
export const PlayOpens = createContext<"tab" | "panel">("tab");

export function PreviewMenu({ t, onSidePanel, onNewTab, onPdf }: { t: T; onSidePanel: () => void; onNewTab: () => void; onPdf: () => void }) {
  // A split button: Play opens the preview at once, where the person chose; ▾ beside it holds every way.
  const opens = useContext(PlayOpens);

  return (
    <span className="designer-split">
      <button type="button" className="designer-button designer-button--quiet designer-button--play" {...(opens === "panel" && { "aria-keyshortcuts": "Control+Shift+P" })} onClick={opens === "panel" ? onSidePanel : onNewTab}>
        <Icon name="play" size={14} />
        {t("play")}
      </button>
    <Menu
      label={t("play")}
      trigger={(props) => (
        <button type="button" className="designer-button designer-button--quiet designer-split__more" aria-label={t("playOptions")} {...props}>
          <span aria-hidden="true">▾</span>
        </button>
      )}
    >
      <MenuItem onSelect={onSidePanel} hint={<kbd className="designer-kbd">Ctrl Shift P</kbd>}>
        {t("previewSidePanel")}
      </MenuItem>
      <MenuItem onSelect={onNewTab} hint="↗">
        {t("previewNewTab")}
      </MenuItem>
      <MenuItem onSelect={onPdf} hint="↓">
        {t("previewPdf")}
      </MenuItem>
    </Menu>
    </span>
  );
}

/** What Look shows in the docked Preview besides the web (W26): the invitation email and the PDF, after each save. */
export type PreviewViews = {
  readonly labels: {
    readonly web: string;
    readonly email: string;
    readonly pdf: string;
    readonly shows: string;
    readonly emailFrame: string;
    readonly pdfFrame: string;
    /** "Page 2 of 4" in the stage bar (W32). */
    readonly pageOf: (page: number, pages: number) => string;
    readonly welcome: string;
    readonly thanks: string;
    readonly newTab: string;
  };
  readonly email?: () => Promise<string>;
  readonly pdf: string;
  /** Changes after each save, so the email and PDF are drawn again. */
  readonly saves: number;
  /** Beside Look (W46 A, AWK-72): a click in the preview edits the look, or the preview works like the survey. */
  readonly mode?: { readonly value: "edit" | "try"; readonly onChange: (mode: "edit" | "try") => void; readonly labels: { readonly group: string; readonly edit: string; readonly try: string } };
};

/** Where the runner in the frame is, as it tells the Preview (W32): a page of so many, the welcome or the end. */
type Place = { readonly at: number | "welcome" | "end"; readonly pages: number };

/**
 * The draft in the real runner beside the designer, at phone, tablet or desktop width (W9 B, M5 B). The one place to
 * see the survey: over the editor, or docked in Look (W26, W32) as the stage beside the settings, with the look being
 * edited sent to its frame.
 */
export function PreviewPanel({
  t,
  surveyId,
  onClose,
  approval,
  docked = false,
  page = false,
  title,
  frameRef,
  onFrameLoad,
  views,
  play,
}: {
  t: T;
  surveyId: string;
  /** Play (W58): the frame loads again and runs this effect once. */
  play?: PlayRun | null;
  /** The side panel's ×; a page of its own (Play in a new tab) has none. */
  onClose?: () => void;
  /** Play in a tab of its own: the same bar, filling the window, with the survey's title. */
  page?: boolean;
  title?: string;
  /** Approve… (AWK-28, W16 A). */
  approval?: ReactNode;
  docked?: boolean;
  frameRef?: Ref<HTMLIFrameElement>;
  onFrameLoad?: () => void;
  views?: PreviewViews;
}) {
  const [device, setDevice] = useState<Device>("desktop");
  const [width, resize, resizing] = usePanelWidth();
  // A new key loads the runner again: Restart starts from the welcome page with the last saved draft.
  const [run, setRun] = useState(0);
  const [view, setView] = useState<"web" | "email" | "pdf">("web");
  const [email, setEmail] = useState<string | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const setFrame = (element: HTMLIFrameElement | null) => {
    frame.current = element;

    if (typeof frameRef === "function") {
      frameRef(element);
    } else if (frameRef !== null && frameRef !== undefined) {
      (frameRef as { current: HTMLIFrameElement | null }).current = element;
    }
  };

  useEffect(() => {
    if (view === "email" && views?.email !== undefined) {
      views.email().then(setEmail, () => setEmail(""));
    }
  }, [view, views?.email, views?.saves]);

  // The runner in the frame says where it is, for "Page 2 of 4" in the bar.
  useEffect(() => {
    const received = (event: MessageEvent) => {
      const data = event.data as { type?: string; at?: unknown; pages?: unknown } | null;

      if (event.origin === window.location.origin && event.source === frame.current?.contentWindow && data?.type === "askwerk:preview-page" && typeof data.pages === "number") {
        setPlace({ at: data.at === "end" || typeof data.at === "number" ? data.at : "welcome", pages: data.pages });
      }
    };
    window.addEventListener("message", received);

    return () => window.removeEventListener("message", received);
  }, []);

  // The side panel (AWK-99): the editor's work makes room for it, Escape closes it, and the focus goes back to where
  // the panel was opened from, or to Play.
  const side = !docked && !page && onClose !== undefined;
  const panel = useRef<HTMLElement>(null);
  const [opener] = useState(() => (typeof document === "undefined" ? null : document.activeElement));
  const latestClose = useRef(onClose);
  latestClose.current = onClose;
  const close = useRef(() => {
    latestClose.current?.();
    const back = opener instanceof HTMLElement && opener !== document.body && opener.isConnected ? opener : document.querySelector<HTMLElement>(".designer-button--play");
    back?.focus();
  }).current;

  useEffect(() => {
    const host = side ? panel.current?.closest<HTMLElement>(".designer") : null;

    if (host === null || host === undefined) {
      return undefined;
    }

    // Where the rest is too narrow for the outline, canvas and inspector, the outline steps aside until it closes.
    const fit = () => {
      host.style.setProperty("--designer-preview-width", `${width}px`);
      host.toggleAttribute("data-preview-tight", host.clientWidth - width < 900);
    };

    fit();
    window.addEventListener("resize", fit);

    return () => {
      window.removeEventListener("resize", fit);
      host.style.removeProperty("--designer-preview-width");
      host.removeAttribute("data-preview-tight");
    };
  }, [side, width]);


  useEffect(() => {
    if (!side) {
      return undefined;
    }

    // Popups stop their own Escape; an open dialog keeps it.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && document.querySelector(".aw-dialog, [role='alertdialog'], [role='dialog'][aria-modal='true']") === null
) {
        close();
      }
    };

    document.addEventListener("keydown", onKeyDown);

    return () => document.removeEventListener("keydown", onKeyDown);
  }, [side, close]);

  const goto = (target: "welcome" | "end") => frame.current?.contentWindow?.postMessage({ type: "askwerk:goto", target }, window.location.origin);
  const zoomTexts = { zoom: t("previewZoom"), zoomIn: t("previewZoomIn"), zoomOut: t("previewZoomOut"), fit: t("previewFit") };
  const devices = <DeviceSwitch label={t("previewWidth")} texts={{ phone: t("previewPhone"), tablet: t("previewTablet"), desktop: t("previewDesktop") }} value={device} onChange={setDevice} />;
  const shown = (
    <>
      {view === "web" && <iframe ref={setFrame} key={`${run}-${play?.nonce ?? 0}`} title={t("previewFrame")} src={previewUrl(surveyId, play?.effect)} onLoad={onFrameLoad} />}
      {view === "email" && views !== undefined && <iframe key={`email-${views.saves}`} title={views.labels.emailFrame} sandbox="" srcDoc={email ?? ""} />}
      {view === "pdf" && views !== undefined && <iframe key={`pdf-${views.saves}`} title={views.labels.pdfFrame} src={views.pdf} />}
    </>
  );

  if (docked) {
    // The stage bar (W32): what to show, at which width, where the survey is, and the survey in a tab of its own.
    const bar = (
      <>
        {views !== undefined && (
          <span className="aw-stage__seg" role="group" aria-label={views.labels.shows}>
            <button type="button" aria-pressed={view === "web"} onClick={() => setView("web")}>
              {views.labels.web}
            </button>
            {views.email !== undefined && (
              <button type="button" aria-pressed={view === "email"} onClick={() => setView("email")}>
                {views.labels.email}
              </button>
            )}
            <button type="button" aria-pressed={view === "pdf"} onClick={() => setView("pdf")}>
              {views.labels.pdf}
            </button>
          </span>
        )}
        {devices}
        <span className="aw-stage__grow" />
        {views !== undefined && view === "web" && (
          <span className="aw-stage__pages">
            {place !== null && typeof place.at === "number" && `${views.labels.pageOf(place.at, place.pages)} · `}
            <button type="button" className="aw-stage__link" aria-current={place?.at === "welcome" ? "page" : undefined} onClick={() => goto("welcome")}>
              {views.labels.welcome}
            </button>
            {" · "}
            <button type="button" className="aw-stage__link" aria-current={place?.at === "end" ? "page" : undefined} onClick={() => goto("end")}>
              {views.labels.thanks}
            </button>
          </span>
        )}
        {views?.mode !== undefined && view === "web" && (
          <span className="aw-stage__mode" role="group" aria-label={views.mode.labels.group}>
            <button type="button" aria-pressed={views.mode.value === "edit"} onClick={() => views.mode?.onChange("edit")}>
              <Icon name="square-pen" size={14} />
              {views.mode.labels.edit}
            </button>
            <button type="button" aria-pressed={views.mode.value === "try"} onClick={() => views.mode?.onChange("try")}>
              <Icon name="play" size={14} />
              {views.mode.labels.try}
            </button>
          </span>
        )}
        {views !== undefined && (
          <button type="button" className="aw-stage__button" onClick={() => window.open(playUrl(surveyId), "_blank", "noopener")}>
            <span aria-hidden="true">↗</span> {views.labels.newTab}
          </button>
        )}
      </>
    );

    return (
      <aside className="designer-preview designer-preview--docked" aria-label={t("preview")}>
        <ZoomBox texts={zoomTexts} bar={bar} width={deviceWidth(device)}>
          {shown}
        </ZoomBox>
      </aside>
    );
  }

  return (
    <aside
      ref={panel}
      className={`designer-preview${page ? " designer-preview--page" : ""}${resizing ? " designer-preview--resizing" : ""}`}
      aria-label={t("preview")}
      style={page ? undefined : { width: `min(${width}px, 100vw)` }}
    >
      {!page && <ResizeHandle label={t("previewResize")} width={width} onResize={resize} />}
      <div className="designer-preview__head">
        {page && title !== undefined && title !== "" && <h1 className="designer-preview__title">{title}</h1>}
        <span className="designer-preview__tag">{t("previewBanner")}</span>
        <span className="designer-bar__grow" />
        {approval}
        {onClose !== undefined && (
          <button type="button" className="designer-preview__close" aria-label={t("previewClose")} onClick={close}>

            ×
          </button>
        )}
        <span className="designer-preview__tools">
          {devices}
          <button type="button" className="designer-button designer-button--quiet" onClick={() => setRun((current) => current + 1)}>
            {t("previewRestart")}
          </button>
          <span className="designer-note">{t("previewSaved")}</span>
        </span>
      </div>
      <div className="designer-preview__stage">
        <ZoomBox texts={zoomTexts} width={deviceWidth(device)}>
          {shown}
        </ZoomBox>
      </div>
    </aside>
  );
}


// SPDX-License-Identifier: AGPL-3.0-only
// A response as the person saw it (W77, AWK-139): the survey's own pages, drawn by the runner read-only.
import type { ResponseSeen, ResultsClient } from "@askwerk/app-client";
import type { Locale } from "@askwerk/schema";
import { Skeleton, Tabs } from "@askwerk/ui";
import { useEffect, useRef, useState } from "react";
import { LoadFailed } from "../shell/failure";
import type { ResultsMessageKey } from "./messages";

type T = (key: ResultsMessageKey, values?: Record<string, string | number>) => string;

export type ResponseView = "answers" | "seen";

const viewKey = "askwerk.results.responseView";

/** Answers or As they saw it (W77): the choice stays for the next response, and the next visit. */
export function useResponseView(): [ResponseView, (view: ResponseView) => void] {
  const [view, setView] = useState<ResponseView>(() => (readView() === "seen" ? "seen" : "answers"));

  return [
    view,
    (next) => {
      setView(next);

      try {
        localStorage.setItem(viewKey, next);
      } catch {
        // Private windows may refuse; the choice then lasts while the page is open.
      }
    },
  ];
}

function readView(): string | null {
  try {
    return localStorage.getItem(viewKey);
  } catch {
    return null;
  }
}

export function ResponseViewSwitch({ t, view, onChange }: { t: T; view: ResponseView; onChange: (view: ResponseView) => void }) {
  return (
    <div className="results-view-switch">
      <Tabs label={t("responseView")} tabs={[["answers", t("viewAnswers")], ["seen", t("viewSeen")]]} value={view} onChange={onChange} />
    </div>
  );
}

/**
 * The runner's page for the response, as tall as its pages (W77): the pane scrolls, never the frame inside it.
 * The runner is on the same address, so the frame's height follows its page.
 */
export function SeenFrame({ t, surveyId, responseId, page, phone = false }: { t: T; surveyId: string; responseId: string; page?: string | undefined; phone?: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(160);
  const src = `/s/${encodeURIComponent(surveyId)}?seen=${encodeURIComponent(responseId)}${page === undefined ? "" : `&page=${encodeURIComponent(page)}`}`;

  useEffect(() => {
    let observer: ResizeObserver | undefined;
    const element = frame.current;
    const follow = () => {
      observer?.disconnect();
      const body = element?.contentDocument?.body;

      if (body === undefined || body === null || typeof ResizeObserver === "undefined") {
        return;
      }

      observer = new ResizeObserver(() => setHeight(Math.max(160, Math.ceil(body.scrollHeight))));
      observer.observe(body);
    };
    element?.addEventListener("load", follow);

    return () => {
      element?.removeEventListener("load", follow);
      observer?.disconnect();
    };
  }, [src]);

  return (
    <div className={`results-seen${phone ? " results-seen--phone" : ""}`}>
      <iframe ref={frame} key={src} className="results-seen__frame" title={t("seenFrame")} src={src} style={{ height }} />
    </div>
  );
}

/**
 * Full size (W77 B): wide over the list, page by page, the pages listed on the left with when each was saved, at the
 * size of a computer or a phone. Escape or ✕ goes back to the pane.
 */
export function SeenFull({
  t,
  locale,
  client,
  surveyId,
  responseId,
  heading,
  onClose,
}: {
  t: T;
  locale: Locale;
  client: ResultsClient;
  surveyId: string;
  responseId: string;
  /** The person's name, or the response's status line for an anonymous one. */
  heading: { title: string; line: string };
  onClose: () => void;
}) {
  const [seen, setSeen] = useState<ResponseSeen | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [page, setPage] = useState<string | undefined>(undefined);
  const [size, setSize] = useState<"computer" | "phone">("computer");
  const dialog = useRef<HTMLDivElement>(null);
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

  useEffect(() => {
    let current = true;
    setSeen(null);
    client.responseSeen(surveyId, responseId).then(
      (answer) => {
        if (current) {
          setSeen(answer);
          setPage(answer.pages.find((each) => each.state === "shown")?.id);
        }
      },
      (error: unknown) => current && setFailed(error ?? new Error("seen")),
    );

    return () => {
      current = false;
    };
  }, [client, surveyId, responseId]);

  useEffect(() => dialog.current?.focus(), []);

  const shown = seen?.pages.filter((each) => each.state === "shown") ?? [];
  const at = shown.findIndex((each) => each.id === page);
  const number = (id: string) => (seen?.pages.findIndex((each) => each.id === id) ?? 0) + 1;

  return (
    <div
      ref={dialog}
      className="results-seen-full"
      role="dialog"
      aria-modal="true"
      aria-label={t("seenFrame")}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          // Back to the pane, not closing the pane as well.
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <nav className="results-seen-full__pages" aria-label={t("seenPages")}>
        <h2>{heading.title}</h2>
        <p className="results-card__muted">{heading.line}</p>
        {seen === null ? (
          failed === null && <Skeleton width="80%" height="14px" />
        ) : (
          <ol>
            {seen.pages.map((each) => (
              <li key={each.id}>
                {each.state === "shown" ? (
                  <button type="button" aria-current={each.id === page ? "page" : undefined} onClick={() => setPage(each.id)}>
                    <span>{each.title ? `${number(each.id)} · ${each.title}` : `${number(each.id)}`}</span>
                    {each.savedAt !== null && <time dateTime={each.savedAt}>{time.format(new Date(each.savedAt))}</time>}
                  </button>
                ) : (
                  <span className="results-seen-full__off">
                    <span>{each.title ? `${number(each.id)} · ${each.title}` : `${number(each.id)}`}</span>
                    <span>{each.state === "skipped" ? t("seenSkipped") : "—"}</span>
                  </span>
                )}
              </li>
            ))}
            {seen.response.status === "complete" && (
              <li>
                <span className="results-seen-full__end">
                  <span>{t("seenEnd")}</span>
                  {seen.completedAt != null && <time dateTime={seen.completedAt}>{time.format(new Date(seen.completedAt))}</time>}
                </span>
              </li>
            )}
          </ol>
        )}
      </nav>
      <div className="results-seen-full__main">
        <div className="results-seen-full__bar">
          <Tabs label={t("seenSize")} tabs={[["computer", t("onComputer")], ["phone", t("onPhone")]]} value={size} onChange={setSize} />
          <span className="designer-bar__grow" />
          <button type="button" className="results-icon" aria-label={t("previousPage")} disabled={at <= 0} onClick={() => setPage(shown[at - 1]?.id)}>
            ‹
          </button>
          <button type="button" className="results-icon" aria-label={t("nextPage")} disabled={at < 0 || at >= shown.length - 1} onClick={() => setPage(shown[at + 1]?.id)}>
            ›
          </button>
          <button type="button" className="results-icon" aria-label={t("close")} onClick={onClose}>
            ✕
          </button>
        </div>
        {failed !== null ? (
          <LoadFailed title={t("seenNotLoaded")} caught={failed} locale={locale} />
        ) : (
          page !== undefined && <SeenFrame t={t} surveyId={surveyId} responseId={responseId} page={page} phone={size === "phone"} />
        )}
      </div>
    </div>
  );
}

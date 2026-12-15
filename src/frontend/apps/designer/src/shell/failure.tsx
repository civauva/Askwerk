// SPDX-License-Identifier: AGPL-3.0-only
import "./failure.css";
import { ApiError } from "@askwerk/app-client";
import { createTranslator, type Locale } from "@askwerk/schema";
import { ToastProvider, useToast } from "@askwerk/ui";
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { failureMessages, type FailureMessageKey } from "./failureMessages";

/** The reference people see and give their administrator: the first 8 characters of the request's trace (W71). */
export function referenceOf(traceId: string | undefined | null): string | undefined {
  return traceId === undefined || traceId === null || traceId.length < 8 ? undefined : traceId.slice(0, 8).toUpperCase();
}

/** Why something failed, in plain words: the code's sentence, a page's own sentence for it, or the general one. */
export interface Reason {
  text: string;
  reference: string | undefined;
  /** The server could not be reached at all. */
  unreachable: boolean;
  /** The server's code, if it gave one. */
  code: string | undefined;
}

/**
 * The reason for a failure (W71, AWK-129). A page may give its own sentence for a code (own); otherwise every code
 * the server sends has one; an unknown code, a server error or anything else gets the general sentence.
 */
export function reasonOf(caught: unknown, locale: Locale, own: Partial<Record<string, string>> = {}): Reason {
  const t = createTranslator(failureMessages, locale);
  const error = caught instanceof ApiError ? caught : undefined;
  const reference = referenceOf(error?.traceId);
  const code = typeof error?.problem.code === "string" ? error.problem.code : validationCode(error?.problem.errors);

  if (error?.status === 0) {
    return { text: t("unreachable"), reference, unreachable: true, code: undefined };
  }

  if (error !== undefined && error.status >= 500) {
    return { text: error.status === 503 ? t("starting") : t("general"), reference, unreachable: false, code: undefined };
  }

  if (code !== undefined && own[code] !== undefined) {
    return { text: own[code]!, reference, unreachable: false, code };
  }

  if (code !== undefined && code in failureMessages.en) {
    return { text: t(code as FailureMessageKey), reference, unreachable: false, code };
  }

  return { text: error?.status === 403 ? t("notAllowed") : t("general"), reference, unreachable: false, code };
}

// A validation problem names its codes per field: { file: ["no-rows"] }; the first is the reason.
function validationCode(errors: unknown): string | undefined {
  if (typeof errors !== "object" || errors === null) {
    return undefined;
  }

  const first = Object.values(errors as Record<string, unknown>).flatMap((value) => (Array.isArray(value) ? value : []))[0];

  return typeof first === "string" && /^[a-z0-9][a-z0-9.-]*$/.test(first) ? first : undefined;
}

export interface FailOptions {
  /** The page's own sentence for a code, where it can say more than the general one. */
  reasons?: Partial<Record<string, string>>;
  /** One obvious next step. */
  action?: { label: string; onSelect: () => void };
  /** The obvious next step for one code, e.g. not-published: Go to Status. */
  actions?: Partial<Record<string, { label: string; onSelect: () => void }>>;
  /** What "Try again" does when the server could not be reached. */
  retry?: () => void;
}

export interface Failures {
  /** Shows an error toast: what failed (title), why, and the reference. */
  fail: (title: string, caught: unknown, options?: FailOptions) => void;
  /** Shows a short success toast. */
  done: (title: string, text?: string) => void;
  /** The reason as text, for a page that cannot show its content at all. */
  reason: (caught: unknown, reasons?: Partial<Record<string, string>>) => Reason;
}

const LocaleContext = createContext<Locale>("en");

/** The toasts of the app in the person's language (W71); the shell and embedded pages wrap their pages in it. */
export function FailureProvider({ locale, children, writeClipboard }: { locale: Locale; children: ReactNode; writeClipboard?: (text: string) => Promise<void> }) {
  const t = createTranslator(failureMessages, locale);
  const texts = useMemo(() => ({ close: t("close"), reference: t("reference"), copy: t("copy"), copied: t("copied") }), [t]);

  return (
    <LocaleContext.Provider value={locale}>
      <ToastProvider texts={texts} {...(writeClipboard === undefined ? {} : { writeClipboard })}>
        {children}
      </ToastProvider>
    </LocaleContext.Provider>
  );
}

/** Toasts for failures and successes (W71). Outside a FailureProvider nothing shows. */
export function useFailure(): Failures {
  const show = useToast();
  const locale = useContext(LocaleContext);

  const fail = useCallback(
    (title: string, caught: unknown, options: FailOptions = {}) => {
      const t = createTranslator(failureMessages, locale);
      const why = reasonOf(caught, locale, options.reasons);
      const action = why.unreachable && options.retry !== undefined ? { label: t("tryAgain"), onSelect: options.retry } : ((why.code === undefined ? undefined : options.actions?.[why.code]) ?? options.action);

      show({
        kind: "error",
        title: why.unreachable ? t("unreachableTitle") : title,
        text: why.text,
        ...(why.reference === undefined ? {} : { reference: why.reference }),
        ...(action === undefined ? {} : { action }),
      });
    },
    [show, locale],
  );

  const done = useCallback((title: string, text?: string) => show({ kind: "done", title, ...(text === undefined ? {} : { text }) }), [show]);
  const reason = useCallback((caught: unknown, reasons?: Partial<Record<string, string>>) => reasonOf(caught, locale, reasons), [locale]);

  return useMemo(() => ({ fail, done, reason }), [fail, done, reason]);
}

/**
 * A page or part that could not load at all (W71): what did not load, why, and the reference, in place of its content.
 * Takes the locale itself, so it also works on pages outside the shell (sign-in, setup, joining).
 */
export function LoadFailed({ title, caught, locale, reasons, className }: { title: string; caught: unknown; locale: Locale; reasons?: Partial<Record<string, string>>; className?: string }) {
  const t = createTranslator(failureMessages, locale);
  const why = reasonOf(caught, locale, reasons);

  return (
    <div className={className === undefined ? "load-failed" : `load-failed ${className}`} role="alert">
      <strong>{why.unreachable ? t("unreachableTitle") : title}</strong> <span>{why.text}</span>
      {why.reference !== undefined && (
        <span className="load-failed__reference">
          {t("reference")} <code>{why.reference}</code>
        </span>
      )}
    </div>
  );
}

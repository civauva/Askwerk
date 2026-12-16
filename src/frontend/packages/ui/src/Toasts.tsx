// SPDX-License-Identifier: AGPL-3.0-only
import { copyText } from "./copyText";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

/** One toast (W71, AWK-129): an error that says why and stays, or a short success that goes away. */
export interface Toast {
  kind: "error" | "done";
  /** What failed or happened, e.g. "The people were not added". */
  title: string;
  /** Why, and what to do. */
  text?: string;
  /** The reference people give their administrator: the start of the request's trace. */
  reference?: string;
  /** One obvious next step, e.g. "Go to Status". */
  action?: { label: string; onSelect: () => void };
}

/** The toast stack's own words, in the person's language. */
export interface ToastTexts {
  close: string;
  reference: string;
  copy: string;
  copied: string;
}

interface Shown extends Toast {
  id: number;
}

const ToastContext = createContext<((toast: Toast) => void) | null>(null);

/** How long a success stays. */
export const doneToastMs = 5000;

/**
 * The toast stack in the bottom right (W71): errors stay until closed, a success closes itself after 5 seconds; the
 * same toast twice shows once; newest at the bottom.
 */
export function ToastProvider({ texts, children, writeClipboard = copyText }: { texts: ToastTexts; children: ReactNode; writeClipboard?: (text: string) => Promise<void> }) {
  const [toasts, setToasts] = useState<Shown[]>([]);
  const next = useRef(1);

  const show = useCallback((toast: Toast) => {
    setToasts((before) => {
      const same = before.find((shown) => shown.kind === toast.kind && shown.title === toast.title && shown.text === toast.text);

      // The same error again keeps the one shown, with the newest reference.
      return same !== undefined ? before.map((shown) => (shown === same ? { ...shown, ...toast } : shown)) : [...before, { ...toast, id: next.current++ }].slice(-4);
    });
  }, []);

  const close = useCallback((id: number) => setToasts((before) => before.filter((shown) => shown.id !== id)), []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toasts.length > 0 && (
        <div className="aw-toasts">
          {toasts.map((toast) => (
            <ToastView key={toast.id} toast={toast} texts={texts} onClose={() => close(toast.id)} writeClipboard={writeClipboard} />
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

function ToastView({ toast, texts, onClose, writeClipboard }: { toast: Shown; texts: ToastTexts; onClose: () => void; writeClipboard: (text: string) => Promise<void> }) {
  const [copied, setCopied] = useState(false);
  // The stack renders again for every toast; the timer belongs to this one.
  const closing = useRef(onClose);
  closing.current = onClose;

  useEffect(() => {
    if (toast.kind !== "done") {
      return undefined;
    }

    const timer = setTimeout(() => closing.current(), doneToastMs);

    return () => clearTimeout(timer);
  }, [toast.kind, toast.id]);

  return (
    <div className={`aw-toast aw-toast--${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}>
      <button type="button" className="aw-toast__close" aria-label={texts.close} onClick={onClose}>
        ✕
      </button>
      <strong className="aw-toast__title">{toast.title}</strong>
      {toast.text !== undefined && <p className="aw-toast__text">{toast.text}</p>}
      {toast.action !== undefined && (
        <button
          type="button"
          className="aw-toast__action"
          onClick={() => {
            toast.action!.onSelect();
            onClose();
          }}
        >
          {toast.action.label}
        </button>
      )}
      {toast.reference !== undefined && (
        <p className="aw-toast__reference">
          {texts.reference} <code>{toast.reference}</code> ·{" "}
          <button type="button" className="aw-toast__copy" onClick={() => void writeClipboard(toast.reference!).then(() => setCopied(true), () => undefined)}>
            {copied ? texts.copied : texts.copy}
          </button>
        </p>
      )}
    </div>
  );
}

/** Shows a toast; outside a ToastProvider (a page used alone) nothing shows. */
export function useToast(): (toast: Toast) => void {
  const show = useContext(ToastContext);

  return useMemo(() => show ?? (() => undefined), [show]);
}

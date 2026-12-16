// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Puts text on the clipboard (AWK-130). Browsers offer `navigator.clipboard` only on https and localhost; an
 * installation reached over plain http (a stage server, an intranet address) has none, so Copy did nothing there.
 * Then a hidden text box is selected and copied the older way, which works on http too.
 */
export function copyText(text: string): Promise<void> {
  if (window.isSecureContext && navigator.clipboard !== undefined) {
    return navigator.clipboard.writeText(text).catch(() => copyBySelection(text));
  }

  return copyBySelection(text);
}

function copyBySelection(text: string): Promise<void> {
  const box = document.createElement("textarea");
  box.value = text;
  box.setAttribute("readonly", "");
  box.setAttribute("aria-hidden", "true");
  box.style.position = "fixed";
  box.style.top = "0";
  box.style.left = "0";
  box.style.opacity = "0";
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  document.body.append(box);
  box.select();

  try {
    // execCommand is deprecated but the only copy that works outside a secure context.
    const copied = document.execCommand("copy");

    return copied ? Promise.resolve() : Promise.reject(new Error("The browser did not copy."));
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error("The browser did not copy."));
  } finally {
    box.remove();
    focused?.focus();
  }
}

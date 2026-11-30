// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef } from "react";

/**
 * Gives the focus back to what opened a dialog once it closes (AWK-99). The shared Dialog looks for it only after the
 * dialog's own autofocus moved the focus inside, so it lands on the page's heading instead; this remembers the opener
 * while it still has the focus, and returns to it after the dialog is gone. Nothing happens when the opener went too.
 */
export function useFocusBack(open: boolean): void {
  const opener = useRef<Element | null>(null);
  const wasOpen = useRef(open);

  // Read while rendering the change that opens it: the button that was pressed still has the focus.
  if (open && !wasOpen.current && typeof document !== "undefined") {
    opener.current = document.activeElement;
  }

  useEffect(() => {
    if (wasOpen.current && !open && opener.current instanceof HTMLElement && opener.current !== document.body && opener.current.isConnected) {
      opener.current.focus();
    }

    wasOpen.current = open;
  }, [open]);
}

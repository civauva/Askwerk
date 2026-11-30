// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from "react";

/** Shows its content but lets nothing in it be changed (AWK-95): every field and button inside is disabled. */
export function Locked({ locked, children }: { locked: boolean; children: ReactNode }) {
  return locked ? (
    <fieldset className="survey-locked" disabled>
      {children}
    </fieldset>
  ) : (
    children
  );
}

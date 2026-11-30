// SPDX-License-Identifier: AGPL-3.0-only
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ContactsOff } from "./ContactsPage";

afterEach(cleanup);

describe("ContactsOff (W59)", () => {
  it("points an organisation to its own switch", () => {
    render(<ContactsOff locale="en" />);

    expect(screen.getByText("Contacts are off for this organisation. Administration → Organisation switches them on.")).toBeTruthy();
  });

  it("tells a customer that its partner decides, not a switch it cannot use (AWK-100)", () => {
    render(<ContactsOff locale="de" partner="Northwind Partners GmbH" />);

    expect(screen.getByText("Kontakte sind für diese Organisation ausgeschaltet. Das entscheidet Northwind Partners GmbH; bitten Sie dort darum, sie einzuschalten.")).toBeTruthy();
    expect(screen.queryByText(/Administration →/)).toBeNull();
  });
});

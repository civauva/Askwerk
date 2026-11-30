// SPDX-License-Identifier: AGPL-3.0-only
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PageBar } from "./PageBar";

afterEach(cleanup);

describe("PageBar (AWK-90): the bar names the page", () => {
  it("makes the current page the page's one level-1 heading, the pages below repeat no title", () => {
    render(<PageBar path={[{ place: "administration" }]} title="Contacts" />);

    const heading = screen.getByRole("heading", { level: 1, name: "Contacts" });
    expect(heading.className).toBe("survey-bar__place");
    expect(heading.getAttribute("aria-current")).toBe("page");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });
});

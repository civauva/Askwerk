// SPDX-License-Identifier: AGPL-3.0-only
// Controls in grid rows keep space above and below (AWK-80): a cell pads 6 px above and below, and the shared
// controls take a compact 26 px in a row, so a 40 px row still shows its lines clear of them.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ComboBox, DataGrid, dataGridTexts, RowTools, type DataGridColumn } from "./index";

const tokens = Object.values(import.meta.glob<string>("./tokens.css", { eager: true, import: "default", query: "?raw" }))[0] ?? "";

type Member = { id: string; name: string };

const columns: DataGridColumn<Member>[] = [
  { key: "name", header: "Name", cell: (member) => member.name, phone: "title" },
  {
    key: "role",
    header: "Role",
    cell: (member) => <ComboBox labelledBy="role-label" options={[{ value: "admin", label: "Admin" }]} value="admin" onChange={() => {}} texts={{ choose: "Choose" }} id={`role-${member.id}`} />,
  },
  { key: "remove", header: "Remove", align: "end", cell: (member) => <RowTools label={member.name} tools={[{ icon: "user-x", label: "Remove", name: `Remove ${member.name}`, danger: true, onClick: () => {} }]} /> },
];

beforeEach(() => {
  const style = document.createElement("style");
  style.textContent = tokens;
  document.head.append(style);
});

afterEach(() => {
  cleanup();
  document.head.querySelectorAll("style").forEach((style) => style.remove());
});

function renderGrid() {
  render(
    <>
      <span id="role-label">Role</span>
      <DataGrid label="Members" columns={columns} rows={[{ id: "m1", name: "Ben Huber" }]} rowKey={(member) => member.id} texts={dataGridTexts("en")} />
    </>,
  );
}

describe("controls in grid rows", () => {
  it("pads every cell 6 px above and below", () => {
    renderGrid();

    const cell = screen.getAllByRole("gridcell")[0]!;

    expect(getComputedStyle(cell).paddingTop).toBe("6px");
    expect(getComputedStyle(cell).paddingBottom).toBe("6px");
  });

  it("gives a combo box in a row the compact 26 px height", () => {
    renderGrid();

    expect(getComputedStyle(screen.getByRole("button", { name: "Role Admin" })).height).toBe("26px");
  });

  it("gives row tools the compact 26 px height", () => {
    renderGrid();

    expect(getComputedStyle(screen.getByRole("button", { name: "Remove Ben Huber" }).parentElement!).height).toBe("26px");
  });
});

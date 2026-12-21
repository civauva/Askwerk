// SPDX-License-Identifier: AGPL-3.0-only
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Checkbox, ConfirmDialog, Dialog, DialogActions, Field, Menu, MenuItem, MenuLink, MenuSeparator, Notice, RadioGroup, Switch, Tabs } from "./index";
import { expectNoAxeViolations } from "./testing";

afterEach(cleanup);

describe("Dialog (W20 1)", () => {
  it("gives the focus back to the button that opened it, also when Cancel has the focus first", () => {
    function Opener() {
      const [open, setOpen] = useState(false);

      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Revoke</button>
          {open && <ConfirmDialog title="Revoke" text="Sure?" confirm="Revoke" cancel="Cancel" onConfirm={() => setOpen(false)} onCancel={() => setOpen(false)} />}
        </>
      );
    }

    render(<Opener />);
    const opener = screen.getByRole("button", { name: "Revoke" });
    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(opener);
  });

  it("closes with its ✕, and with Escape after a click beside it", () => {
    const onClose = vi.fn();
    render(
      <Dialog title="Pick" onClose={onClose} closeLabel="Close">
        <button type="button">Inside</button>
      </Dialog>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    const backdrop = screen.getByRole("dialog").parentElement!;
    fireEvent.mouseDown(backdrop);
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);

    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("closes on a click beside it when nothing was entered", () => {
    const onClose = vi.fn();
    render(
      <Dialog title="Pick" onClose={onClose}>
        <input aria-label="Name" />
      </Dialog>,
    );
    const backdrop = screen.getByRole("dialog").parentElement!;

    // A drag that starts inside and ends beside it is not a click beside it.
    fireEvent.mouseDown(screen.getByRole("textbox"));
    fireEvent.click(backdrop);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("asks before a click beside it throws away what was entered, in the page's language", () => {
    const onClose = vi.fn();
    render(
      <div lang="de">
        <Dialog title="Neue Umfrage" onClose={onClose}>
          <input aria-label="Name" />
        </Dialog>
      </div>,
    );
    fireEvent.input(screen.getByRole("textbox"), { target: { value: "Kundenumfrage" } });
    const backdrop = screen.getByRole("dialog").parentElement!;
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);

    const ask = screen.getByRole("dialog", { name: "Änderungen verwerfen?" });
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(within(ask).getByRole("button", { name: "Weiter bearbeiten" }));
    fireEvent.click(within(ask).getByRole("button", { name: "Weiter bearbeiten" }));
    expect(screen.queryByRole("dialog", { name: "Änderungen verwerfen?" })).toBeNull();
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("Kundenumfrage");
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    fireEvent.click(screen.getByRole("button", { name: "Verwerfen" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("asks before Escape throws away what was entered, and Escape on the question keeps editing", () => {
    const onClose = vi.fn();
    render(
      <Dialog title="Pick" onClose={onClose} closeLabel="Close">
        <input aria-label="Name" />
      </Dialog>,
    );
    const field = screen.getByRole("textbox");
    fireEvent.input(field, { target: { value: "Ben" } });
    fireEvent.keyDown(field, { key: "Escape" });
    const ask = screen.getByRole("dialog", { name: "Discard your changes?" });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(within(ask).getByRole("button", { name: "Keep editing" }), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Discard your changes?" })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // ✕ closes at once: it is the person's own choice.
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("asks in English by default, and when the dialog says it holds changes", () => {
    const onClose = vi.fn();
    render(
      <Dialog title="Rules" onClose={onClose} changed>
        <button type="button">Add a rule</button>
      </Dialog>,
    );
    const backdrop = screen.getByRole("dialog").parentElement!;
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    expect(screen.getByRole("dialog", { name: "Discard your changes?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("leaves the question to a dialog that asks its own", () => {
    const onClose = vi.fn();
    render(
      <Dialog title="Add people" onClose={onClose} changed={false}>
        <input aria-label="Name" />
      </Dialog>,
    );
    fireEvent.input(screen.getByRole("textbox"), { target: { value: "Ria" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Discard your changes?" })).toBeNull();
  });

  it("stays open on a click beside it while it shows something only once", () => {
    const onClose = vi.fn();
    render(
      <Dialog title="Key created" onClose={onClose} closeBeside={false}>
        <code>aw_secret</code>
      </Dialog>,
    );
    const backdrop = screen.getByRole("dialog").parentElement!;
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Discard your changes?" })).toBeNull();
  });

  it("is named by its title, takes the focus, keeps it inside, closes with Escape and gives the focus back", async () => {
    const onClose = vi.fn();
    render(
      <>
        <button type="button">Opener</button>
        <Dialog title="Remove member" onClose={onClose}>
          <p>Remove Ben?</p>
          <DialogActions>
            <button type="button">Cancel</button>
            <button type="button">Remove</button>
          </DialogActions>
        </Dialog>
      </>,
    );
    const dialog = screen.getByRole("dialog", { name: "Remove member" });

    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancel" }));
    within(dialog).getByRole("button", { name: "Remove" }).focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancel" }));
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
    await expectNoAxeViolations(document.body);
  });

  it("asks with Cancel first and the action as primary", () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog title="Archive" text="Archive it?" confirm="Archive" cancel="Cancel" onConfirm={onConfirm} onCancel={() => undefined} />);

    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(onConfirm).toHaveBeenCalled();
  });
});

describe("Menu (W20 2)", () => {
  it("opens from its button, moves with the arrow keys, runs an item and closes", async () => {
    const onRename = vi.fn();
    const { container } = render(
      <Menu label="Survey" trigger={(props) => <button type="button" {...props}>Customer satisfaction</button>}>
        <MenuItem onSelect={onRename}>Rename</MenuItem>
        <MenuLink href="/pdf">Download PDF</MenuLink>
        <MenuSeparator />
        <MenuItem onSelect={() => undefined}>Archive…</MenuItem>
      </Menu>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Customer satisfaction" }));
    const menu = screen.getByRole("menu", { name: "Survey" });
    expect(document.activeElement).toBe(within(menu).getByRole("menuitem", { name: "Rename" }));
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(within(menu).getByRole("menuitem", { name: "Download PDF" }));
    fireEvent.keyDown(menu, { key: "End" });
    expect(document.activeElement).toBe(within(menu).getByRole("menuitem", { name: "Archive…" }));
    await expectNoAxeViolations(container);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Rename" }));

    expect(onRename).toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
    // Back on the button, so a dialog the item opens gives the focus back there (AWK-99).
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Customer satisfaction" }));
  });
});

describe("Tabs (W20 3)", () => {
  it("selects with a click and with the arrow keys", () => {
    function Shown() {
      const [tab, setTab] = useState<"overview" | "responses">("overview");
      return <Tabs label="Results" tabs={[["overview", "Overview"], ["responses", "Responses"]]} value={tab} onChange={setTab} />;
    }
    render(<Shown />);

    fireEvent.keyDown(screen.getByRole("tab", { name: "Overview" }), { key: "ArrowRight" });

    expect(screen.getByRole("tab", { name: "Responses" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Responses" }));
  });
});

describe("Switch, checkbox, radios and field (W20 4, 5)", () => {
  it("report their state and changes", async () => {
    const onSwitch = vi.fn();
    const onCheck = vi.fn();
    const onRadio = vi.fn();
    const { container } = render(
      <>
        <Switch label="Welcome page" checked onChange={onSwitch} />
        <Checkbox label="Send a reminder" hint="Once, after a week" checked={false} onChange={onCheck} />
        <RadioGroup legend="Layout" value="classic" onChange={onRadio} options={[{ value: "classic", label: "Classic" }, { value: "one", label: "One at a time" }]} />
        <Field label="Email" error="Enter an email address.">
          <input />
        </Field>
      </>,
    );

    fireEvent.click(screen.getByRole("switch", { name: "Welcome page" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /^Send a reminder/ }));
    fireEvent.click(screen.getByRole("radio", { name: "One at a time" }));

    expect([onSwitch.mock.calls[0], onCheck.mock.calls[0], onRadio.mock.calls[0]]).toEqual([[false], [true], ["one"]]);
    expect(screen.getByRole("textbox", { name: "Email" }).getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("textbox", { name: "Email" }).getAttribute("aria-describedby")).toBe(screen.getByRole("alert").id);
    await expectNoAxeViolations(container);
  });
});

describe("Notice (W20 6)", () => {
  it("closes a done message by itself after 5 seconds", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<Notice onClose={onClose} closeLabel="Dismiss">2 invitations sent.</Notice>);

    expect(screen.getByRole("status").textContent).toContain("2 invitations sent.");
    act(() => vi.advanceTimersByTime(5000));
    vi.useRealTimers();

    expect(onClose).toHaveBeenCalled();
  });
});

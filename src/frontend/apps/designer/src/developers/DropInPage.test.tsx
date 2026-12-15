// SPDX-License-Identifier: AGPL-3.0-only
import { expectNoAxeViolations } from "@askwerk/ui/testing";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeDomainsClient } from "../domains/testing";
import { ApiError } from "@askwerk/app-client";
import { DropInPage, dropInCode } from "./DropInPage";
import { FailureProvider } from "../shell/failure";

afterEach(cleanup);

describe("Drop-in components (W37)", () => {
  it("shows the allowed sites, saves the host look and gives the code for the chosen components", async () => {
    const domains = new FakeDomainsClient();
    domains.origins = ["https://portal.acme.at"];
    domains.designerOrigins = ["https://intranet.acme.at"];
    const writeClipboard = vi.fn(() => Promise.resolve());
    const { container } = render(
      <FailureProvider locale="en">
        <DropInPage domains={domains} locale="en" baseUrl="https://surveys.acme.at" onNavigate={() => undefined} writeClipboard={writeClipboard} />
      </FailureProvider>,
    );

    expect(await screen.findByText(/portal\.acme\.at · intranet\.acme\.at/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /<askwerk-designer>/ }));
    fireEvent.change(screen.getByRole("textbox", { name: /Font/ }), { target: { value: "Segoe UI, sans-serif" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /Corners/ }), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByText(/Saved: the components follow this look/)).closest('[role="status"]')).not.toBeNull();

    const code = screen.getByText(/components\.js/).textContent ?? "";
    expect(domains.calls).toContainEqual(["setHostLook", { accent: null, background: null, font: "Segoe UI, sans-serif", radius: 4 }]);
    expect(code).toContain('<script src="https://surveys.acme.at/s/components.js" type="module"></script>');
    expect(code).toContain("--askwerk-radius: 4px;");
    expect(code).not.toContain("<askwerk-designer");
    expect(code).toContain("<askwerk-surveys");
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(writeClipboard).toHaveBeenCalledWith(code));
    await expectNoAxeViolations(container);
  });

  it("says why the look was not saved, with the reference (W71)", async () => {
    const domains = new FakeDomainsClient();
    domains.setHostLook = () => Promise.reject(new ApiError(403, "0af7651916cd43dd8448eb211c80319c", "msg", { code: "set-by-partner" }));
    render(
      <FailureProvider locale="en">
        <DropInPage domains={domains} locale="en" baseUrl="https://surveys.acme.at" onNavigate={() => undefined} writeClipboard={() => Promise.resolve()} />
      </FailureProvider>,
    );
    await screen.findByRole("button", { name: "Save" });

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    const toast = await screen.findByRole("alert");
    expect(toast.querySelector("strong")?.textContent).toBe("The look was not saved");
    expect(toast.textContent).toContain("Your partner sets this; it cannot be changed here.");
    expect(toast.textContent).toContain("Reference 0AF76519");
  });

  it("writes look=\"askwerk\" when the components keep Askwerk's look", () => {
    expect(dropInCode("https://s.example.org", ["survey"], "askwerk", { accent: null, background: null, font: null, radius: null })).toContain('<askwerk-survey survey="CODE" identity="TOKEN_FROM_YOUR_SERVER" look="askwerk"></askwerk-survey>');
  });
});

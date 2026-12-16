// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "./copyText";

const secure = Object.getOwnPropertyDescriptor(window, "isSecureContext");

afterEach(() => {
  secure === undefined ? Reflect.deleteProperty(window, "isSecureContext") : Object.defineProperty(window, "isSecureContext", secure);
  Reflect.deleteProperty(document, "execCommand");
  vi.unstubAllGlobals();
});

describe("Copy works over http too (AWK-130)", () => {
  it("copies with the clipboard where the browser offers it", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });

    await copyText("588B5AEC");

    expect(writeText).toHaveBeenCalledWith("588B5AEC");
  });

  it("on plain http, copies the text from a hidden box and leaves nothing behind", async () => {
    let copied = "";
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: false });
    Object.defineProperty(document, "execCommand", { configurable: true, value: () => ((copied = (document.querySelector("textarea") as HTMLTextAreaElement).value), true) });

    await copyText("http://stage:8090/s/6pn7e954?t=abc");

    expect(copied).toBe("http://stage:8090/s/6pn7e954?t=abc");
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("says so when the browser refuses", async () => {
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: false });
    Object.defineProperty(document, "execCommand", { configurable: true, value: () => false });

    await expect(copyText("x")).rejects.toThrow("The browser did not copy.");
  });
});

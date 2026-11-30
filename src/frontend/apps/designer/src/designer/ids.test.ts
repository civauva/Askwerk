// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { newId } from "./ids";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("New ids for questions, pages and options", () => {
  it("are made on a page without HTTPS too, where browsers leave out crypto.randomUUID", () => {
    const insecure = { getRandomValues: (array: Uint8Array) => globalThis.crypto.getRandomValues(array) } as unknown as Crypto;
    const ids = Array.from({ length: 50 }, () => newId(insecure));

    expect(ids.every((id) => uuid.test(id))).toBe(true);
    expect(new Set(ids).size).toBe(50);
  });

  it("use crypto.randomUUID where the browser has it", () => {
    expect(newId({ randomUUID: () => "11111111-1111-4111-8111-111111111111" } as unknown as Crypto)).toBe("11111111-1111-4111-8111-111111111111");
    expect(uuid.test(newId())).toBe(true);
  });
});

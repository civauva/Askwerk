// SPDX-License-Identifier: AGPL-3.0-only
import type { Telemetry } from "@askwerk/telemetry";
import { describe, expect, it } from "vitest";
import { createReleasesClient } from "./releases";

const telemetry: Telemetry = { metric: () => undefined, error: () => undefined, warn: () => undefined, flush: () => undefined };

describe("createReleasesClient (W51, AWK-84)", () => {
  it("reads the notes in a language, stores the seen version and reads the running version from the status", async () => {
    const requests: { method: string; path: string; body: string }[] = [];
    const answers = [
      Response.json({ current: { version: "1.5.0", development: false }, versions: [] }),
      new Response(null, { status: 204 }),
      Response.json({ version: "1.6.0", commit: null, startedAt: "2026-11-14T08:00:00Z", database: "ready" }),
    ];
    const client = createReleasesClient({
      fetch: async (input, init) => {
        const url = new URL(String(input), "http://askwerk.test");
        requests.push({ method: init?.method ?? "GET", path: `${url.pathname}${url.search}`, body: String(init?.body ?? "") });
        return answers.shift()!;
      },
      telemetry,
    });

    const releases = await client.list("de");
    await client.saveSeenVersion("1.5.0");
    const running = await client.runningVersion();

    expect(releases.current.version).toBe("1.5.0");
    expect(running).toBe("1.6.0");
    expect(requests).toEqual([
      { method: "GET", path: "/api/app/releases?language=de", body: "" },
      { method: "PUT", path: "/api/app/account/seen-version", body: '{"version":"1.5.0"}' },
      { method: "GET", path: "/api/app/status", body: "" },
    ]);
  });
});

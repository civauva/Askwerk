// SPDX-License-Identifier: AGPL-3.0-only
import type { Telemetry } from "@askwerk/telemetry";
import { describe, expect, it } from "vitest";
import { createPreviewClient, createRunClient, createTestClient, surveyIdOf, unsubscribe, unsubscribeInfo } from "./run";

const telemetry: Telemetry = { metric: () => undefined, error: () => undefined, warn: () => undefined, flush: () => undefined };

function fakeFetch(answers: Response[]) {
  const requests: Request[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Request(new URL(String(input), "http://askwerk.test"), init));
    return answers.shift()!;
  };

  return { requests, fetch };
}

describe("createRunClient", () => {
  it("opens, starts, saves pages and completes", async () => {
    const { requests, fetch } = fakeFetch([
      Response.json({ survey: { id: "s1", organisation: "Acme GmbH", state: "open", definition: {} }, response: null }),
      Response.json({ status: "partial", pageId: "p1", language: "de", answers: {} }, { status: 201 }),
      new Response(null, { status: 204 }),
      new Response(null, { status: 204 }),
    ]);
    const client = createRunClient({ fetch, telemetry });

    const opened = await client.open("s1");
    const started = await client.start("s1", "de");
    await client.savePage("s1", "p1", { q1: { number: 4 } });
    await client.complete("s1");

    expect(opened?.survey.organisation).toBe("Acme GmbH");
    expect(started.pageId).toBe("p1");
    expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
      "GET /api/app/run/s1",
      "POST /api/app/run/s1/response",
      "PUT /api/app/run/s1/response/pages/p1",
      "POST /api/app/run/s1/response/complete",
    ]);
    expect(await requests[2]?.json()).toEqual({ answers: { q1: { number: 4 } } });
    expect([client.assetUrl("s1", "a1"), client.assetUrl("s1", "a1", 960)]).toEqual(["/api/app/run/s1/assets/a1", "/api/app/run/s1/assets/a1?w=960"]);
  });

  it("answers null for a survey that is not published", async () => {
    const { fetch } = fakeFetch([Response.json({ status: 404 }, { status: 404 })]);

    expect(await createRunClient({ fetch, telemetry }).open("nope")).toBeNull();
  });
});

describe("createTestClient (AWK-130)", () => {
  it("opens a person's link with their answers so far, goes on with them, and stores nothing", async () => {
    const { requests, fetch } = fakeFetch([
      Response.json({ survey: { id: "s1", organisation: "Acme GmbH", state: "open", definition: { pages: [{ id: "p1" }, { id: "p2" }] } }, response: { status: "partial", pageId: "p2", language: "de", answers: { q1: { number: 3 } } }, testAs: "Silvia Maier" }),
      new Response(null, { status: 204 }),
    ]);
    const client = createTestClient({ fetch, telemetry }, "tok/1");

    const opened = await client.open("s1");
    const started = await client.start("s1", "en");
    await client.savePage("s1", "p2", { q2: { text: "ok" } });
    await client.complete("s1");

    expect(opened?.testAs).toBe("Silvia Maier");
    expect(started).toEqual({ status: "partial", pageId: "p2", language: "de", answers: { q1: { number: 3 } } });
    expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}${new URL(request.url).search}`)).toEqual([
      "GET /api/app/surveys/s1/test?t=tok%2F1",
      "PUT /api/app/surveys/s1/test/pages/p2",
    ]);
  });
});

describe("createPreviewClient", () => {
  it("opens the draft, checks pages without storing, and starts and completes without the server", async () => {
    const { requests, fetch } = fakeFetch([
      Response.json({ survey: { id: "s1", organisation: "Acme GmbH", state: "open", definition: { pages: [{ id: "p1" }, { id: "p2" }] } }, response: null }),
      new Response(null, { status: 204 }),
    ]);
    const client = createPreviewClient({ fetch, telemetry });

    const opened = await client.open("s1");
    const started = await client.start("s1", "en");
    await client.savePage("s1", "p1", { q1: { number: 4 } });
    await client.complete("s1");
    await client.withdraw("s1");

    expect(opened?.survey.organisation).toBe("Acme GmbH");
    expect(started).toEqual({ status: "partial", pageId: "p1", language: "en", answers: {} });
    expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
      "GET /api/app/surveys/s1/preview",
      "PUT /api/app/surveys/s1/preview/pages/p1",
    ]);
    expect(await requests[1]?.json()).toEqual({ answers: { q1: { number: 4 } } });
    expect(client.assetUrl("s1", "a1", 480)).toBe("/api/app/assets/a1?w=480");
  });

  it("answers null to anyone who may not see the draft, like a link that leads nowhere", async () => {
    for (const status of [401, 403, 404]) {
      const { fetch } = fakeFetch([Response.json({ status }, { status })]);

      expect(await createPreviewClient({ fetch, telemetry }).open("s1")).toBeNull();
    }
  });
});

describe("surveyIdOf (AWK-7, short links)", () => {
  it("keeps an id, finds the survey of a code, and keeps an unknown code so the runner says it is not found", async () => {
    const asked: string[] = [];
    const fetch = async (input: RequestInfo | URL) => {
      asked.push(String(input));
      return String(input).endsWith("/kz26b7mq") ? Response.json({ surveyId: "01a13b8f-0000-7000-8000-000000000001" }) : new Response(null, { status: 404 });
    };

    expect(await surveyIdOf({ fetch, telemetry }, "01a13b8f-0000-7000-8000-000000000009")).toBe("01a13b8f-0000-7000-8000-000000000009");
    expect(await surveyIdOf({ fetch, telemetry }, "kz26b7mq")).toBe("01a13b8f-0000-7000-8000-000000000001");
    expect(await surveyIdOf({ fetch, telemetry }, "unknown1")).toBe("unknown1");
    expect(asked).toEqual(["/api/app/run/code/kz26b7mq", "/api/app/run/code/unknown1"]);
  });
});

describe("files (AWK-102)", () => {
  it("uploads a file for a question as a form, with the token, and removes one", async () => {
    const { requests, fetch } = fakeFetch([
      Response.json({ id: "f1", name: "Beleg.pdf", size: 1200, contentType: "application/pdf" }, { status: 201 }),
      new Response(null, { status: 204 }),
    ]);
    const client = createRunClient({ fetch, telemetry }, "tok123");
    const progress: number[] = [];

    const uploaded = await client.uploadFile("s1", "q1", new File(["%PDF-1.7"], "Beleg.pdf", { type: "application/pdf" }), (percent) => progress.push(percent));
    await client.removeFile("s1", "f1");
    const form = await requests[0]!.formData();

    expect(uploaded).toEqual({ id: "f1", name: "Beleg.pdf", size: 1200, contentType: "application/pdf" });
    expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}${new URL(request.url).search}`)).toEqual([
      "POST /api/app/run/s1/response/files?t=tok123",
      "DELETE /api/app/run/s1/response/files/f1?t=tok123",
    ]);
    expect(form.get("question")).toBe("q1");
    expect((form.get("file") as File).name).toBe("Beleg.pdf");
    expect(progress).toEqual([100]);
  });

  it("in preview keeps files in the browser: nothing is stored", async () => {
    const { requests, fetch } = fakeFetch([]);
    const client = createPreviewClient({ fetch, telemetry });

    const uploaded = await client.uploadFile("s1", "q1", new File(["%PDF-1.7"], "Beleg.pdf", { type: "application/pdf" }));
    await client.removeFile("s1", uploaded.id);

    expect(uploaded).toMatchObject({ name: "Beleg.pdf", size: 8, contentType: "application/pdf" });
    expect(requests).toEqual([]);
  });
});

describe("withdraw (AWK-101)", () => {
  it("deletes the caller's own response, with a personal link's token", async () => {
    const { requests, fetch } = fakeFetch([new Response(null, { status: 204 }), new Response(null, { status: 204 })]);

    await createRunClient({ fetch, telemetry }).withdraw("s1");
    await createRunClient({ fetch, telemetry }, "tok123").withdraw("s1");

    expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}${new URL(request.url).search}`)).toEqual([
      "DELETE /api/app/run/s1/response",
      "DELETE /api/app/run/s1/response?t=tok123",
    ]);
  });
});

describe("personal links (AWK-7)", () => {
  it("opens with the token, starts, saves and completes the response with it, and reads and answers an unsubscribe link", async () => {
    const requests: Request[] = [];
    const answers = [
      Response.json({ survey: null, response: null }),
      Response.json({ status: "partial", pageId: "p1", language: "de", answers: { q1: { number: 2 } } }, { status: 201 }),
      new Response(null, { status: 204 }),
      new Response(null, { status: 204 }),
      Response.json({ organisation: "Acme GmbH", email: "a***@acme.at", language: "de", done: false }),
      new Response(null, { status: 204 }),
    ];
    const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(new Request(new URL(String(input), "http://askwerk.test"), init));
      return answers.shift()!;
    };
    const client = createRunClient({ fetch, telemetry }, "tok123");

    await client.open("s1");
    await client.start("s1", "de", { q1: { number: 2 } });
    await client.savePage("s1", "p1", { q1: { number: 3 } });
    await client.complete("s1");
    const page = await unsubscribeInfo({ fetch, telemetry }, "tok123");
    await unsubscribe({ fetch, telemetry }, "tok123");

    expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}${new URL(request.url).search}`)).toEqual([
      "GET /api/app/run/s1?t=tok123",
      "POST /api/app/run/s1/response",
      "PUT /api/app/run/s1/response/pages/p1?t=tok123",
      "POST /api/app/run/s1/response/complete?t=tok123",
      "GET /api/app/run/unsubscribe/tok123",
      "POST /api/app/run/unsubscribe/tok123",
    ]);
    expect(await requests[1]!.json()).toEqual({ language: "de", token: "tok123", answers: { q1: { number: 2 } } });
    expect(page.email).toBe("a***@acme.at");
  });
});

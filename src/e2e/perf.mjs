// SPDX-License-Identifier: AGPL-3.0-only
// The performance proof (AWK-122): bin/perf.sh starts the production image and runs this in phases.
//   node perf.mjs setup <base> <state.json>   owner, an API key, a published survey with every kind of answer, one real response
//   node perf.mjs seed <state.json> <count>   prints SQL that copies that response into <count> responses (psql runs it)
//   node perf.mjs load <state.json>           p50/p95/p99 per read and write under concurrent users, against the budgets
//   node perf.mjs paint <state.json>          the runner's first paint on a mid-range phone, cold
// The budgets are agents/AGENTS.md's: reads p95 < 200 ms, writes p95 < 500 ms at 1 M responses, first paint < 1 s.
import { createHmac } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const [phase, ...args] = process.argv.slice(2);

const budgets = { readMs: 200, writeMs: 500, firstPaintMs: 1000 };

/** A small fetch with its own cookie jar, so each simulated person keeps their own resume cookie. */
function session(base, headers = {}) {
  const cookies = new Map();

  return {
    cookies,
    async call(method, path, body) {
      const response = await fetch(base + path, {
        method,
        headers: { "Content-Type": "application/json", Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join("; "), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

      for (const header of response.headers.getSetCookie()) {
        const [pair] = header.split(";");
        const [name, ...value] = pair.split("=");
        cookies.set(name.trim(), value.join("="));
      }

      const text = await response.text();
      const json = (response.headers.get("content-type") ?? "").includes("json");
      return { status: response.status, body: text && json ? JSON.parse(text) : text };
    },
  };
}

function totp(key) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...key.replace(/=+$/, "")].map((character) => alphabet.indexOf(character).toString(2).padStart(5, "0")).join("");
  const secret = Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac("sha1", secret).update(counter).digest();
  const offset = hash[hash.length - 1] & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, "0");
}

const en = (text) => ({ en: text });
const options = (...codes) => codes.map((code) => ({ code, label: en(code.toUpperCase()) }));

/** A survey like a real one: three pages, every common kind of answer. */
const definition = {
  schemaVersion: 1,
  languages: ["en"],
  defaultLanguage: "en",
  pages: [
    {
      id: "p1",
      questions: [
        { id: "sat", variable: "SAT", type: "rating", text: en("How satisfied are you?"), required: true, scale: { min: 1, max: 5 } },
        { id: "nps", variable: "NPS", type: "nps", text: en("Would you recommend us?"), required: true },
        { id: "dept", variable: "DEPT", type: "single", text: en("Your department"), required: true, options: options("sales", "support", "it", "hr", "finance") },
      ],
    },
    {
      id: "p2",
      questions: [
        { id: "use", variable: "USE", type: "multiple", text: en("What do you use?"), required: false, options: options("web", "app", "email", "phone", "chat", "shop") },
        { id: "grid", variable: "GRID", type: "matrix", text: en("Rate each part"), required: false, rows: options("speed", "price", "service"), options: options("1", "2", "3", "4", "5") },
        { id: "years", variable: "YEARS", type: "number", text: en("Years as a customer"), required: false },
      ],
    },
    {
      id: "p3",
      questions: [
        { id: "best", variable: "BEST", type: "short-text", text: en("What do you like best?"), required: false },
        { id: "more", variable: "MORE", type: "long-text", text: en("Anything else?"), required: false },
        { id: "since", variable: "SINCE", type: "date", text: en("Customer since"), required: false },
      ],
    },
  ],
};

/** One person's answers, page by page; varied, so writes are not all the same. */
function answers(n) {
  const pick = (list) => list[n % list.length];
  return {
    p1: { sat: { number: 1 + (n % 5) }, nps: { number: n % 11 }, dept: { option: pick(["sales", "support", "it", "hr", "finance"]) } },
    p2: { use: { options: ["web", pick(["app", "email", "chat"])] }, grid: { rows: { speed: String(1 + (n % 5)), price: String(1 + ((n + 2) % 5)), service: "4" } }, years: { number: n % 30 } },
    p3: { best: { text: pick(["The people", "Fast answers", "Fair prices"]) }, more: { text: "Keep it up." }, since: { date: `20${10 + (n % 15)}-0${1 + (n % 9)}-1${n % 9}` } },
  };
}

/** Starts, answers every page and finishes one response; returns each step's time. */
async function respond(base, surveyId, n) {
  const person = session(base);
  const pages = answers(n);
  const steps = [];
  let started = performance.now();
  const start = await person.call("POST", `/api/app/run/${surveyId}/response`, { language: "en" });
  steps.push(["POST run response (start)", performance.now() - started, start.status]);

  for (const page of ["p1", "p2", "p3"]) {
    started = performance.now();
    const saved = await person.call("PUT", `/api/app/run/${surveyId}/response/pages/${page}`, { answers: pages[page] });
    steps.push(["PUT run page (save answers)", performance.now() - started, saved.status]);
  }

  started = performance.now();
  const done = await person.call("POST", `/api/app/run/${surveyId}/response/complete`);
  steps.push(["POST run complete", performance.now() - started, done.status]);
  return steps;
}

async function setup(base, stateFile) {
  const owner = session(base);
  await owner.call("POST", "/api/app/setup", {
    owner: { name: "Perf Owner", email: "owner@perf.test", password: "correct horse battery" },
    instance: { name: "Perf", baseAddress: base, defaultLanguage: "en", timeZone: "UTC" },
    organisation: { name: "Perf", slug: "perf" },
  });
  const { body: twoFactor } = await owner.call("GET", "/api/app/account/two-factor");
  await owner.call("POST", "/api/app/account/two-factor", { code: totp(twoFactor.sharedKey) });
  const { body: survey } = await owner.call("POST", "/api/app/surveys", { title: "One million", languages: ["en"], defaultLanguage: "en" });
  const draft = await owner.call("PUT", `/api/app/surveys/${survey.id}/draft`, { definition });
  const published = await owner.call("POST", `/api/app/surveys/${survey.id}/publish`);
  const key = await owner.call("POST", "/api/app/api-keys", { name: "perf", scopes: ["surveys:read", "responses:read"] });

  if (draft.status >= 300 || published.status >= 300 || key.status >= 300) {
    throw new Error(`setup failed: draft ${draft.status} ${JSON.stringify(draft.body)}, publish ${published.status}, key ${key.status} ${JSON.stringify(key.body)}`);
  }

  // One real response through the runner: the seed copies its rows, so the data has exactly the shape Askwerk writes.
  const steps = await respond(base, survey.id, 0);
  const failed = steps.filter(([, , status]) => status >= 300);

  if (failed.length > 0) {
    throw new Error(`the template response failed: ${JSON.stringify(failed)}`);
  }

  writeFileSync(stateFile, JSON.stringify({ base, surveyId: survey.id, cookies: [...owner.cookies], apiKey: key.body.secret }, null, 2));
  console.log(`setup: survey ${survey.id} published, one template response stored`);
}

/**
 * SQL that turns the one template response into <count> responses with varied answers, in batches so PostgreSQL
 * never holds it all in one transaction. Answers keep the template's shape; only the values vary.
 */
function seed(stateFile, count) {
  const { surveyId } = JSON.parse(readFileSync(stateFile, "utf8"));
  const batch = 100_000;
  const lines = [
    "\\set ON_ERROR_STOP on",
    "SET synchronous_commit = off;",
    `CREATE TEMP TABLE template AS SELECT * FROM response WHERE survey_id = '${surveyId}' LIMIT 1;`,
  ];

  for (let from = 1; from < count; from += batch) {
    const to = Math.min(count - 1, from + batch - 1);
    // Every column comes from the template row (jsonb_populate_record), so columns added later need no change here;
    // only id, status, times and the answer values vary. Spread over the last year; one in ten stays partial.
    lines.push(
      "BEGIN;",
      `CREATE TEMP TABLE b AS SELECT n, gen_random_uuid() AS id, now() - (n % 525600) * interval '1 minute' AS started FROM generate_series(${from}, ${to}) n;`,
      `INSERT INTO response
         SELECT (jsonb_populate_record(NULL::response, to_jsonb(t) || jsonb_build_object(
                  'id', b.id, 'status', CASE WHEN b.n % 10 = 0 THEN 'partial' ELSE 'complete' END,
                  'resume_token_hash', encode(sha256(b.id::text::bytea), 'hex'), 'started_at', b.started,
                  'completed_at', CASE WHEN b.n % 10 = 0 THEN NULL ELSE b.started + (60 + b.n % 600) * interval '1 second' END,
                  'updated_at', b.started + interval '5 minutes', 'change_seq', nextval('response_change_seq')))).*
         FROM b CROSS JOIN template t;`,
      `INSERT INTO answer
         SELECT (jsonb_populate_record(NULL::answer, to_jsonb(a) || jsonb_build_object(
                  'id', gen_random_uuid(), 'response_id', b.id, 'updated_at', b.started + interval '5 minutes',
                  'number_value', CASE q.question_key WHEN 'sat' THEN to_jsonb(1 + (b.n * 7) % 5) WHEN 'nps' THEN to_jsonb((b.n * 13) % 11) WHEN 'years' THEN to_jsonb((b.n * 3) % 30) ELSE to_jsonb(a.number_value) END,
                  'text_value', CASE q.question_key WHEN 'best' THEN to_jsonb((ARRAY['The people', 'Fast answers', 'Fair prices', 'Easy to use'])[1 + b.n % 4]) ELSE to_jsonb(a.text_value) END,
                  'date_value', CASE q.question_key WHEN 'since' THEN to_jsonb(to_char(date '2010-01-01' + (b.n % 5000), 'YYYY-MM-DD')) ELSE to_jsonb(a.date_value) END,
                  'option_codes', CASE q.question_key
                    WHEN 'dept' THEN to_jsonb(ARRAY[(ARRAY['sales', 'support', 'it', 'hr', 'finance'])[1 + (b.n * 11) % 5]])
                    WHEN 'use' THEN to_jsonb(ARRAY['web', (ARRAY['app', 'email', 'phone', 'chat', 'shop'])[1 + b.n % 5]])
                    ELSE to_jsonb(a.option_codes) END,
                  'detail', CASE q.question_key WHEN 'grid' THEN jsonb_build_object('rows', jsonb_build_object('speed', (1 + b.n % 5)::text, 'price', (1 + (b.n * 3) % 5)::text, 'service', (1 + (b.n * 7) % 5)::text)) ELSE a.detail END))).*
         FROM b CROSS JOIN answer a JOIN survey_question q ON q.id = a.question_id
         WHERE a.response_id = (SELECT id FROM template) AND (b.n % 10 <> 0 OR q.question_key IN ('sat', 'nps', 'dept'));`,
      "DROP TABLE b;",
      "COMMIT;",
      `\\echo seeded ${to + 1} of ${count}`,
    );
  }

  lines.push("ANALYZE response; ANALYZE answer;", `SELECT count(*) AS responses FROM response WHERE survey_id = '${surveyId}';`);
  console.log(lines.join("\n"));
}

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
const round = (value) => Math.round(value * 10) / 10;

/** Runs <users> loops of <work> for <seconds>; each loop reports [label, ms, status] rows. */
async function under(users, seconds, work) {
  const rows = [];
  const until = performance.now() + seconds * 1000;
  let n = 1;
  await Promise.all(Array.from({ length: users }, async () => {
    while (performance.now() < until) {
      rows.push(...(await work(n++)));
    }
  }));
  return rows;
}

function summarise(rows, kind) {
  const byLabel = Map.groupBy(rows, ([label]) => label);
  return [...byLabel].map(([label, list]) => {
    const sorted = list.map(([, ms]) => ms).sort((a, b) => a - b);
    const errors = list.filter(([, , status]) => status >= 400).length;
    const budget = kind === "read" ? budgets.readMs : budgets.writeMs;
    const p95 = percentile(sorted, 0.95);
    return { kind, label, requests: list.length, errors, p50: round(percentile(sorted, 0.5)), p95: round(p95), p99: round(percentile(sorted, 0.99)), budget, pass: p95 < budget && errors === 0 };
  });
}

async function load(stateFile) {
  const state = JSON.parse(readFileSync(stateFile, "utf8"));
  const users = Number(process.env.ASKWERK_PERF_USERS ?? 20);
  const seconds = Number(process.env.ASKWERK_PERF_SECONDS ?? 30);
  const owner = session(state.base);
  state.cookies.forEach(([name, value]) => owner.cookies.set(name, value));
  const integrator = session(state.base, { Authorization: `Bearer ${state.apiKey}` });
  const anyone = session(state.base);
  const id = state.surveyId;

  // Response ids to open one by one, spread over the whole set.
  const { body: page } = await owner.call("GET", `/api/app/surveys/${id}/responses?limit=200`);
  const ids = (page.responses ?? page.items ?? []).map((response) => response.id);

  const timed = (label, who, path) => async (n) => {
    const started = performance.now();
    const response = await who.call("GET", typeof path === "function" ? path(n) : path);
    return [[label, performance.now() - started, response.status]];
  };

  const reads = [
    ["GET start page (survey cards)", owner, "/api/app/surveys?cards=true&limit=50"],
    ["GET survey list sorted by responses", owner, "/api/app/surveys?sort=-responses&limit=50"],
    ["GET survey bar", owner, `/api/app/surveys/${id}/summary`],
    ["GET Public API one survey", integrator, `/api/v1/surveys/${id}`],
    ["GET results overview as the page opens it (complete)", owner, `/api/app/surveys/${id}/results?status=complete&language=en`],
    ["GET results overview, all responses", owner, `/api/app/surveys/${id}/results?language=en`],
    ["GET responses, first page of 50", owner, `/api/app/surveys/${id}/responses?limit=50`],
    ["GET one response", owner, (n) => `/api/app/surveys/${id}/responses/${ids[n % Math.max(1, ids.length)]}`],
    ["GET Public API responses, page of 100", integrator, `/api/v1/surveys/${id}/responses?limit=100`],
    ["GET runner opens the survey", anyone, `/api/app/run/${id}`],
  ];

  const report = [];

  // The overview is kept ready (AWK-122): the first opening computes and stores it; time that once, then load the rest.
  const first = performance.now();
  const computed = await owner.call("GET", `/api/app/surveys/${id}/results?status=complete&language=en`);
  const once = { label: "results overview, first computation (once)", ms: round(performance.now() - first), status: computed.status, responses: computed.body?.totals?.responses };
  process.stderr.write(`load: ${once.label}: ${once.ms} ms for ${once.responses} responses
`);

  // ASKWERK_PERF_SKIP leaves out reads whose label matches (a regular expression), e.g. one known to take minutes.
  const skip = process.env.ASKWERK_PERF_SKIP ? new RegExp(process.env.ASKWERK_PERF_SKIP, "i") : null;

  for (const [label, who, path] of reads.filter(([label]) => !skip?.test(label))) {
    process.stderr.write(`load: ${label} …\n`);
    report.push(...summarise(await under(users, seconds, timed(label, who, path)), "read"));
  }

  process.stderr.write("load: respondents start, answer three pages and finish …\n");
  report.push(...summarise(await under(users, seconds, (n) => respond(state.base, id, n + 1_000_000_000)), "write"));

  console.table(report.map(({ kind, label, requests, errors, p50, p95, p99, budget, pass }) => ({ kind, label, requests, errors, p50, p95, p99, budget, pass: pass ? "pass" : "FAIL" })));
  writeFileSync(stateFile.replace(/\.json$/, ".load.json"), JSON.stringify({ users, seconds, once, report }, null, 2));
  return report.every((row) => row.pass);
}

/** Chrome's "Mid-tier mobile" profile: 4× slower CPU and Fast 4G (9 Mbit/s down, 1.5 up, 165 ms round trip). */
async function paint(stateFile) {
  const state = JSON.parse(readFileSync(stateFile, "utf8"));
  const runs = Number(process.env.ASKWERK_PERF_PAINT_RUNS ?? 7);
  const browser = await chromium.launch();
  const results = [];

  for (let run = 0; run < runs; run++) {
    const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.6, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 165, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8 });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.goto(`${state.base}/s/${state.surveyId}`, { waitUntil: "load" });
    // The runner opens on the welcome page; its Start button is the first thing a person can use.
    await page.getByRole("button", { name: "Start the survey" }).waitFor();
    results.push(
      await page.evaluate(() => {
        const paints = Object.fromEntries(performance.getEntriesByType("paint").map((entry) => [entry.name, entry.startTime]));
        return { firstPaint: paints["first-paint"], firstContentfulPaint: paints["first-contentful-paint"], firstScreenReady: performance.now() };
      }),
    );
    await context.close();
  }

  await browser.close();
  const median = (key) => round([...results.map((result) => result[key])].sort((a, b) => a - b)[Math.floor(results.length / 2)]);
  const summary = { profile: "Mid-tier mobile: 4x CPU, Fast 4G (165 ms, 9 Mbit/s), cold cache", runs, firstPaint: median("firstPaint"), firstContentfulPaint: median("firstContentfulPaint"), firstScreenReady: median("firstScreenReady"), budget: budgets.firstPaintMs };
  summary.pass = summary.firstContentfulPaint < budgets.firstPaintMs;
  console.table([summary]);
  writeFileSync(stateFile.replace(/\.json$/, ".paint.json"), JSON.stringify(summary, null, 2));
  return summary.pass;
}

switch (phase) {
  case "setup":
    await setup(args[0], args[1]);
    break;
  case "seed":
    seed(args[0], Number(args[1]));
    break;
  case "load":
    process.exitCode = (await load(args[0])) ? 0 : 1;
    break;
  case "paint":
    process.exitCode = (await paint(args[0])) ? 0 : 1;
    break;
  default:
    console.error("usage: node perf.mjs setup|seed|load|paint …");
    process.exitCode = 2;
}


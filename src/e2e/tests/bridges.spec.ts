// SPDX-License-Identifier: AGPL-3.0-only
// W50 (AWK-106), W51 (AWK-107): Connections → Bridges. The test plays the bridge over HTTP (pairing, its report of the
// tables and folders, its results per response); an owner pairs it with its code, starts "CRM style", fixes a required
// column in the step editor with the live preview on a real response, saves, reads the activity per response, writes
// the skipped again and looks at the versions. The screenshots are the documentation's.
import { expect, request, test } from "@playwright/test";
import { owner, readTwoFactorKey, totp } from "./owner";

const column = (name: string, type: string, required = false, generated = false) => ({ name, type, required, generated });

const report = {
  connections: [
    {
      name: "crm",
      provider: "sqlserver",
      version: "16.0.4135",
      reachable: true,
      error: null,
      tables: [
        { name: "dbo.person", columns: [column("id", "number", false, true), column("number", "text", true), column("name", "text")] },
        { name: "dbo.contact", columns: [column("id", "number", false, true), column("person_id", "number", true), column("type", "number", true), column("contact_date", "date"), column("memo", "text")] },
        { name: "dbo.answer_head", columns: [column("id", "number", false, true), column("contact_id", "number", true), column("status", "number"), column("completed_on", "date")] },
        { name: "dbo.answer_row", columns: [column("head_id", "number", true), column("question", "text", true), column("value", "text"), column("free_text", "text")] },
      ],
    },
  ],
  folders: [{ name: "drop", kind: "sftp", reachable: true, error: null }],
  customSql: false,
};

test("an owner pairs a bridge, sets up CRM style in the step editor and watches it per response", async ({ page, baseURL }, info) => {
  test.skip(info.project.name !== "desktop-en", "Set up on a desktop.");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("textbox", { name: "Digit 1 of 6" }).fill(totp(readTwoFactorKey()));
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Surveys" })).toBeVisible();
  const created = await page.request.post("/api/app/samples/lodge", { data: { title: "Autumn donor survey" } });
  expect(created.ok()).toBe(true);
  const surveyId = ((await created.json()) as { id: string }).id;

  // The bridge starts and shows a code.
  const bridge = await request.newContext({ baseURL: baseURL! });
  const started = await (await bridge.post("/api/v1/bridge/pair", { data: { version: "0.2.0" } })).json();

  await page.goto("/connections?tab=bridges");
  await expect(page.getByRole("tab", { name: "Bridges" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Pair a bridge" }).click();
  const form = page.getByRole("form", { name: "Pair a bridge" });
  await form.getByRole("textbox", { name: "Code, part 1" }).fill(started.code);
  await form.getByRole("textbox", { name: "Name" }).fill("Head office");
  await page.screenshot({ path: info.outputPath("bridge-pair.png") });
  await form.getByRole("button", { name: "Pair" }).click();
  await expect(page.getByText(/Waiting for the bridge to report/)).toBeVisible();

  // The bridge gets its key, reports what it reaches and asks for work.
  const paired = await (await bridge.post("/api/v1/bridge/pair/key", { data: { secret: started.secret } })).json();
  const headers = { Authorization: `Bearer ${paired.key}`, "Askwerk-Bridge-Version": "0.2.0" };
  expect((await bridge.put("/api/v1/bridge/report", { data: report, headers })).status()).toBe(204);
  expect((await bridge.get("/api/v1/bridge/work", { headers })).ok()).toBe(true);
  await page.goto("/connections?tab=bridges");
  await expect(page.getByRole("table", { name: "Bridges" }).getByText("Running")).toBeVisible();
  await page.getByRole("button", { name: "Open: Head office" }).click();
  await expect(page.getByText("crm · SQL Server 16.0.4135 · 4 tables")).toBeVisible();
  await expect(page.getByText("drop · SFTP")).toBeVisible();

  // A mapping starts from a recipe.
  await page.getByRole("button", { name: "+ New mapping" }).click();
  await page.getByText("CRM style", { exact: true }).click();
  await page.screenshot({ path: info.outputPath("bridge-recipes.png") });
  await page.getByRole("button", { name: "Start with CRM style" }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Answers into the CRM");
  await page.getByRole("button", { name: /^Surveys/ }).click();
  await page.getByRole("option", { name: "Autumn donor survey" }).click();
  await page.getByRole("button", { name: "Change" }).click();

  // The person's key flows into the contact; the contact's type is required and still open.
  const contact = page.getByRole("region", { name: "2 Create: contact" });
  await contact.getByRole("button", { name: /Create: contact/ }).click();
  await expect(contact.getByRole("combobox", { name: /^person_id/ })).toHaveValue("step:person.id");
  await expect(contact.getByText("1 to fix")).toBeVisible();
  await contact.getByRole("combobox", { name: /^type/ }).selectOption("fixed");
  await contact.getByRole("textbox", { name: "type: Text" }).fill("19");
  await contact.getByRole("button", { name: "+ 1 more · Show" }).click();
  await contact.getByRole("combobox", { name: /^memo/ }).selectOption("fixed");
  await contact.getByRole("textbox", { name: "memo: Text" }).fill("Askwerk {response.id}");
  await expect(contact.getByText("ready")).toBeVisible();

  const preview = page.getByRole("region", { name: /^Preview with/ });
  await expect(preview.getByText(/^DBO\.ANSWER_ROW · \d+ new rows$/i)).toBeVisible();
  await expect(preview.getByText("→ contact.id").first()).toBeVisible();
  await page.screenshot({ path: info.outputPath("bridge-mapping.png"), fullPage: true });
  await page.getByRole("button", { name: "Save version 1" }).click();

  // The bridge writes and tells Askwerk what happened to each response.
  const mapping = page.getByRole("region", { name: "Answers into the CRM" });
  await expect(mapping.getByRole("tab", { name: "Activity" })).toBeVisible();
  const work = await (await bridge.get("/api/v1/bridge/work", { headers })).json();
  const mappingId = work.mappings[0].id;
  const responses = (await (await bridge.get(`/api/v1/surveys/${surveyId}/responses?limit=3`, { headers })).json()).items as { id: string }[];
  expect(responses.length).toBeGreaterThanOrEqual(3);
  await bridge.post("/api/v1/bridge/results", {
    headers,
    data: {
      mappingId,
      test: false,
      status: "warning",
      message: "2 responses written, 1 skipped. Response 0199f1c2…: no row in dbo.person with number 999999",
      written: 2,
      failed: 1,
      version: 1,
      positions: { [surveyId]: 40 },
      responses: [
        { id: responses[0]!.id, surveyId, status: "written", rows: 7, keys: { contact: ["9931"], head: ["17"] } },
        { id: responses[1]!.id, surveyId, status: "skipped", message: "no row in dbo.person with number 999999", rows: 0 },
        { id: responses[2]!.id, surveyId, status: "written", rows: 6, keys: { contact: ["9932"], head: ["18"] } },
      ],
    },
  });
  await page.goto("/connections?tab=bridges");
  await page.getByRole("button", { name: "Open: Head office" }).click();
  await page.getByRole("button", { name: "Open: Answers into the CRM" }).click();
  await expect(mapping.getByRole("table", { name: "Responses" }).getByText("no row in dbo.person with number 999999")).toBeVisible();
  await page.screenshot({ path: info.outputPath("bridge-activity.png") });
  await mapping.getByRole("button", { name: "Write the 1 skipped and failed again" }).click();
  await expect(mapping.getByText(/writes them again on its next round/)).toBeVisible();
  expect((await (await bridge.get("/api/v1/bridge/work", { headers })).json()).mappings[0].replay).toBe(true);

  // A second version: the memo changes; the versions show the change and the way back.
  await mapping.getByRole("button", { name: "Edit mapping" }).click();
  const memo = page.getByRole("region", { name: "2 Create: contact" });
  await memo.getByRole("button", { name: /Create: contact/ }).click();
  await memo.getByRole("textbox", { name: "memo: Text" }).fill("Askwerk {response.id} {survey.title}");
  await page.getByRole("button", { name: "Save version 2" }).click();
  await mapping.getByRole("tab", { name: "Versions" }).click();
  await expect(mapping.getByText("compared with v1")).toBeVisible();
  await expect(mapping.getByText(/memo ← "Askwerk \{response\.id\} \{survey\.title\}"/)).toBeVisible();
  await page.screenshot({ path: info.outputPath("bridge-versions.png") });
  await bridge.dispose();
});

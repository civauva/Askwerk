// SPDX-License-Identifier: AGPL-3.0-only
// End-to-end flows against a running Askwerk (bin/test-e2e.sh starts one with docker compose).
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  // One test server for every flow: six browsers at a time keep it answering within the timeouts on a busy machine.
  workers: Number(process.env.ASKWERK_E2E_WORKERS ?? 6),
  // One retry (AWK-91): on a busy machine the very first page load of a test can stall until the timeout; a test that
  // passes on its retry is listed as flaky in the report, so the stall stays visible without failing the run.
  retries: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.ASKWERK_E2E_URL ?? "http://localhost:18080",
    trace: "retain-on-failure",
  },
  projects: [
    // Setup can run only once per installation, so the first-run flow goes first and the others depend on it.
    { name: "first-run", testMatch: /first-run\.spec\.ts/, use: { ...devices["Desktop Chrome"], locale: "en-GB" } },
    { name: "desktop-en", testIgnore: /first-run\.spec\.ts/, dependencies: ["first-run"], use: { ...devices["Desktop Chrome"], locale: "en-GB" } },
    { name: "phone-de", testIgnore: /first-run\.spec\.ts/, dependencies: ["first-run"], use: { ...devices["Pixel 7"], locale: "de-AT" } },
  ],
});

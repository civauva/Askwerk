// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The stylesheet is read by the tests that check its rules in the page (AWK-80), and the look fonts its test reads (AWK-143); other CSS stays out.
  test: { environment: "jsdom", css: { include: /(tokens|theme-fonts)\.css/ } },
});

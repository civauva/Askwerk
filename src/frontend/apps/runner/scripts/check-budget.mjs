// SPDX-License-Identifier: AGPL-3.0-only
// The runner's first-page budget (coding-standards.md, Runner constraints): the script and the stylesheet that
// dist/index.html loads, gzipped, must stay at or under 120 kB together. Run after `vite build`.
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const budget = 120 * 1024;
const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const html = readFileSync(join(dist, "index.html"), "utf8");
const files = [...html.matchAll(/(?:src|href)="\/s\/(assets\/[^"]+\.(?:js|css))"/g)].map((match) => match[1]);

if (files.length === 0) {
  console.error("check-budget: dist/index.html loads no script or stylesheet; was the runner built?");
  process.exit(1);
}

let total = 0;
for (const file of files) {
  const size = gzipSync(readFileSync(join(dist, file)), { level: 9 }).length;
  total += size;
  console.log(`  ${file}: ${(size / 1024).toFixed(1)} kB gzipped`);
}

const verdict = `runner first page: ${(total / 1024).toFixed(1)} kB of ${budget / 1024} kB gzipped`;
if (total > budget) {
  console.error(`${verdict}: over budget`);
  process.exit(1);
}
console.log(verdict);

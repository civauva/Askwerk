// SPDX-License-Identifier: AGPL-3.0-only
// The @fontsource stylesheets name each face twice: woff2 first, woff as a fallback for browsers older than 2016.
// Every browser Askwerk supports reads woff2, so this PostCSS step keeps only the woff2 source. That halves the
// @font-face text in the first page (the runner's 120 kB budget) and stops Vite emitting the woff files at all.
// Plain JavaScript, so both apps' vite.config.ts can import it.
const woffSource = /,\s*url\([^)]*\.woff\)\s*format\(["']woff["']\)/g;

export function woff2Only() {
  return {
    postcssPlugin: "askwerk-woff2-only",
    AtRule: {
      "font-face"(rule) {
        rule.walkDecls("src", (decl) => {
          decl.value = decl.value.replace(woffSource, "");
        });
      },
    },
  };
}
woff2Only.postcss = true;

// SPDX-License-Identifier: AGPL-3.0-only
// Stylesheets Vite bundles: a plain import adds the CSS, ?raw gives its text (tests).
declare module "*.css";
declare module "*.css?raw" {
  const text: string;
  export default text;
}

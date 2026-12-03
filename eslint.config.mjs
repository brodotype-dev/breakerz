import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated vendor bundle, not source. Its own first line reads
    // "GENERATED from dc-runtime/src/*.ts — do not edit", and it is loaded
    // only by the `.dc.html` design prototypes in that folder via a
    // <script src>; no app code imports it. Linting a build artifact we
    // cannot edit (any fix would be reverted by the next rebuild) is the
    // same category as the `.next/**` and `build/**` ignores above.
    "docs/design/**/support.js",
  ]),
]);

export default eslintConfig;

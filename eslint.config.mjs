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
    // Operational launch/maintenance scripts are CommonJS so they can run
    // directly under Node on the Windows UAT host.
    "scripts/**/*.js",
    "iis/**",
    // Local QA/release artifacts (gitignored).
    "output/**",
    // Agent worktrees (full repo copies); committed .claude files are Markdown only.
    ".claude/**",
  ]),
]);

export default eslintConfig;
